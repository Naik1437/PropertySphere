import express from 'express';
import {mountPayments,paymentSignature,paymentPayload,recordPaymentCallback,reconcilePaymentEvents} from './payments.mjs';
import {mountSignatures,createSandboxSignature,acceptSignatureCallback} from './signatures.mjs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {rentDates,transitions,distanceKm} from './domain.mjs';
import {putPrivateObject,getPrivateObject,removePrivateObject} from './storage.mjs';
import {mountCloudJobs} from './cloud-jobs.mjs';

const db = new PrismaClient();
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) throw new Error('Configure JWT_SECRET with at least 32 characters');
export const app = express();
app.use(helmet(),express.json({limit:'32kb'}),cookieParser());
app.use((req,res,next)=>{
 req.requestId=randomUUID();
 res.set('X-Request-Id',req.requestId);
 res.on('finish',()=>console.log(JSON.stringify({requestId:req.requestId,method:req.method,status:res.statusCode})));
 next();
});
const api=express.Router();
app.use('/api/v1',api);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const requireRole=(req,...roles)=>{if(!roles.includes(req.user.role))throw fail(403,'Action unavailable for this role');};
const send=(res,data)=>res.json({data});
const auth=(req,res,next)=>{
 try {req.user=jwt.verify(req.get('authorization')?.replace(/^Bearer /,'')||'',secret,{algorithms:['HS256']});}
 catch {return next(fail(401,'Sign in to continue'));}
 next();
};
const manage=(user,property)=>user.role==='administrator'||user.role==='owner'&&property.ownerId===user.sub||user.role==='broker'&&property.brokerId===user.sub;
const leaseAccess=(user,lease)=>lease.tenantId===user.sub||manage(user,lease.unit.property);
const unitJoin={property:true};
const leaseJoin={unit:{include:unitJoin}};
const audit=(tx,actorId,action,targetId)=>tx.audit.create({data:{actorId,action,targetId}});
const uid=z.string().uuid();
const text=z.string().trim().min(1).max(500);
const pageSchema=z.coerce.number().int().min(1).max(1000).default(1);
api.get('/health',(_,res)=>send(res,{status:'ok'}));
mountCloudJobs(api, db);
api.get('/ready',async(_,res)=>{await db.$queryRaw`SELECT 1`;send(res,{status:'ready'});});
api.post('/login',rateLimit({windowMs:60000,limit:15}),async(req,res)=>{
 const input=z.object({email:z.email(),password:z.string().min(1).max(72)}).parse(req.body);
 const account=await db.account.findUnique({where:{email:input.email.toLowerCase()}});
 if(!account||!await bcrypt.compare(input.password,account.password))throw fail(401,'Invalid email or password');
 const refresh=randomBytes(48).toString('base64url');
 await db.session.create({data:{digest:createHash('sha256').update(refresh).digest('hex'),accountId:account.id,family:randomUUID(),expires:new Date(Date.now()+30*86400000)}});
 res.cookie('ps_refresh',refresh,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/api/v1',maxAge:30*86400000});
 send(res,{role:account.role,token:jwt.sign({role:account.role},secret,{subject:account.id,expiresIn:'15m'})});
});
api.post('/refresh',async(req,res)=>{
 const token=req.cookies?.ps_refresh;
 if(!token)throw fail(401,'Sign in to continue');
 const digest=createHash('sha256').update(token).digest('hex');
 const result=await db.$transaction(async tx=>{
  const session=await tx.session.findUnique({where:{digest}});
  if(!session)return {error:'Refresh session expired'};
  if(session.expires<=new Date()||session.used){await tx.session.updateMany({where:{family:session.family},data:{expires:new Date(0)}});return {error:'Refresh session expired'};}
  const claimed=await tx.session.updateMany({where:{digest,used:false},data:{used:true}});
  if(!claimed.count){await tx.session.updateMany({where:{family:session.family},data:{expires:new Date(0)}});return {error:'Refresh session already used'};}
  const refresh=randomBytes(48).toString('base64url');
  const account=await tx.account.findUnique({where:{id:session.accountId}});
  await tx.session.create({data:{digest:createHash('sha256').update(refresh).digest('hex'),accountId:session.accountId,family:session.family,expires:new Date(Date.now()+30*86400000)}});
  return {refresh,account};
 });
 if(result.error)throw fail(401,result.error);
 res.cookie('ps_refresh',result.refresh,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/api/v1',maxAge:30*86400000});
 send(res,{role:result.account.role,token:jwt.sign({role:result.account.role},secret,{subject:result.account.id,expiresIn:'15m'})});
});
api.post('/logout',async(req,res)=>{const token=req.cookies?.ps_refresh;if(token){const session=await db.session.findUnique({where:{digest:createHash('sha256').update(token).digest('hex')}});if(session)await db.session.updateMany({where:{family:session.family},data:{expires:new Date(0)}});}res.clearCookie('ps_refresh',{path:'/api/v1'});send(res,{status:'signed-out'});});
api.get('/listings',async(req,res)=>{
 const {q,page,max,lat,lon,radiusKm}=z.object({q:z.string().max(100).optional(),page:pageSchema,max:z.coerce.number().int().positive().optional(),lat:z.coerce.number().min(-90).max(90).optional(),lon:z.coerce.number().min(-180).max(180).optional(),radiusKm:z.coerce.number().positive().max(100).optional()}).superRefine((v,c)=>{if((v.radiusKm!==undefined)!==(v.lat!==undefined&&v.lon!==undefined))c.addIssue({code:'custom',message:'Provide latitude, longitude and radius together'});if((v.lat===undefined)!==(v.lon===undefined))c.addIssue({code:'custom',message:'Provide both coordinates'});}).parse(req.query);
 const now=new Date();
 const propertyFilters=[];if(q)propertyFilters.push({OR:[{area:{contains:q,mode:'insensitive'}},{title:{contains:q,mode:'insensitive'}}]});
 if(radiusKm){const latitudeDelta=radiusKm/110.574,longitudeDelta=radiusKm/(111.32*Math.max(.01,Math.cos(lat*Math.PI/180)));propertyFilters.push({latitude:{gte:lat-latitudeDelta,lte:lat+latitudeDelta}},{longitude:{gte:lon-longitudeDelta,lte:lon+longitudeDelta}});}
 const rows=await db.unit.findMany({where:{listed:true,monthlyRent:{lte:max},leases:{none:{status:'ACTIVE',start:{lte:now},end:{gt:now}}},property:propertyFilters.length?{AND:propertyFilters}:undefined},orderBy:{id:'asc'},skip:radiusKm?0:(page-1)*12,take:radiusKm?1000:12,include:unitJoin});
 const candidates=radiusKm?rows.filter(row=>distanceKm(lat,lon,row.property.latitude,row.property.longitude)<=radiusKm):rows;
 send(res,candidates.slice(radiusKm?(page-1)*12:0,radiusKm?page*12:candidates.length).map(({property,...unit})=>({...unit,property:{title:property.title,area:property.area,address:property.address,description:property.description,latitude:property.latitude,longitude:property.longitude}})));
});
mountPayments(api,db,fail);
mountSignatures(api,db,fail);
api.use(auth);
api.get('/payments/reconciliation',async(req,res)=>{requireRole(req,'administrator');const events=await db.paymentEvent.findMany({orderBy:{createdAt:'desc'},take:500});const counts=events.reduce((out,event)=>(out[event.status]=(out[event.status]||0)+1,out),{});send(res,{counts,unreconciled:events.filter(event=>!event.reconciledAt).length,events});});
api.post('/payments/reconcile',async(req,res)=>{requireRole(req,'administrator');send(res,await reconcilePaymentEvents(db));});
api.post('/interactions',async(req,res)=>{
 requireRole(req,'prospective','tenant');
 const input=z.object({unitId:uid,kind:z.enum(['INQUIRY','VISIT']),message:text,scheduled:z.iso.datetime().optional()}).parse(req.body);
 if(input.kind==='VISIT'&&(!input.scheduled||new Date(input.scheduled)<=new Date()))throw fail(400,'Select a future visit time');
 if(!await db.unit.findFirst({where:{id:input.unitId,listed:true}}))throw fail(404,'Listing unavailable');
 send(res,await db.interaction.create({data:{...input,scheduled:input.scheduled?new Date(input.scheduled):undefined,requesterId:req.user.sub}}));
});
api.get('/interactions',async(req,res)=>{
 const user=req.user;
 let scope={requesterId:user.sub};
 if(user.role==='administrator')scope={};
 if(['owner','broker'].includes(user.role)){
  const properties=await db.property.findMany({where:user.role==='owner'?{ownerId:user.sub}:{brokerId:user.sub},select:{id:true}});
  const units=await db.unit.findMany({where:{propertyId:{in:properties.map(property=>property.id)}},select:{id:true}});
  scope={unitId:{in:units.map(unit=>unit.id)}};
 }
 send(res,await db.interaction.findMany({where:scope,take:50,orderBy:{id:'asc'}}));
});
api.get('/me',(req,res)=>send(res,{id:req.user.sub,role:req.user.role}));
api.get('/notifications',async(req,res)=>{requireRole(req,'tenant');const events=await db.audit.findMany({where:{actorId:req.user.sub,action:{startsWith:'notification.'}},take:50,orderBy:{created:'desc'}});send(res,events.map(event=>({id:event.id,status:event.action.includes('local-smtp')?'DELIVERED_LOCAL_SMTP':'DELIVERED_LOCAL_SIMULATOR',title:'Rent reminder',created:event.created,targetId:event.targetId})));});
api.get('/analytics/portfolio',async(req,res)=>{
 if(!['owner','administrator'].includes(req.user.role))throw fail(403,'Analytics unavailable for this role');
 const propertyScope=req.user.role==='owner'?{ownerId:req.user.sub}:{};
 const [units,leases,maintenance,invoices]=await Promise.all([
  db.unit.findMany({where:{property:propertyScope},select:{id:true}}),
  db.lease.findMany({where:{status:'ACTIVE',unit:{property:propertyScope}},select:{monthlyRent:true}}),
  db.maintenance.aggregate({where:{lease:{unit:{property:propertyScope}}},_sum:{cost:true}}),
  db.invoice.findMany({where:{paid:false,lease:{unit:{property:propertyScope}}},select:{due:true,amount:true}})
 ]);
 const body={total_units:units.length,occupied_units:leases.length,monthly_contract_rent:leases.reduce((sum,row)=>sum+row.monthlyRent,0),annual_maintenance_cost:maintenance._sum.cost||0,portfolio_value:Math.max(1,Math.round(leases.reduce((sum,row)=>sum+row.monthlyRent,0)*12/0.06)),cap_rate:0.06,as_of:new Date().toISOString().slice(0,10),unpaid_invoices:invoices.map(row=>[row.due.toISOString().slice(0,10),row.amount])};
 const origin=process.env.ANALYTICS_ORIGIN||'http://analytics:8000';
 try{const response=await fetch(origin+'/v1/portfolio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(4000)});if(!response.ok)throw new Error('Analytics service returned '+response.status);send(res,{...await response.json(),source:'live-local-analytics',asOf:body.as_of});}
 catch(error){throw Object.assign(fail(503,'Analytics service unavailable'),{cause:error});}
});
api.get('/analytics/areas',async(req,res)=>{
 if(!['owner','administrator'].includes(req.user.role))throw fail(403,'Analytics unavailable for this role');
 const scope=req.user.role==='owner'?{ownerId:req.user.sub}:{};
 const units=await db.unit.findMany({where:{property:scope},include:{property:{select:{area:true}},leases:{where:{status:'ACTIVE',start:{lte:new Date()},end:{gt:new Date()}},select:{monthlyRent:true}}},take:2000});
 const groups=new Map();for(const unit of units){const area=unit.property.area,group=groups.get(area)||{area,total_units:0,occupied_units:0,monthly_rent:0};group.total_units++;if(unit.leases.length){group.occupied_units++;group.monthly_rent+=unit.leases[0].monthlyRent;}groups.set(area,group);}
 try{const response=await fetch((process.env.ANALYTICS_ORIGIN||'http://analytics:8000')+'/v1/areas',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({areas:[...groups.values()]}),signal:AbortSignal.timeout(4000)});if(!response.ok)throw fail(503,'Analytics service unavailable');send(res,{...(await response.json()),source:'live-local-analytics'});}catch(error){if(error.status)throw error;throw fail(503,'Analytics service unavailable');}
});
api.post('/properties',async(req,res)=>{
 requireRole(req,'owner','broker','administrator');const input=z.object({title:text,area:text,address:text,description:text,latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),ownerId:uid.optional()}).parse(req.body);
 if(['broker','administrator'].includes(req.user.role)&&!input.ownerId)throw fail(400,'Select the property owner');
 const ownerId=req.user.role==='owner'?req.user.sub:input.ownerId;if(!await db.account.findFirst({where:{id:ownerId,role:'owner'}}))throw fail(400,'Select a valid property owner');
 const {ownerId:ignored,...property}=input;send(res,await db.property.create({data:{...property,ownerId,brokerId:req.user.role==='broker'?req.user.sub:undefined}}));
});
api.get('/properties',async(req,res)=>{requireRole(req,'owner','broker','administrator');send(res,await db.property.findMany({where:req.user.role==='owner'?{ownerId:req.user.sub}:req.user.role==='broker'?{brokerId:req.user.sub}:{},include:{units:true},take:100,orderBy:{title:'asc'}}));});
api.post('/properties/:id/units',async(req,res)=>{const id=uid.parse(req.params.id),input=z.object({label:text,monthlyRent:z.number().int().positive(),listed:z.boolean().default(false)}).parse(req.body);const property=await db.property.findUnique({where:{id}});if(!property||!manage(req.user,property))throw fail(404,'Property unavailable');send(res,await db.unit.create({data:{...input,propertyId:id}}));});
api.patch('/interactions/:id/status',async(req,res)=>{requireRole(req,'owner','broker','administrator');const id=uid.parse(req.params.id),status=z.enum(['OPEN','CONTACTED','SCHEDULED','COMPLETED','CANCELLED']).parse(req.body.status);const row=await db.interaction.findUnique({where:{id},include:{unit:{include:unitJoin}}});if(!row||!manage(req.user,row.unit.property))throw fail(404,'Inquiry unavailable');send(res,await db.interaction.update({where:{id},data:{status}}));});
api.post('/applications',async(req,res)=>{
 requireRole(req,'prospective','tenant');
 const {unitId}=z.object({unitId:uid}).parse(req.body);
 const unit=await db.unit.findFirst({where:{id:unitId,listed:true}});
 if(!unit)throw fail(404,'Listing unavailable');
 send(res,await db.$transaction(async tx=>{
  const row=await tx.application.create({data:{unitId,applicantId:req.user.sub}});
  await audit(tx,req.user.sub,'application.submitted',row.id);
  return row;
 }));
});
api.get('/applications',async(req,res)=>{
 const user=req.user;
 const scope={owner:{unit:{property:{ownerId:user.sub}}},broker:{unit:{property:{brokerId:user.sub}}},administrator:{},prospective:{applicantId:user.sub},tenant:{applicantId:user.sub}}[user.role];
 if(!scope)throw fail(403,'Applications unavailable');
 send(res,await db.application.findMany({where:scope,include:{unit:{include:unitJoin}},take:50,orderBy:{id:'asc'}}));
});
api.post('/applications/:id/approve',async(req,res)=>{
 const id=uid.parse(req.params.id);
 const dates=z.object({start:z.iso.date(),end:z.iso.date(),deposit:z.number().int().min(0).max(100000000)}).parse(req.body);
 const start=new Date(dates.start),end=new Date(dates.end);
 if(end<=start||end.getUTCFullYear()-start.getUTCFullYear()>4)throw fail(400,'Invalid lease period');
 send(res,await db.$transaction(async tx=>{
  const application=await tx.application.findUnique({where:{id},include:{unit:{include:unitJoin}}});
  if(!application||!manage(req.user,application.unit.property))throw fail(404,'Application unavailable');
  const change=await tx.application.updateMany({where:{id,status:'SUBMITTED'},data:{status:'LEASE_PENDING'}});
  if(!change.count)throw fail(409,'Application already decided');
  const lease=await tx.lease.create({data:{unitId:application.unitId,applicationId:id,tenantId:application.applicantId,start,end,deposit:dates.deposit,monthlyRent:application.unit.monthlyRent}});
  await audit(tx,req.user.sub,'application.approved',id);
  return lease;
 }));
});
api.get('/leases',async(req,res)=>{
 const user=req.user;
 const scope={owner:{unit:{property:{ownerId:user.sub}}},broker:{unit:{property:{brokerId:user.sub}}},administrator:{},prospective:{tenantId:user.sub},tenant:{tenantId:user.sub}}[user.role];
 if(!scope)throw fail(403,'Leases unavailable');
 const leases=await db.lease.findMany({where:scope,include:{...leaseJoin,invoices:true},take:50,orderBy:{id:'asc'}});
 const documents=leases.length?await db.document.findMany({where:{leaseId:{in:leases.map(row=>row.id)}},select:{id:true,leaseId:true,name:true}}):[];
 const byLease=new Map();for(const document of documents){const rows=byLease.get(document.leaseId)||[];rows.push({id:document.id,name:document.name});byLease.set(document.leaseId,rows);}
 send(res,leases.map(lease=>({...lease,documents:byLease.get(lease.id)||[]})));
});
api.post('/leases/:id/renew',async(req,res)=>{
 const id=uid.parse(req.params.id),dates=z.object({start:z.iso.date(),end:z.iso.date()}).parse(req.body);
 const start=new Date(dates.start),end=new Date(dates.end);if(end<=start)throw fail(400,'Invalid lease period');
 send(res,await db.$transaction(async tx=>{const old=await tx.lease.findUnique({where:{id}});if(!old||old.tenantId!==req.user.sub||old.status!=='ACTIVE')throw fail(404,'Active lease unavailable');if(start<old.end)throw fail(400,'Renewal must start on or after the current lease end');const application=await tx.application.create({data:{unitId:old.unitId,applicantId:req.user.sub,status:'LEASE_PENDING'}});const lease=await tx.lease.create({data:{unitId:old.unitId,applicationId:application.id,tenantId:old.tenantId,start,end,deposit:old.deposit,monthlyRent:old.monthlyRent}});await audit(tx,req.user.sub,'lease.renewal-requested',lease.id);return lease;}));
});
api.post('/leases/:id/simulate-signature',async(req,res)=>{
 if(process.env.ENABLE_SIMULATIONS!=='true')throw fail(404,'Route unavailable');
 const id=uid.parse(req.params.id);
 const lease=await db.lease.findFirst({where:{id,tenantId:req.user.sub},include:{application:true}});
 if(!lease)throw fail(404,'Lease unavailable');
 if(!lease.applicationId||lease.application?.status!=='LEASE_PENDING')throw fail(409,'Approved application required before signing');
 const envelope=await createSandboxSignature(lease,process.env.ESIGN_SIMULATION_SECRET);
 const result=await acceptSignatureCallback(db,envelope.payload,envelope.signature,process.env.ESIGN_SIMULATION_SECRET,fail);
 send(res,{...result,token:jwt.sign({role:result.role},secret,{subject:req.user.sub,expiresIn:'15m'})});
});
api.post('/leases/:id/deposit/settle',auth,async(req,res)=>{
 requireRole(req,'owner','administrator');const id=uid.parse(req.params.id),input=z.object({amount:z.number().int().min(0),note:text}).parse(req.body);
 send(res,await db.$transaction(async tx=>{const lease=await tx.lease.findUnique({where:{id},include:leaseJoin});if(!lease||!manage(req.user,lease.unit.property))throw fail(404,'Lease unavailable');const current=await tx.depositSettlement.aggregate({where:{leaseId:id},_sum:{amount:true}});const settled=current._sum.amount||0;if(settled+input.amount>lease.deposit)throw fail(400,'Settlement exceeds deposit balance');const row=await tx.depositSettlement.create({data:{leaseId:id,amount:input.amount,note:input.note,actorId:req.user.sub}});await audit(tx,req.user.sub,'deposit.settled',id);return {settled:settled+row.amount,balance:lease.deposit-settled-row.amount};}));
});
api.get('/invoices',async(req,res)=>{const scope=req.user.role==='administrator'?{}:req.user.role==='tenant'?{lease:{tenantId:req.user.sub}}:req.user.role==='broker'?{lease:{unit:{property:{brokerId:req.user.sub}}}}:{lease:{unit:{property:{ownerId:req.user.sub}}}};send(res,await db.invoice.findMany({where:scope,take:100,orderBy:{due:'asc'}}));});
api.post('/invoices/:id/simulate-pay',async(req,res)=>{if(process.env.ENABLE_SIMULATIONS!=='true')throw fail(404,'Route unavailable');requireRole(req,'tenant');const id=uid.parse(req.params.id),invoice=await db.invoice.findUnique({where:{id},include:{lease:true}});if(!invoice||invoice.lease.tenantId!==req.user.sub)throw fail(404,'Invoice unavailable');if(invoice.paid)return send(res,{id,paid:true,duplicate:true});const payload=paymentPayload.parse({id:randomUUID(),invoiceId:id,amount:invoice.amount,status:'PAID'}),signature=paymentSignature(payload,process.env.PAYMENT_SIMULATION_SECRET),result=await recordPaymentCallback(db,payload,signature,process.env.PAYMENT_SIMULATION_SECRET,fail);if(result.status!==200)throw fail(result.status,result.data.error);send(res,{id,paid:true,status:result.data.status});});
api.get('/leases/:id/documents',async(req,res)=>{
 const id=uid.parse(req.params.id);
 const lease=await db.lease.findUnique({where:{id},include:leaseJoin});
 if(!lease||!leaseAccess(req.user,lease))throw fail(404,'Lease unavailable');
 send(res,await db.document.findMany({where:{leaseId:id},select:{id:true,name:true}}));
});
api.post('/leases/:id/documents',async(req,res)=>{
 const id=uid.parse(req.params.id),input=z.object({name:z.string().trim().min(1).max(120).regex(/^[\w .()-]+$/),content:z.string().min(1).max(20000)}).strict().parse(req.body);
 const lease=await db.lease.findUnique({where:{id},include:leaseJoin});
 if(!lease||!leaseAccess(req.user,lease))throw fail(404,'Lease unavailable');
 let storageKey;
 try{
  storageKey=await putPrivateObject(Buffer.from(input.content,'utf8'));
  const document=await db.$transaction(async tx=>{const row=await tx.document.create({data:{leaseId:id,name:input.name,storageKey}});await audit(tx,req.user.sub,'document.uploaded',row.id);return row;});
  send(res,{id:document.id,name:document.name});
 }catch(error){if(storageKey)await removePrivateObject(storageKey).catch(()=>{});throw error;}
});
api.get('/documents/:id',async(req,res)=>{
 const document=await db.document.findUnique({where:{id:uid.parse(req.params.id)}});
 const lease=document&&await db.lease.findUnique({where:{id:document.leaseId},include:leaseJoin});
 if(!lease||!leaseAccess(req.user,lease))throw fail(404,'Document unavailable');
 const bytes=document.storageKey?await getPrivateObject(document.storageKey):Buffer.from(document.content||'');
 if(document.contentHash&&createHash('sha256').update(bytes).digest('hex')!==document.contentHash)throw fail(409,'Document integrity check failed');
 res.set('Cache-Control','private, no-store').attachment(document.name).send(bytes);
});
api.post('/maintenance',async(req,res)=>{
 const input=z.object({leaseId:uid,title:text,description:text}).parse(req.body);
 const lease=await db.lease.findFirst({where:{id:input.leaseId,tenantId:req.user.sub,status:'ACTIVE',start:{lte:new Date()},end:{gt:new Date()}}});
 if(!lease)throw fail(404,'Active lease unavailable');
 send(res,await db.maintenance.create({data:{...input,requesterId:req.user.sub}}));
});
api.get('/maintenance',async(req,res)=>{
 const user=req.user;
 const scope=user.role==='administrator'?{}:user.role==='facility'?{assigneeId:user.sub}:user.role==='owner'?{lease:{unit:{property:{ownerId:user.sub}}}}:user.role==='broker'?{lease:{unit:{property:{brokerId:user.sub}}}}:{requesterId:user.sub};
 send(res,await db.maintenance.findMany({where:scope,take:50,orderBy:{id:'asc'}}));
});
api.post('/maintenance/:id/transition',async(req,res)=>{
 const id=uid.parse(req.params.id);
 const input=z.object({status:z.enum(Object.values(transitions)),assigneeId:uid.optional()}).parse(req.body);
 send(res,await db.$transaction(async tx=>{
  const ticket=await tx.maintenance.findUnique({where:{id}});
  if(!ticket||!(req.user.role==='administrator'||req.user.role==='facility'&&ticket.assigneeId===req.user.sub&&input.status!=='ASSIGNED'))throw fail(404,'Request unavailable');
  if(transitions[ticket.status]!==input.status)throw fail(409,'Invalid maintenance transition');
  const data={status:input.status};
  if(input.status==='ASSIGNED'){
   const assignee=input.assigneeId&&await tx.account.findFirst({where:{id:input.assigneeId,role:'facility'}});
   if(!assignee)throw fail(400,'Select a facility manager');
   data.assigneeId=assignee.id;
  }
  const change=await tx.maintenance.updateMany({where:{id,status:ticket.status},data});
  if(!change.count)throw fail(409,'Request was already updated');
  await audit(tx,req.user.sub,'maintenance.'+input.status,id);
  return {id,status:input.status};
 }));
});
app.use((req,res)=>res.status(404).json({error:{message:'Route unavailable',requestId:req.requestId}}));
app.use((err,req,res,next)=>{
 const conflict=err.code==='P2002'||err.code==='P2004'||err.code==='23P01'||/no_overlapping_active_leases|23P01|exclusion constraint/i.test(err.message||'');
 const status=err.status||(err instanceof z.ZodError?400:conflict?409:500);
 if(status>=500)console.error(JSON.stringify({requestId:req.requestId,errorType:err.name,code:err.code||null,exclusionConstraint:/no_overlapping_active_leases|23P01|exclusion constraint/i.test(err.message||'')}));
 const message=err instanceof z.ZodError?'Check the submitted fields':conflict?'The operation conflicts with an existing record':status>=500?'Service unavailable':err.message;
 res.status(status).json({error:{message,requestId:req.requestId}});
});

