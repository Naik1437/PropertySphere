import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

let app;
beforeAll(async()=>{
 process.env.JWT_SECRET ||= 'test-only-propertysphere-key-1234567890';
 ({app}=await import('./app.mjs'));
});

describe('API boundary',()=>{
 it('responds to process health with a request id',async()=>{
  const response=await request(app).get('/api/v1/health').expect(200);
  expect(response.body.data.status).toBe('ok');
  expect(response.headers['x-request-id']).toBeTruthy();
 });
 it('requires a bearer token before reading a private document',async()=>{
  await request(app).get('/api/v1/documents/00000000-0000-4000-8000-000000000001').expect(401);
 });
 it('requires authentication before private lease document upload',async()=>{
  await request(app).post('/api/v1/leases/00000000-0000-4000-8000-000000000001/documents').send({name:'private.txt',content:'fixture'}).expect(401);
 });
 it('requires authentication for notification history',async()=>{
  await request(app).get('/api/v1/notifications').expect(401);
 });
 it('keeps the e-signature simulator disabled unless explicitly enabled',async()=>{
  const prior=process.env.ENABLE_SIMULATIONS;delete process.env.ENABLE_SIMULATIONS;
  try{await request(app).post('/api/v1/webhooks/esign-sandbox/callback').send({}).expect(404);}
  finally{if(prior!==undefined)process.env.ENABLE_SIMULATIONS=prior;}
 });
 it('keeps the payment simulator disabled unless explicitly enabled',async()=>{
  const prior=process.env.ENABLE_SIMULATIONS;delete process.env.ENABLE_SIMULATIONS;
  try{await request(app).post('/api/v1/webhooks/payment').send({}).expect(404);}
  finally{if(prior!==undefined)process.env.ENABLE_SIMULATIONS=prior;}
 });
 it('rejects malformed login input before querying PostgreSQL',async()=>{
  await request(app).post('/api/v1/login').send({email:'invalid'}).expect(400);
 });
 it('requires the complete coordinate triple for radius search',async()=>{
  await request(app).get('/api/v1/listings?radiusKm=5').expect(400);
 });
 it('rejects refresh without the httpOnly refresh cookie',async()=>{
  await request(app).post('/api/v1/refresh').expect(401);
 });
 it('requires authentication for deposit settlement',async()=>{
  await request(app).post('/api/v1/leases/00000000-0000-4000-8000-000000000001/deposit/settle').send({amount:1,note:'x'}).expect(401);
 });
});
