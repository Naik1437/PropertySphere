import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const storageDir=await mkdtemp(join(tmpdir(),'ps-private-'));
process.env.PRIVATE_STORAGE_DIR=storageDir;
const storage=await import('./storage.mjs?integration-test');
const {mountPayments,paymentSignature}=await import('./payments.mjs');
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
});
