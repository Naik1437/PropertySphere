import {Queue,Worker} from 'bullmq';
import {PrismaClient} from '@prisma/client';
import {createHash} from 'node:crypto';
import {sendLocalMail} from './smtp.mjs';

const db=new PrismaClient();
const redis=new URL(process.env.REDIS_URL||'redis://localhost:6379');
const connection={host:redis.hostname,port:Number(redis.port||6379),...(redis.password?{password:redis.password}:{})};
const queue=new Queue('propertysphere',{connection});
const worker=new Worker('propertysphere',async job=>{
 const jobId=String(job.id||createHash('sha256').update(JSON.stringify(job.data)).digest('hex'));
 const receipt=await db.jobReceipt.findUnique({where:{jobId}});if(receipt)return {duplicate:true};
 if(job.name==='invoice-reminder'){
  const invoice=await db.invoice.findUnique({where:{id:job.data.invoiceId},include:{lease:true}});
  if(!invoice||invoice.paid)return {skipped:true};
  const account=await db.account.findUnique({where:{id:invoice.lease.tenantId},select:{email:true}});
  const delivery=await sendLocalMail({to:account.email,subject:'PropertySphere rent reminder',text:`Your rent invoice for ${invoice.due.toISOString().slice(0,10)} is due. Amount: INR ${invoice.amount}.`});
  // Commit the idempotency receipt and inbox event together only after SMTP accepts the message.
  // If SMTP or persistence fails, BullMQ retries and the inbox never shows a false delivery.
  await db.$transaction(async tx=>{await tx.audit.create({data:{actorId:invoice.lease.tenantId,action:delivery.delivery==='local-smtp'?'notification.local-smtp.delivered':'notification.local-simulated.delivered',targetId:invoice.id}});await tx.jobReceipt.create({data:{jobId}});});
  return {invoiceId:invoice.id,delivery:delivery.delivery};
 }
 throw new Error('Unsupported job');
},{connection,concurrency:4});
worker.on('failed',(job,error)=>console.error(JSON.stringify({event:'job.failed',jobId:job?.id,error:error.message})));
const upcoming=await db.invoice.findMany({where:{paid:false,due:{gte:new Date(),lte:new Date(Date.now()+3*86400000)}},select:{id:true}});
for(const invoice of upcoming)await queue.add('invoice-reminder',{invoiceId:invoice.id},{jobId:'invoice-reminder-'+invoice.id,attempts:5,backoff:{type:'exponential',delay:30000},removeOnComplete:1000,removeOnFail:false});
async function stop(){await worker.close();await db.$disconnect();process.exit(0);}
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,stop);
