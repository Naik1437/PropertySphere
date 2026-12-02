import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src=readFileSync(new URL('./app.mjs',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./payments.mjs',import.meta.url),'utf8');
const routes=[...src.matchAll(/api\.(get|post|patch|put|delete)\(['"]([^'"]+)/g)].map(m=>`${m[1].toUpperCase()} ${m[2].replace(/:([A-Za-z0-9_]+)/g,'{$1}')}`);
const openapi=JSON.parse(readFileSync(new URL('../docs/openapi.json',import.meta.url),'utf8'));
const postman=JSON.parse(readFileSync(new URL('../docs/propertysphere.postman_collection.json',import.meta.url),'utf8'));
const documented=Object.entries(openapi.paths).flatMap(([path,methods])=>Object.keys(methods).map(method=>`${method.toUpperCase()} ${path}`));
const flattenItems=items=>items.flatMap(item=>item.item?flattenItems(item.item):[item]);
const requests=flattenItems(postman.item).map(item=>`${item.request.method.toUpperCase()} ${String(item.request.url).replace('{{baseUrl}}','').replaceAll('{{id}}','{id}').replace(/\{\{[A-Za-z]+Id\}\}/g,'{id}')}`);

describe('API documentation parity',()=>{
 it('documents every statically registered Express route in OpenAPI and Postman',()=>{
  expect(routes.filter(route=>!documented.includes(route))).toEqual([]);
  expect(routes.filter(route=>!requests.includes(route))).toEqual([]);
 });
 it('documents bearer or cookie authentication on protected operations and response envelopes',()=>{
  for(const [path,methods] of Object.entries(openapi.paths)) for(const [method,operation] of Object.entries(methods)) {
   if(path==='/documents/{id}') expect(openapi.components.schemas[operation.responses?.['200']?.content?.['application/octet-stream']?.schema?.$ref?.split('/').pop()]?.format).toBe('binary');
   else expect(operation.responses?.['200']?.content?.['application/json']?.schema).toBeDefined();
   if(!['/health','/ready','/login','/refresh','/listings','/webhooks/payment','/webhooks/esign-sandbox/callback'].includes(path)) expect(operation.security?.length).toBeGreaterThan(0);
  }
 });
 it('documents signed payment and e-sign callbacks, reconciliation and simulator gating',()=>{
  const payment=openapi.paths['/webhooks/payment'].post;
  expect(payment.parameters.find(p=>p.name==='X-PropertySphere-Signature').required).toBe(true);
  expect(payment.requestBody.content['application/json'].schema.properties.status.enum).toEqual(['PAID','FAILED']);
  expect(payment.responses['409']).toBeDefined();
  const signature=openapi.paths['/webhooks/esign-sandbox/callback'].post;
  expect(signature.parameters.find(p=>p.name==='X-PropertySphere-Esign-Signature').required).toBe(true);
  expect(signature.requestBody.content['application/json'].schema.required).toEqual(['eventId','leaseId','status','documentHash','signedAt','expiresAt']);
  expect(signature.responses['410']).toBeDefined();expect(signature.responses['409']).toBeDefined();
  expect(openapi.paths['/payments/reconcile'].post.security).toBeDefined();
  expect(postman.item.some(item=>item.name==='POST /webhooks/esign-sandbox/callback')).toBe(true);
  expect(postman.item.some(item=>item.name==='POST /payments/reconcile')).toBe(true);
 });
});
