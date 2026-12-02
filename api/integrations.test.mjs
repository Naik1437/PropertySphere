import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const storageDir=await mkdtemp(join(tmpdir(),'ps-private-'));
process.env.PRIVATE_STORAGE_DIR=storageDir;
const storage=await import('./storage.mjs?integration-test');
const {mountPayments,paymentSignature,recordPaymentCallback,reconcilePaymentEvents}=await import('./payments.mjs');
const {createSandboxSignature,acceptSignatureCallback,contractBytes}=await import('./signatures.mjs');
const oldSimulation=process.env.ENABLE_SIMULATIONS, oldSecret=process.env.PAYMENT_SIMULATION_SECRET;
const secret='local-test-payment-key-12345678901234567890';
process.env.ENABLE_SIMULATIONS='true'; process.env.PAYMENT_SIMULATION_SECRET=secret;
afterAll(async()=>{await rm(storageDir,{recursive:true,force:true});if(oldSimulation===undefined)delete process.env.ENABLE_SIMULATIONS;else process.env.ENABLE_SIMULATIONS=oldSimulation;if(oldSecret===undefined)delete process.env.PAYMENT_SIMULATION_SECRET;else process.env.PAYMENT_SIMULATION_SECRET=oldSecret;});

describe('local integration boundaries',()=>{
 it('stores private objects under opaque keys and rejects traversal',async()=>{
  const bytes=Buffer.from('synthetic private lease'); const key=await storage.putPrivateObject(bytes);
  expect(key).toMatch(/^[0-9a-f-]{36}\.blob$/); expect(await storage.getPrivateObject(key)).toEqual(bytes);
  if(process.platform!=='win32'){expect((await stat(storageDir)).mode&0o777).toBe(0o700);expect((await stat(join(storageDir,key))).mode&0o777).toBe(0o600);}
  await expect(storage.getPrivateObject('../private-data')).rejects.toThrow('Invalid private object key');
  await storage.removePrivateObject(key); await expect(storage.getPrivateObject(key)).rejects.toThrow();
 });
 it('validates webhook HMAC and makes a replay idempotent',async()=>{
  let paid=false,events=new Map(),audits=0;
  const tx={invoice:{findUnique:async()=>({id:invoiceId,amount:42000}),updateMany:async()=>{if(paid)return {count:0};paid=true;return {count:1};}},paymentEvent:{createMany:async({data})=>{if(events.has(data[0].id))return {count:0};events.set(data[0].id,data[0]);return {count:1};},findUnique:async({where})=>events.get(where.id),update:async({where,data})=>{const event=events.get(where.id);events.set(where.id,{...event,...data});return events.get(where.id);}},audit:{create:async()=>{audits++;}}};
  const db={$transaction:fn=>fn(tx)}; let handler;
  mountPayments({post:(_path,fn)=>{handler=fn;}},db,(status,message)=>Object.assign(new Error(message),{status}));
  const id=randomUUID(),invoiceId=randomUUID(),payload={id,invoiceId,amount:42000,status:'PAID'},signature=paymentSignature(payload,secret);
  const invoke=async(sig)=>{let body,status=200;const res={status(value){status=value;return this;},json(value){body=value;return this;}};await handler({body:payload,get:()=>sig},res);return {body,status};};
  await expect(invoke('00'.repeat(32))).rejects.toMatchObject({status:401});
  expect(await invoke(signature)).toEqual({body:{data:{accepted:true,status:'SETTLED'}},status:200}); expect(await invoke(signature)).toEqual({body:{data:{accepted:true,duplicate:true,status:'SETTLED'}},status:200});
  expect(events.size).toBe(1); expect(paid).toBe(true); expect(audits).toBe(1);
 });
 it('rejects mismatched and failed payments without marking the invoice paid, and reconciles persisted outcomes',async()=>{
  const invoiceId=randomUUID(),paid={value:false},events=new Map(),audits=[];
  const invoice={id:invoiceId,amount:42000};
  const tx={invoice:{findUnique:async()=>invoice,updateMany:async()=>{if(paid.value)return {count:0};paid.value=true;return {count:1};}},paymentEvent:{createMany:async({data})=>{if(events.has(data[0].id))return {count:0};events.set(data[0].id,{...data[0],reconciledAt:null});return {count:1};},findUnique:async({where})=>events.get(where.id),update:async({where,data})=>{const row={...events.get(where.id),...data};events.set(where.id,row);return row;},findMany:async()=>[...events.values()].filter(e=>!e.reconciledAt),delete:async({where})=>events.delete(where.id)},audit:{create:async({data})=>audits.push(data)}};
  const db={$transaction:fn=>fn(tx)},fail=(status,message)=>Object.assign(new Error(message),{status});
  const mismatch={id:randomUUID(),invoiceId,amount:42001,status:'PAID'};
  await expect(recordPaymentCallback(db,mismatch,paymentSignature(mismatch,secret),secret,fail)).resolves.toMatchObject({status:409,data:{status:'REJECTED'}});
  const declined={id:randomUUID(),invoiceId,amount:42000,status:'FAILED'};
  await expect(recordPaymentCallback(db,declined,paymentSignature(declined,secret),secret,fail)).resolves.toMatchObject({status:200,data:{status:'FAILED'}});
  await expect(recordPaymentCallback(db,declined,paymentSignature(declined,secret),secret,fail)).resolves.toMatchObject({status:200,data:{duplicate:true,status:'FAILED'}});
  expect(paid.value).toBe(false);
  await expect(reconcilePaymentEvents(db)).resolves.toMatchObject({processed:2,settled:0,failed:2,discrepant:0});
  expect([...events.values()].every(e=>e.reconciledAt instanceof Date)).toBe(true);
  expect(audits.map(a=>a.action)).toEqual(['payment.rejected.amount-mismatch','payment.failed']);
 });
 it('reconciles a paid event and flags a ledger discrepancy',async()=>{
  const goodId=randomUUID(),badId=randomUUID(),events=new Map([[goodId,{id:goodId,invoiceId:'paid',amount:10,status:'SETTLED',reconciledAt:null}],[badId,{id:badId,invoiceId:'unpaid',amount:10,status:'SETTLED',reconciledAt:null}]]),audits=[];
  const tx={invoice:{findUnique:async({where})=>where.id==='paid'?{paid:true,amount:10}:{paid:false,amount:10}},paymentEvent:{findMany:async()=>[...events.values()],update:async({where,data})=>{const row={...events.get(where.id),...data};events.set(where.id,row);return row;}},audit:{create:async({data})=>audits.push(data)}};
  const result=await reconcilePaymentEvents({$transaction:fn=>fn(tx)});
  expect(result).toMatchObject({processed:2,settled:1,failed:0,discrepant:1});
  expect(events.get(badId).status).toBe('RECONCILIATION_REQUIRED');
  expect(audits).toHaveLength(1);
 });
 it('enforces signature expiry, approval and document integrity before activation, then accepts an exact replay',async()=>{
  const leaseId=randomUUID(),applicationId=randomUUID(),tenantId=randomUUID(),secret='local-test-esign-key-12345678901234567890';
  const lease={id:leaseId,applicationId,tenantId,unitId:randomUUID(),status:'PENDING_SIGNATURE',start:new Date('2027-01-01T00:00:00Z'),end:new Date('2028-01-01T00:00:00Z'),monthlyRent:42000,deposit:84000,application:{status:'LEASE_PENDING'}};
  let approved=true,activated=false,event=null,documents=0;const auditRows=[];
  const tx={lease:{updateMany:async()=>{if(activated)return {count:0};activated=true;return {count:1};}},signatureEvent:{createMany:async({data})=>{if(event)return {count:0};event=data[0];return {count:1};}},invoice:{createMany:async()=>{}},document:{create:async()=>{documents++;}},application:{update:async()=>{}},account:{findUnique:async()=>({id:tenantId,role:'prospective'}),update:async()=>{}},audit:{create:async({data})=>auditRows.push(data)}};
  const db={signatureEvent:{findUnique:async()=>event},lease:{findUnique:async()=>approved?lease:{...lease,application:{status:'SUBMITTED'}}},audit:{create:async({data})=>auditRows.push(data)},$transaction:fn=>fn(tx)};
  const fail=(status,message)=>Object.assign(new Error(message),{status}),invoke=async options=>{const signed=await createSandboxSignature(lease,secret,options);return {signed,result:await acceptSignatureCallback(db,signed.payload,signed.signature,secret,fail)}};
  const expired=await createSandboxSignature(lease,secret,{signedAt:'2020-01-01T00:00:00.000Z',expiresAt:'2020-01-01T00:15:00.000Z'});
  await expect(acceptSignatureCallback(db,expired.payload,expired.signature,secret,fail)).rejects.toMatchObject({status:410});
  approved=false;const unapproved=await createSandboxSignature(lease,secret);await expect(acceptSignatureCallback(db,unapproved.payload,unapproved.signature,secret,fail)).rejects.toMatchObject({status:409});expect(activated).toBe(false);approved=true;
  const altered=await createSandboxSignature(lease,secret);altered.payload.documentHash='0'.repeat(64);altered.signature=(await import('./signatures.mjs')).signSignatureCallback(altered.payload,secret);await expect(acceptSignatureCallback(db,altered.payload,altered.signature,secret,fail)).rejects.toMatchObject({status:409});expect(activated).toBe(false);
  const {signed,result}=await invoke();expect(result).toMatchObject({accepted:true,duplicate:false,status:'ACTIVE'});expect(documents).toBe(1);
  await expect(acceptSignatureCallback(db,signed.payload,signed.signature,secret,fail)).resolves.toMatchObject({accepted:true,duplicate:true});expect(documents).toBe(1);
  expect(contractBytes(lease).toString()).toContain('NOT LEGALLY BINDING');
 });
});
