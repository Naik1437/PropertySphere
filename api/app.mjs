import express from 'express';
import {mountPayments} from './payments.mjs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {rentDates,transitions} from './domain.mjs';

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
  if(!session||session.expires<=new Date()||session.used){if(session)await tx.session.updateMany({where:{family:session.family},data:{expires:new Date(0)}});throw fail(401,'Refresh session expired');}
  const claimed=await tx.session.updateMany({where:{digest,used:false},data:{used:true}});
  if(!claimed.count)throw fail(401,'Refresh session already used');
  const refresh=randomBytes(48).toString('base64url');
  const account=await tx.account.findUnique({where:{id:session.accountId}});
  await tx.session.create({data:{digest:createHash('sha256').update(refresh).digest('hex'),accountId:session.accountId,family:session.family,expires:new Date(Date.now()+30*86400000)}});
  return {refresh,account};
 });
 res.cookie('ps_refresh',result.refresh,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/api/v1',maxAge:30*86400000});
 send(res,{role:result.account.role,token:jwt.sign({role:result.account.role},secret,{subject:result.account.id,expiresIn:'15m'})});
});
api.post('/logout',async(req,res)=>{const token=req.cookies?.ps_refresh;if(token)await db.session.updateMany({where:{digest:createHash('sha256').update(token).digest('hex')},data:{expires:new Date(0)}});res.clearCookie('ps_refresh',{path:'/api/v1'});send(res,{status:'signed-out'});});
api.get('/listings',async(req,res)=>{
 const {q,page,max}=z.object({q:z.string().max(100).optional(),page:pageSchema,max:z.coerce.number().int().positive().optional()}).parse(req.query);
 const now=new Date();
 const rows=await db.unit.findMany({where:{listed:true,monthlyRent:{lte:max},leases:{none:{status:'ACTIVE',start:{lte:now},end:{gt:now}}},property:q?{OR:[{area:{contains:q,mode:'insensitive'}},{title:{contains:q,mode:'insensitive'}}]}:undefined},orderBy:{id:'asc'},skip:(page-1)*12,take:12,include:unitJoin});
 send(res,rows.map(({property,...unit})=>({...unit,property:{title:property.title,area:property.area,address:property.address,description:property.description,latitude:property.latitude,longitude:property.longitude}})));
});
mountPayments(api,db,fail);
api.use(auth);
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
 send(res,await db.lease.findMany({where:scope,include:{...leaseJoin,invoices:true},take:50,orderBy:{id:'asc'}}));
});
api.post('/leases/:id/renew',async(req,res)=>{
 const id=uid.parse(req.params.id),dates=z.object({start:z.iso.date(),end:z.iso.date()}).parse(req.body);
 const start=new Date(dates.start),end=new Date(dates.end);if(end<=start)throw fail(400,'Invalid lease period');
 send(res,await db.$transaction(async tx=>{const old=await tx.lease.findUnique({where:{id}});if(!old||old.tenantId!==req.user.sub||old.status!=='ACTIVE')throw fail(404,'Active lease unavailable');if(start<old.end)throw fail(400,'Renewal must start on or after the current lease end');const application=await tx.application.create({data:{unitId:old.unitId,applicantId:req.user.sub,status:'LEASE_PENDING'}});const lease=await tx.lease.create({data:{unitId:old.unitId,applicationId:application.id,tenantId:old.tenantId,start,end,deposit:old.deposit,monthlyRent:old.monthlyRent}});await audit(tx,req.user.sub,'lease.renewal-requested',lease.id);return lease;}));
});
api.post('/leases/:id/simulate-signature',async(req,res)=>{
 if(process.env.ENABLE_SIMULATIONS!=='true')throw fail(404,'Route unavailable');
 const id=uid.parse(req.params.id);
 send(res,await db.$transaction(async tx=>{
  const lease=await tx.lease.findUnique({where:{id}});
  if(!lease||lease.tenantId!==req.user.sub)throw fail(404,'Lease unavailable');
  const change=await tx.lease.updateMany({where:{id,status:'PENDING_SIGNATURE'},data:{status:'ACTIVE'}});
  if(!change.count)throw fail(409,'Lease already completed');
  await tx.invoice.createMany({data:rentDates(lease.start,lease.end).map(due=>({leaseId:id,due,amount:lease.monthlyRent}))});
  await tx.document.create({data:{leaseId:id,name:'sandbox-contract.txt',content:Buffer.from('Simulated contract for lease '+id)}});
  if(lease.applicationId)await tx.application.update({where:{id:lease.applicationId},data:{status:'APPROVED'}});
  await audit(tx,req.user.sub,'lease.sandbox-activated',id);
  return {id,status:'ACTIVE'};
 }));
});
api.post('/leases/:id/deposit/settle',auth,async(req,res)=>{
 requireRole(req,'owner','administrator');const id=uid.parse(req.params.id),input=z.object({amount:z.number().int().min(0),note:text}).parse(req.body);
 send(res,await db.$transaction(async tx=>{const lease=await tx.lease.findUnique({where:{id},include:leaseJoin});if(!lease||!manage(req.user,lease.unit.property))throw fail(404,'Lease unavailable');const current=await tx.depositSettlement.aggregate({where:{leaseId:id},_sum:{amount:true}});const settled=current._sum.amount||0;if(settled+input.amount>lease.deposit)throw fail(400,'Settlement exceeds deposit balance');const row=await tx.depositSettlement.create({data:{leaseId:id,amount:input.amount,note,actorId:req.user.sub}});await audit(tx,req.user.sub,'deposit.settled',id);return {settled:settled+row.amount,balance:lease.deposit-settled-row.amount};}));
});
api.get('/invoices',async(req,res)=>{const scope=req.user.role==='administrator'?{}:req.user.role==='tenant'?{lease:{tenantId:req.user.sub}}:{lease:{unit:{property:{ownerId:req.user.sub}}}};send(res,await db.invoice.findMany({where:scope,take:100,orderBy:{due:'asc'}}));});
api.get('/leases/:id/documents',async(req,res)=>{
 const id=uid.parse(req.params.id);
 const lease=await db.lease.findUnique({where:{id},include:leaseJoin});
 if(!lease||!leaseAccess(req.user,lease))throw fail(404,'Lease unavailable');
 send(res,await db.document.findMany({where:{leaseId:id},select:{id:true,name:true}}));
});
api.get('/documents/:id',async(req,res)=>{
 const document=await db.document.findUnique({where:{id:uid.parse(req.params.id)}});
 const lease=document&&await db.lease.findUnique({where:{id:document.leaseId},include:leaseJoin});
 if(!lease||!leaseAccess(req.user,lease))throw fail(404,'Document unavailable');
 res.set('Cache-Control','private, no-store').attachment(document.name).send(Buffer.from(document.content));
});
api.post('/maintenance',async(req,res)=>{
 const input=z.object({leaseId:uid,title:text,description:text}).parse(req.body);
 const lease=await db.lease.findFirst({where:{id:input.leaseId,tenantId:req.user.sub,status:'ACTIVE',start:{lte:new Date()},end:{gt:new Date()}}});
 if(!lease)throw fail(404,'Active lease unavailable');
 send(res,await db.maintenance.create({data:{...input,requesterId:req.user.sub}}));
});
api.get('/maintenance',async(req,res)=>{
 const user=req.user;
 const scope=user.role==='administrator'?{}:user.role==='facility'?{assigneeId:user.sub}:{requesterId:user.sub};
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
 const conflict=err.code==='P2002'||err.message?.includes('no_overlapping_active_leases');
 const status=err.status||(err instanceof z.ZodError?400:conflict?409:500);
 const message=err instanceof z.ZodError?'Check the submitted fields':conflict?'The operation conflicts with an existing record':status>=500?'Service unavailable':err.message;
 res.status(status).json({error:{message,requestId:req.requestId}});
});

