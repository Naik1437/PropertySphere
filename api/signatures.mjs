import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {rentDates} from './domain.mjs';
import {putPrivateObject,removePrivateObject} from './storage.mjs';

export const signaturePayload=z.object({eventId:z.string().uuid(),leaseId:z.string().uuid(),status:z.literal('SIGNED'),documentHash:z.string().regex(/^[0-9a-f]{64}$/),signedAt:z.iso.datetime(),expiresAt:z.iso.datetime()}).strict();
function dateOnly(date){return date instanceof Date?date.toISOString().slice(0,10):String(date).slice(0,10);}
export function contractBytes(lease){return Buffer.from(['PROPERTYSPHERE LOCAL E-SIGNATURE SANDBOX','NOT LEGALLY BINDING','Lease: '+lease.id,'Application: '+lease.applicationId,'Tenant: '+lease.tenantId,'Unit: '+lease.unitId,'Start: '+dateOnly(lease.start),'End: '+dateOnly(lease.end),'Monthly rent: INR '+lease.monthlyRent,'Deposit: INR '+lease.deposit].join('\n'));}
function canonical(payload){return `${payload.eventId}\n${payload.leaseId}\n${payload.status}\n${payload.documentHash}\n${payload.signedAt}\n${payload.expiresAt}`;}
export function signSignatureCallback(payload,secret){return createHmac('sha256',secret).update(canonical(payload)).digest('hex');}
function signatureMatches(payload,received,secret){if(!secret||secret.length<32||!/^([0-9a-f]{64})$/.test(received||''))return false;return timingSafeEqual(createHmac('sha256',secret).update(canonical(payload)).digest(),Buffer.from(received,'hex'));}
async function rejection(db,leaseId,reason){await db.audit.create({data:{actorId:'local-esign-sandbox',action:'esign.callback.rejected.'+reason,targetId:leaseId}});}

export async function createSandboxSignature(lease,secret,options={}){
 const signedAt=options.signedAt||new Date().toISOString(),expiresAt=options.expiresAt||new Date(Date.parse(signedAt)+15*60*1000).toISOString();
 const payload={eventId:options.eventId||randomUUID(),leaseId:lease.id,status:'SIGNED',documentHash:createHash('sha256').update(contractBytes(lease)).digest('hex'),signedAt,expiresAt};
 return {payload,signature:signSignatureCallback(payload,secret)};
}

export async function acceptSignatureCallback(db,rawPayload,received,secret,fail){
 if(!secret||secret.length<32)throw fail(404,'Signature sandbox unavailable');
 const payload=signaturePayload.parse(rawPayload);
 if(!signatureMatches(payload,received,secret))throw fail(401,'Invalid signature callback');
 const previous=await db.signatureEvent.findUnique({where:{eventId:payload.eventId}});
 if(previous){if(previous.leaseId!==payload.leaseId||previous.documentHash!==payload.documentHash||previous.signedAt.getTime()!==Date.parse(payload.signedAt)||previous.expiresAt.getTime()!==Date.parse(payload.expiresAt))throw fail(409,'Signature event reference already used');return {accepted:true,duplicate:true,eventId:payload.eventId,leaseId:payload.leaseId};}
 const now=Date.now(),signed=Date.parse(payload.signedAt),expires=Date.parse(payload.expiresAt);
 if(expires<=now||expires-signed>24*60*60*1000||signed>now+5*60*1000||signed<now-24*60*60*1000){await rejection(db,payload.leaseId,'expired');throw fail(410,'Signature callback expired');}
 const lease=await db.lease.findUnique({where:{id:payload.leaseId},include:{application:true}});
 if(!lease||lease.status!=='PENDING_SIGNATURE'||!lease.applicationId||lease.application?.status!=='LEASE_PENDING'){await rejection(db,payload.leaseId,'approval-required');throw fail(409,'Approved application and pending lease required');}
 const bytes=contractBytes(lease),expected=createHash('sha256').update(bytes).digest('hex');
 if(expected!==payload.documentHash){await rejection(db,payload.leaseId,'document-integrity');throw fail(409,'Signed document integrity check failed');}
 let stagedKey;
 try{return await db.$transaction(async tx=>{
  const claimed=await tx.lease.updateMany({where:{id:lease.id,status:'PENDING_SIGNATURE',applicationId:lease.applicationId},data:{status:'ACTIVE'}});
  if(!claimed.count)throw fail(409,'Lease activation was already completed');
  const replay=await tx.signatureEvent.createMany({data:[{eventId:payload.eventId,leaseId:lease.id,documentHash:payload.documentHash,signedAt:new Date(payload.signedAt),expiresAt:new Date(payload.expiresAt)}],skipDuplicates:true});
  if(!replay.count)throw fail(409,'Signature event was already processed');
  await tx.invoice.createMany({data:rentDates(lease.start,lease.end).map(due=>({leaseId:lease.id,due,amount:lease.monthlyRent}))});
  stagedKey=await putPrivateObject(bytes);
  await tx.document.create({data:{leaseId:lease.id,name:'sandbox-contract.txt',storageKey:stagedKey,contentHash:payload.documentHash}});
  await tx.application.update({where:{id:lease.applicationId},data:{status:'APPROVED'}});
  const account=await tx.account.findUnique({where:{id:lease.tenantId}}),role=account.role==='prospective'?'tenant':account.role;
  if(role!==account.role)await tx.account.update({where:{id:account.id},data:{role}});
  await tx.audit.create({data:{actorId:'local-esign-sandbox',action:'esign.callback.accepted',targetId:lease.id}});
  return {accepted:true,duplicate:false,eventId:payload.eventId,id:lease.id,status:'ACTIVE',role,tenantId:lease.tenantId};
 });}catch(error){if(stagedKey)await removePrivateObject(stagedKey).catch(()=>{});throw error;}
}

export function mountSignatures(api,db,fail){api.post('/webhooks/esign-sandbox/callback',async(req,res)=>{if(process.env.ENABLE_SIMULATIONS!=='true')throw fail(404,'Route unavailable');const result=await acceptSignatureCallback(db,req.body,req.get('X-PropertySphere-Esign-Signature')||'',process.env.ESIGN_SIMULATION_SECRET,fail);res.json({data:result});});}
