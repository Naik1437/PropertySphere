import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {z} from 'zod';

export const paymentPayload=z.object({id:z.string().uuid(),invoiceId:z.string().uuid(),amount:z.number().int().positive(),status:z.enum(['PAID','FAILED']).default('PAID')}).strict();
export function paymentSignature(payload,secret){return createHmac('sha256',secret).update(`${payload.id}\n${payload.invoiceId}\n${payload.amount}\n${payload.status}`).digest('hex');}
function validSignature(payload,signature,secret){if(!secret||secret.length<32||!/^([0-9a-f]{64})$/.test(signature||''))return false;return timingSafeEqual(createHmac('sha256',secret).update(`${payload.id}\n${payload.invoiceId}\n${payload.amount}\n${payload.status}`).digest(),Buffer.from(signature,'hex'));}

export async function recordPaymentCallback(db,payload,signature,secret,fail){
 if(!validSignature(payload,signature,secret))throw fail(401,'Invalid payment signature');
 return db.$transaction(async tx=>{
  const claimed=await tx.paymentEvent.createMany({data:[{id:payload.id,invoiceId:payload.invoiceId,amount:payload.amount,status:'PENDING'}],skipDuplicates:true});
  if(!claimed.count){
   const prior=await tx.paymentEvent.findUnique({where:{id:payload.id}});
   if(!prior||prior.invoiceId!==payload.invoiceId||prior.amount!==payload.amount||prior.status==='REJECTED'&&payload.status==='PAID')return {status:409,data:{accepted:false,error:'Payment event reference already used'}};
   return {status:200,data:{accepted:true,duplicate:true,status:prior.status}};
  }
  const invoice=await tx.invoice.findUnique({where:{id:payload.invoiceId}});
  if(!invoice){await tx.paymentEvent.delete({where:{id:payload.id}});return {status:409,data:{accepted:false,error:'Invoice unavailable'}};}
  if(invoice.amount!==payload.amount){await tx.paymentEvent.update({where:{id:payload.id},data:{status:'REJECTED'}});await tx.audit.create({data:{actorId:'sandbox-payment',action:'payment.rejected.amount-mismatch',targetId:payload.invoiceId}});return {status:409,data:{accepted:false,status:'REJECTED',error:'Payment amount mismatch'}};}
  if(payload.status==='FAILED'){await tx.paymentEvent.update({where:{id:payload.id},data:{status:'FAILED'}});await tx.audit.create({data:{actorId:'sandbox-payment',action:'payment.failed',targetId:payload.invoiceId}});return {status:200,data:{accepted:true,status:'FAILED'}};}
  const changed=await tx.invoice.updateMany({where:{id:invoice.id,paid:false},data:{paid:true}});
  if(!changed.count){await tx.paymentEvent.update({where:{id:payload.id},data:{status:'REJECTED'}});await tx.audit.create({data:{actorId:'sandbox-payment',action:'payment.rejected.already-paid',targetId:payload.invoiceId}});return {status:409,data:{accepted:false,status:'REJECTED',error:'Invoice already paid'}};}
  await tx.paymentEvent.update({where:{id:payload.id},data:{status:'SETTLED'}});await tx.audit.create({data:{actorId:'sandbox-payment',action:'invoice.paid',targetId:payload.invoiceId}});
  return {status:200,data:{accepted:true,status:'SETTLED'}};
 });
}

export async function reconcilePaymentEvents(db){
 return db.$transaction(async tx=>{
  const events=await tx.paymentEvent.findMany({where:{reconciledAt:null},orderBy:{createdAt:'asc'},take:1000});let settled=0,failed=0,discrepant=0;
  for(const event of events){
   const invoice=await tx.invoice.findUnique({where:{id:event.invoiceId}});
   if(event.status==='SETTLED'&&invoice?.paid&&invoice.amount===event.amount){await tx.paymentEvent.update({where:{id:event.id},data:{reconciledAt:new Date()}});settled++;}
   else if(event.status==='FAILED'||event.status==='REJECTED'){await tx.paymentEvent.update({where:{id:event.id},data:{reconciledAt:new Date()}});failed++;}
   else{await tx.paymentEvent.update({where:{id:event.id},data:{status:'RECONCILIATION_REQUIRED'}});await tx.audit.create({data:{actorId:'sandbox-payment-reconciliation',action:'payment.reconciliation.required',targetId:event.invoiceId}});discrepant++;}
  }
  return {processed:events.length,settled,failed,discrepant};
 });
}

export function mountPayments(api,db,fail){
 api.post('/webhooks/payment',async(req,res)=>{
  if(process.env.ENABLE_SIMULATIONS!=='true')throw fail(404,'Route unavailable');
  if(!process.env.PAYMENT_SIMULATION_SECRET||process.env.PAYMENT_SIMULATION_SECRET.length<32)throw fail(404,'Payment sandbox unavailable');
  const payload=paymentPayload.parse(req.body),result=await recordPaymentCallback(db,payload,req.get('X-PropertySphere-Signature')||'',process.env.PAYMENT_SIMULATION_SECRET,fail);
  if(result.status!==200)return res.status(result.status).json({error:{message:result.data.error,requestId:req.requestId}});
  res.status(result.status).json({data:result.data});
 });
}
