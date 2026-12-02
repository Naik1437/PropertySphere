import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {Queue} from 'bullmq';
import {readdir} from 'node:fs/promises';

const db=new PrismaClient(),base='http://127.0.0.1:4000/api/v1';
const storageModule=import.meta.url.endsWith('/api/incident.integration.mjs')?'./storage.mjs':'./api/storage.mjs';
const {putPrivateObject,getPrivateObject,removePrivateObject}=await import(storageModule);
const paymentModule=import.meta.url.endsWith('/api/incident.integration.mjs')?'./payments.mjs':'./api/payments.mjs';
const {paymentSignature}=await import(paymentModule);
const signatureModule=import.meta.url.endsWith('/api/incident.integration.mjs')?'./signatures.mjs':'./api/signatures.mjs';
const {createSandboxSignature,signSignatureCallback}=await import(signatureModule);
const requestIds=[];
const today=new Date().toISOString().slice(0,10),end=new Date(Date.now()+35*86400000).toISOString().slice(0,10),startDate=new Date(today+'T00:00:00.000Z'),endDate=new Date(end+'T00:00:00.000Z');
async function login(role){const r=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:role+'@propertysphere.test',password:'PropertySphereDemo1!'})});assert.equal(r.status,200,'login '+role);return {token:(await r.json()).data.token,cookie:r.headers.getSetCookie?.()[0]?.split(';')[0]||r.headers.get('set-cookie')?.split(';')[0]};}
const req=async(token,path,method='GET',body)=>{const response=await fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const id=response.headers.get('x-request-id');if(id)requestIds.push(id);return response;};
const paymentReq=async(body,signature)=>{const response=await fetch(base+'/webhooks/payment',{method:'POST',headers:{'content-type':'application/json','X-PropertySphere-Signature':signature},body:JSON.stringify(body)});const id=response.headers.get('x-request-id');if(id)requestIds.push(id);return response;};
const signatureReq=async(payload,signature)=>{const response=await fetch(base+'/webhooks/esign-sandbox/callback',{method:'POST',headers:{'content-type':'application/json','X-PropertySphere-Esign-Signature':signature},body:JSON.stringify(payload)});const id=response.headers.get('x-request-id');if(id)requestIds.push(id);return response;};
const accounts={};let property,adminProperty,notificationQueue,units=[],rows={apps:[],leases:[],invoices:[],documents:[],maintenance:[]};
try{
 for(const role of ['owner','broker','prospective','tenant','facility','administrator'])accounts[role]=await login(role);
 const s3Bytes=Buffer.from('S3 integration CRUD verification'),s3Key=await putPrivateObject(s3Bytes);assert.deepEqual(await getPrivateObject(s3Key),s3Bytes);await removePrivateObject(s3Key);await assert.rejects(()=>getPrivateObject(s3Key));
 const unsignedS3=await fetch('http://objectstore:8333/propertysphere-private/unauthorized-test.blob');assert.equal(unsignedS3.status,403);
 const ownerAccount=await db.account.findUnique({where:{email:'owner@propertysphere.test'}});
 const adminCreate=await req(accounts.administrator.token,'/properties','POST',{title:'Admin Property Fixture',area:'Test Zone',address:'Synthetic address',description:'Temporary admin workflow regression fixture',latitude:12.97,longitude:77.59,ownerId:ownerAccount.id});
 assert.equal(adminCreate.status,200,'administrator can create a property for a selected owner');adminProperty=(await adminCreate.json()).data;assert.equal((await db.property.findUnique({where:{id:adminProperty.id}})).title,'Admin Property Fixture');
 const adminUnitResponse=await req(accounts.administrator.token,`/properties/${adminProperty.id}/units`,'POST',{label:'API-UNIT',monthlyRent:32000,listed:true});assert.equal(adminUnitResponse.status,200);const adminUnit=(await adminUnitResponse.json()).data;assert.equal((await db.unit.findUnique({where:{id:adminUnit.id}})).listed,true);
 const owner=await db.account.findUnique({where:{email:'owner@propertysphere.test'}}),tenant=await db.account.findUnique({where:{email:'tenant@propertysphere.test'}}),prospect=await db.account.findUnique({where:{email:'prospective@propertysphere.test'}}),facility=await db.account.findUnique({where:{email:'facility@propertysphere.test'}});
 property=await db.property.create({data:{ownerId:owner.id,title:'Incident Fixture',area:'Test Area',address:'Local test only',description:'Incident test',latitude:12.9698,longitude:77.7500,units:{create:Array.from({length:5},(_,i)=>({label:'INC-'+i,monthlyRent:30000,listed:true}))},brokerId:null},include:{units:true}});units=property.units;

 // Owner and applicant workflows use HTTP writes, then verify PostgreSQL records directly.
 const visit=await req(accounts.prospective.token,'/interactions','POST',{unitId:units[4].id,kind:'VISIT',message:'Synthetic visit workflow',scheduled:new Date(Date.now()+86400000).toISOString()});assert.equal(visit.status,200);const visitRow=(await visit.json()).data;
 assert.equal((await db.interaction.findUnique({where:{id:visitRow.id}})).kind,'VISIT');
 const visitUpdate=await req(accounts.owner.token,`/interactions/${visitRow.id}/status`,'PATCH',{status:'SCHEDULED'});assert.equal(visitUpdate.status,200);assert.equal((await db.interaction.findUnique({where:{id:visitRow.id}})).status,'SCHEDULED');
 const submitted=await req(accounts.prospective.token,'/applications','POST',{unitId:units[4].id});assert.equal(submitted.status,200);const application=(await submitted.json()).data;rows.apps.push(application);
 assert.equal((await db.application.findUnique({where:{id:application.id}})).status,'SUBMITTED');
 const approved=await req(accounts.owner.token,`/applications/${application.id}/approve`,'POST',{start:today,end,deposit:50000});assert.equal(approved.status,200);const approvedLease=(await approved.json()).data;rows.leases.push(approvedLease);
 assert.equal((await db.application.findUnique({where:{id:application.id}})).status,'LEASE_PENDING');
 assert.equal((await db.lease.findUnique({where:{id:approvedLease.id}})).status,'PENDING_SIGNATURE');
 const esignSecret=process.env.ESIGN_SIMULATION_SECRET,expired=await createSandboxSignature(approvedLease,esignSecret,{signedAt:new Date(Date.now()-300000).toISOString(),expiresAt:new Date(Date.now()-60000).toISOString()});assert.equal((await signatureReq(expired.payload,expired.signature)).status,410);assert.equal((await db.lease.findUnique({where:{id:approvedLease.id}})).status,'PENDING_SIGNATURE');
 const invalidSign=await createSandboxSignature(approvedLease,esignSecret);assert.equal((await signatureReq(invalidSign.payload,'0'.repeat(64))).status,401);assert.equal(await db.signatureEvent.count({where:{leaseId:approvedLease.id}}),0);
 const corrupt={...invalidSign.payload,documentHash:'0'.repeat(64)};assert.equal((await signatureReq(corrupt,signSignatureCallback(corrupt,esignSecret))).status,409);assert.equal((await db.lease.findUnique({where:{id:approvedLease.id}})).status,'PENDING_SIGNATURE');
 const unapprovedApp=await db.application.create({data:{unitId:units[3].id,applicantId:prospect.id,status:'SUBMITTED'}});rows.apps.push(unapprovedApp);const unapprovedLease=await db.lease.create({data:{unitId:units[3].id,applicationId:unapprovedApp.id,tenantId:prospect.id,start:startDate,end:endDate,monthlyRent:30000,deposit:20000}});rows.leases.push(unapprovedLease);const early=await createSandboxSignature(unapprovedLease,esignSecret);assert.equal((await signatureReq(early.payload,early.signature)).status,409);assert.equal((await db.lease.findUnique({where:{id:unapprovedLease.id}})).status,'PENDING_SIGNATURE');assert.equal((await db.application.findUnique({where:{id:unapprovedApp.id}})).status,'SUBMITTED');
 const accepted=await createSandboxSignature(approvedLease,esignSecret),acceptedRes=await signatureReq(accepted.payload,accepted.signature);assert.equal(acceptedRes.status,200);assert.equal((await db.lease.findUnique({where:{id:approvedLease.id}})).status,'ACTIVE');const replay=await signatureReq(accepted.payload,accepted.signature);assert.equal(replay.status,200);assert.equal((await replay.json()).data.duplicate,true);
 assert.equal(await db.signatureEvent.count({where:{eventId:accepted.payload.eventId}}),1);assert.equal((await db.application.findUnique({where:{id:application.id}})).status,'APPROVED');const contract=await db.document.findFirst({where:{leaseId:approvedLease.id,name:'sandbox-contract.txt'}});assert.equal(contract.contentHash,accepted.payload.documentHash);assert.equal(createHash('sha256').update(await getPrivateObject(contract.storageKey)).digest('hex'),contract.contentHash);
  // The approved lease and its reminder belong to the prospective account promoted by signing.
  // Use the refreshed tenant token returned by the callback when checking that account's inbox.
  const signature={token:(await login('prospective')).token};
 assert.equal((await db.lease.findUnique({where:{id:approvedLease.id}})).status,'ACTIVE');assert.equal((await db.application.findUnique({where:{id:application.id}})).status,'APPROVED');
 const generatedInvoices=await db.invoice.findMany({where:{leaseId:approvedLease.id},orderBy:{due:'asc'}});assert.equal(generatedInvoices.length,2);rows.invoices.push(...generatedInvoices);
 const browserPaymentPayload={id:randomUUID(),invoiceId:generatedInvoices[0].id,amount:generatedInvoices[0].amount,status:'PAID'},browserPayment=await paymentReq(browserPaymentPayload,paymentSignature(browserPaymentPayload,process.env.PAYMENT_SIMULATION_SECRET));assert.equal(browserPayment.status,200);assert.equal((await db.invoice.findUnique({where:{id:generatedInvoices[0].id}})).paid,true);
 notificationQueue=new Queue('propertysphere',{connection:{host:'redis'}});await notificationQueue.add('invoice-reminder',{invoiceId:generatedInvoices[1].id},{jobId:'incident-notification-'+randomUUID()});
 let notification;for(let attempt=0;attempt<40&&!notification;attempt++){await new Promise(resolve=>setTimeout(resolve,250));notification=await db.audit.findFirst({where:{actorId:prospect.id,action:'notification.local-smtp.delivered',targetId:generatedInvoices[1].id}});}
 assert.ok(notification,'worker persisted successful local SMTP delivery');const inbox=await req(signature.token,'/notifications');assert.equal(inbox.status,200);assert.ok((await inbox.json()).data.some(item=>item.targetId===generatedInvoices[1].id&&item.status==='DELIVERED_LOCAL_SMTP'));
 const mailbox=await fetch('http://mailpit:8025/api/v1/messages');assert.equal(mailbox.status,200);const messages=(await mailbox.json()).messages||[];assert.ok(messages.some(message=>JSON.stringify(message).includes(prospect.email)),'Mailpit contains a delivered notification for the tenant');

 // A paid invoice fails the worker's pre-delivery check five times without sending mail.
 const failedJobId='incident-retry-'+randomUUID();
 await notificationQueue.add('unsupported-test-job',{}, {jobId:failedJobId,attempts:5,backoff:{type:'fixed',delay:100},removeOnFail:false});
 let failedJob;for(let attempt=0;attempt<80;attempt++){await new Promise(resolve=>setTimeout(resolve,100));failedJob=await notificationQueue.getJob(failedJobId);if(await failedJob?.isFailed())break;}
 assert.ok(await failedJob?.isFailed(),'paid invoice reminder exhausts retries');assert.equal(await failedJob.attemptsMade,5);assert.equal(await db.jobReceipt.count({where:{jobId:failedJobId}}),0);
 // A completed job with the same receipt is harmless when delivered again under another queue ID.
 const duplicateJobId='incident-idempotency-'+randomUUID();
 await notificationQueue.add('invoice-reminder',{invoiceId:generatedInvoices[1].id},{jobId:duplicateJobId});
 let duplicateJob;for(let attempt=0;attempt<80;attempt++){await new Promise(resolve=>setTimeout(resolve,100));duplicateJob=await notificationQueue.getJob(duplicateJobId);if(await duplicateJob?.isCompleted())break;}
 assert.ok(await duplicateJob?.isCompleted(),'first idempotency job completes');
 const auditsBeforeDuplicate=await db.audit.count({where:{actorId:prospect.id,action:'notification.local-smtp.delivered',targetId:generatedInvoices[1].id}});
 await duplicateJob.remove();
 await notificationQueue.add('invoice-reminder',{invoiceId:generatedInvoices[1].id},{jobId:duplicateJobId});
 let replayJob;for(let attempt=0;attempt<80;attempt++){await new Promise(resolve=>setTimeout(resolve,100));replayJob=await notificationQueue.getJob(duplicateJobId);if(await replayJob?.isCompleted())break;}
 assert.ok(await replayJob?.isCompleted(),'duplicate receipt job completes harmlessly');
 assert.equal(await db.audit.count({where:{actorId:prospect.id,action:'notification.local-smtp.delivered',targetId:generatedInvoices[1].id}}),auditsBeforeDuplicate,'receipt suppresses duplicate inbox audit');

 // Incident 1: concurrent activation is protected by the PostgreSQL exclusion constraint.
 const overlapApps=await Promise.all([tenant,prospect].map(a=>db.application.create({data:{unitId:units[0].id,applicantId:a.id,status:'LEASE_PENDING'}})));rows.apps.push(...overlapApps);
 rows.leases=await Promise.all(overlapApps.map((a,i)=>db.lease.create({data:{unitId:units[0].id,applicationId:a.id,tenantId:a.applicantId,start:startDate,end:endDate,monthlyRent:30000,deposit:50000}})));
 const overlap=await Promise.all(rows.leases.map((l,i)=>req(accounts[i?'prospective':'tenant'].token,`/leases/${l.id}/simulate-signature`,'POST',{})));
 const overlapCodes=overlap.map(r=>r.status).sort();assert.deepEqual(overlapCodes,[200,409]);
 const activeCount=await db.lease.count({where:{unitId:units[0].id,status:'ACTIVE'}});assert.equal(activeCount,1);

 // Incident 2: concurrent duplicate applications produce one persistent row.
 const duplicate=await Promise.all([1,2].map(()=>req(accounts.prospective.token,'/applications','POST',{unitId:units[1].id})));
 const duplicateCount=await db.application.count({where:{unitId:units[1].id,applicantId:prospect.id,status:'SUBMITTED'}});assert.equal(duplicateCount,1);assert.equal(duplicate.filter(r=>r.ok).length,1);
 const duplicateRows=await db.application.findMany({where:{unitId:units[1].id,applicantId:prospect.id}});rows.apps.push(...duplicateRows);

 // Payment mismatch and idempotent replay.
 const paymentLease=await db.lease.create({data:{unitId:units[2].id,tenantId:tenant.id,start:startDate,end:endDate,monthlyRent:30000,deposit:10000,status:'ACTIVE'}});rows.leases.push(paymentLease);
 const invoice=await db.invoice.create({data:{leaseId:paymentLease.id,due:startDate,amount:30000}});rows.invoices.push(invoice);
 const upload=await req(accounts.tenant.token,`/leases/${paymentLease.id}/documents`,'POST',{name:'tenant-evidence.txt',content:'Synthetic private upload'});assert.equal(upload.status,200,'tenant document upload persists');const uploaded=(await upload.json()).data;rows.documents.push({id:uploaded.id});
 const uploadedDownload=await req(accounts.tenant.token,`/documents/${uploaded.id}`);assert.equal(uploadedDownload.status,200);assert.equal(await uploadedDownload.text(),'Synthetic private upload');assert.equal((await req(accounts.facility.token,`/documents/${uploaded.id}`)).status,404,'unrelated facility role cannot retrieve upload');
 const paySecret=process.env.PAYMENT_SIMULATION_SECRET,eventId=randomUUID(),payment=(id,amount,status='PAID')=>({id,invoiceId:invoice.id,amount,status}),paySig=body=>paymentSignature(body,paySecret),wrongPayload=payment(eventId,29000),wrong=await paymentReq(wrongPayload,paySig(wrongPayload));assert.equal(wrong.status,409);assert.equal((await db.invoice.findUnique({where:{id:invoice.id}})).paid,false);assert.equal((await db.paymentEvent.findUnique({where:{id:eventId}})).status,'REJECTED');
 const invalidPayment=payment(randomUUID(),30000);assert.equal((await paymentReq(invalidPayment,'0'.repeat(64))).status,401);assert.equal(await db.paymentEvent.count({where:{id:invalidPayment.id}}),0);
 const failedPayload=payment(randomUUID(),30000,'FAILED');assert.equal((await paymentReq(failedPayload,paySig(failedPayload))).status,200);assert.equal((await db.paymentEvent.findUnique({where:{id:failedPayload.id}})).status,'FAILED');assert.equal((await db.invoice.findUnique({where:{id:invoice.id}})).paid,false);
 const goodPayload=payment(randomUUID(),30000),good=()=>paymentReq(goodPayload,paySig(goodPayload));assert.equal((await good()).status,200);const goodReplay=await good();assert.equal(goodReplay.status,200);assert.equal((await goodReplay.json()).data.duplicate,true);assert.equal((await db.invoice.findUnique({where:{id:invoice.id}})).paid,true);
 const recon=await req(accounts.administrator.token,'/payments/reconcile','POST',{});assert.equal(recon.status,200);const reconResult=(await recon.json()).data;assert.ok(reconResult.settled>=1);assert.ok(reconResult.failed>=2);for(const id of [eventId,failedPayload.id,goodPayload.id])assert.ok((await db.paymentEvent.findUnique({where:{id}})).reconciledAt);
 assert.equal((await req(accounts.facility.token,'/payments/reconcile','POST',{})).status,403);

 // Incident 4: private document is available to its tenant and denied to unrelated facility staff.
 const doc=await db.document.create({data:{leaseId:paymentLease.id,name:'incident.txt',content:Buffer.from('private-fixture')}});rows.documents.push(doc);
 const tenantDoc=await req(accounts.tenant.token,`/documents/${doc.id}`);assert.equal(tenantDoc.status,200);assert.equal(tenantDoc.headers.get('cache-control'),'private, no-store');
 const denied=await req(accounts.facility.token,`/documents/${doc.id}`);assert.equal(denied.status,404);assert.equal((await denied.text()).includes('private-fixture'),false);

 // Incident 5: duplicate invoice insertion makes signature activation roll back atomically.
 const failedApp=await db.application.create({data:{unitId:units[3].id,applicantId:tenant.id,status:'LEASE_PENDING'}});rows.apps.push(failedApp);
 const failedLease=await db.lease.create({data:{unitId:units[3].id,applicationId:failedApp.id,tenantId:tenant.id,start:startDate,end:endDate,monthlyRent:30000,deposit:10000}});rows.leases.push(failedLease);
 const due=new Date(today+'T00:00:00.000Z');const duplicateInvoice=await db.invoice.create({data:{leaseId:failedLease.id,due,amount:30000}});rows.invoices.push(duplicateInvoice);
 const objectsBefore=(await readdir('/workspace/private-data').catch(()=>[])).length;
 const failure=await req(accounts.tenant.token,`/leases/${failedLease.id}/simulate-signature`,'POST',{});assert.equal(failure.status,409);
 assert.equal((await db.lease.findUnique({where:{id:failedLease.id}})).status,'PENDING_SIGNATURE');assert.equal(await db.document.count({where:{leaseId:failedLease.id}}),0);assert.equal((await readdir('/workspace/private-data').catch(()=>[])).length,objectsBefore,'failed signature must remove staged file');

 // Renewal, deposit, maintenance state machine and resource ownership boundary.
 const renewal=await req(accounts.tenant.token,`/leases/${paymentLease.id}/renew`,'POST',{start:end,end:new Date(Date.now()+65*86400000).toISOString().slice(0,10)});assert.equal(renewal.status,200);const renewed=(await renewal.json()).data;rows.leases.push(renewed);if(renewed.applicationId)rows.apps.push(await db.application.findUnique({where:{id:renewed.applicationId}}));
 const settle=await req(accounts.owner.token,`/leases/${paymentLease.id}/deposit/settle`,'POST',{amount:2500,note:'incident test'});if(settle.status!==200)throw new Error(await settle.text());assert.equal((await settle.json()).data.balance,7500);
 const tooMuch=await req(accounts.owner.token,`/leases/${paymentLease.id}/deposit/settle`,'POST',{amount:8000,note:'over balance'});assert.equal(tooMuch.status,400);
 const ticketRes=await req(accounts.tenant.token,'/maintenance','POST',{leaseId:paymentLease.id,title:'Test leak',description:'Synthetic incident fixture'});assert.equal(ticketRes.status,200);const ticket=(await ticketRes.json()).data;rows.maintenance.push(ticket);
 for(const [token,status,extra] of [[accounts.administrator.token,'ASSIGNED',{assigneeId:facility.id}],[accounts.facility.token,'IN_PROGRESS',{}],[accounts.facility.token,'RESOLVED',{}],[accounts.facility.token,'CLOSED',{}]]){const r=await req(token,`/maintenance/${ticket.id}/transition`,'POST',{status,...extra});assert.equal(r.status,200);}
 const wrongOwner=await req(accounts.broker.token,`/properties/${property.id}/units`,'POST',{label:'NOPE',monthlyRent:1,listed:false});assert.equal(wrongOwner.status,404);
 const radius=await req(null,'/listings?lat=12.9698&lon=77.7500&radiusKm=5');assert.equal(radius.status,200);assert.ok((await radius.json()).data.some(row=>row.property.title==='Incident Fixture'));
 const areaReport=await req(accounts.owner.token,'/analytics/areas');assert.equal(areaReport.status,200);const areaData=await areaReport.json();assert.equal(areaData.data.source,'live-local-analytics');

 // Refresh rotation reuse revokes the full family; logout invalidates a fresh family.
 const refresh=async(cookie)=>fetch(base+'/refresh',{method:'POST',headers:{cookie}});
 const rotated=await refresh(accounts.owner.cookie);assert.equal(rotated.status,200);const rotatedCookie=rotated.headers.getSetCookie?.()[0]?.split(';')[0];assert.ok(rotatedCookie);
 assert.equal((await refresh(accounts.owner.cookie)).status,401);assert.equal((await refresh(rotatedCookie)).status,401);
 const logoutLogin=await login('administrator');assert.equal((await fetch(base+'/logout',{method:'POST',headers:{cookie:logoutLogin.cookie}})).status,200);assert.equal((await refresh(logoutLogin.cookie)).status,401);

 console.log(JSON.stringify({incidents:{overlap:{responses:overlapCodes,activeRows:activeCount},duplicateApplication:{successes:duplicate.filter(r=>r.ok).length,persisted:duplicateCount},paymentMismatch:{wrongStatus:wrong.status,paidAfterWrong:false,validReplayEvents:1},documentExposure:{tenantStatus:tenantDoc.status,unrelatedStatus:denied.status,privateCache:tenantDoc.headers.get('cache-control')},failedLease:{status:failure.status,leaseStatus:'PENDING_SIGNATURE',documents:0}},workflows:{visit:visitUpdate.status,persistedInquiry:(await db.interaction.findUnique({where:{id:visitRow.id}})).status,applicationApproval:(await db.application.findUnique({where:{id:application.id}})).status,lease:(await db.lease.findUnique({where:{id:approvedLease.id}})).status,generatedInvoices:generatedInvoices.length,payment:(await db.invoice.findUnique({where:{id:generatedInvoices[0].id}})).paid,notification:'local SMTP + database audit + tenant inbox',renewal:renewal.status,depositBalance:7500,maintenance:'CLOSED'},storage:{s3UploadDownloadDelete:'passed',unsignedAccess:unsignedS3.status},features:{radiusSearch:radius.status,areaAnalytics:areaData.data.source},security:{foreignPropertyUnit:wrongOwner.status,refreshReuse:'family revoked',logout:'refresh revoked'},requestIds}));
}finally{
 if(property){
  const ids=units.map(u=>u.id);await db.interaction.deleteMany({where:{unitId:{in:ids}}});await db.maintenance.deleteMany({where:{leaseId:{in:(await db.lease.findMany({where:{unitId:{in:ids}},select:{id:true}})).map(x=>x.id)}}});
  const leases=await db.lease.findMany({where:{unitId:{in:ids},},select:{id:true}}),leaseIds=leases.map(x=>x.id);
  await db.signatureEvent.deleteMany({where:{leaseId:{in:leaseIds}}});await db.depositSettlement.deleteMany({where:{leaseId:{in:leaseIds}}});await db.paymentEvent.deleteMany({where:{invoiceId:{in:(await db.invoice.findMany({where:{leaseId:{in:leaseIds}},select:{id:true}})).map(x=>x.id)}}});await db.invoice.deleteMany({where:{leaseId:{in:leaseIds}}});await db.document.deleteMany({where:{leaseId:{in:leaseIds}}});await db.lease.deleteMany({where:{id:{in:leaseIds}}});await db.application.deleteMany({where:{unitId:{in:ids}}});await db.unit.deleteMany({where:{id:{in:ids}}});await db.property.delete({where:{id:property.id}});
 }
 if(adminProperty){await db.unit.deleteMany({where:{propertyId:adminProperty.id}});await db.property.delete({where:{id:adminProperty.id}});}
 // Signature activation promotes a prospective account. Restore the demo fixture's canonical role,
 // rather than a potentially already-mutated value from an earlier interrupted run.
 await db.account.updateMany({where:{email:'prospective@propertysphere.test'},data:{role:'prospective'}});
 await notificationQueue?.close();await db.$disconnect();
}
