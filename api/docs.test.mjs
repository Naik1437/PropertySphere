import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src=readFileSync(new URL('./app.mjs',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./payments.mjs',import.meta.url),'utf8');
const routes=[...src.matchAll(/api\.(get|post|patch|put|delete)\(['"]([^'"]+)/g)].map(m=>`${m[1].toUpperCase()} ${m[2].replace(/:([A-Za-z0-9_]+)/g,'{$1}')}`);
const openapi=JSON.parse(readFileSync(new URL('../docs/openapi.json',import.meta.url),'utf8'));
const postman=JSON.parse(readFileSync(new URL('../docs/propertysphere.postman_collection.json',import.meta.url),'utf8'));
const documented=Object.entries(openapi.paths).flatMap(([path,methods])=>Object.keys(methods).map(method=>`${method.toUpperCase()} ${path}`));
const requests=postman.item.map(item=>`${item.request.method.toUpperCase()} ${String(item.request.url).replace('{{baseUrl}}','').replaceAll('{{id}}','{id}')}`);

describe('API documentation parity',()=>{
 it('documents every statically registered Express route in OpenAPI and Postman',()=>{
  expect(routes.filter(route=>!documented.includes(route))).toEqual([]);
  expect(routes.filter(route=>!requests.includes(route))).toEqual([]);
 });
 it('documents bearer or cookie authentication on protected operations and response envelopes',()=>{
  for(const [path,methods] of Object.entries(openapi.paths)) for(const [method,operation] of Object.entries(methods)) {
   if(path==='/documents/{id}') expect(openapi.components.schemas[operation.responses?.['200']?.content?.['application/octet-stream']?.schema?.$ref?.split('/').pop()]?.format).toBe('binary');
   else expect(operation.responses?.['200']?.content?.['application/json']?.schema).toBeDefined();
   if(!['/health','/ready','/login','/refresh','/listings','/webhooks/payment'].includes(path)) expect(operation.security?.length).toBeGreaterThan(0);
  }
 });
});
