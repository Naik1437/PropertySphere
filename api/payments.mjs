import {createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';

export function mountPayments(api,db,fail){
 api.post('/webhooks/payment',async(req,res)=>{
  const secret=process.env.PAYMENT_SIMULATION_SECRET;
  if(process.env.ENABLE_SIMULATIONS!=='true'||!secret||secret.length<32)throw fail(404,'Route unavailable');
  const {id,invoiceId,amount}=z.object({id:z.string().uuid(),invoiceId:z.string().uuid(),amount:z.number().int().positive()}).strict().parse(req.body);
  const received=req.get('X-PropertySphere-Signature')||'';
  const expected=createHmac('sha256',secret).update(id+'\n'+invoiceId+'\n'+amount).digest();
  if(!/^[0-9a-f]{64}$/.test(received)||!timingSafeEqual(expected,Buffer.from(received,'hex')))throw fail(401,'Invalid signature');
  await db.$transaction(async tx=>{
   const invoice=await tx.invoice.findUnique({where:{id:invoiceId}});
   if(!invoice||invoice.amount!==amount)throw fail(409,'Payment amount or reference mismatch');
   const saved=await tx.paymentEvent.createMany({data:[{id,invoiceId,amount}],skipDuplicates:true});
   if(!saved.count){
    const previous=await tx.paymentEvent.findUnique({where:{id}});
    if(previous.invoiceId!==invoiceId||previous.amount!==amount)throw fail(409,'Payment event reference already used');
    return;
   }
   const updated=await tx.invoice.updateMany({where:{id:invoiceId,paid:false},data:{paid:true}});
   if(!updated.count)throw fail(409,'Invoice already paid');
   await tx.audit.create({data:{actorId:'sandbox-payment',action:'invoice.paid',targetId:invoiceId}});
  });
  res.json({data:{accepted:true}});
 });
}
