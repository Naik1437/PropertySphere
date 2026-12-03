import {mkdir,readFile,writeFile,unlink,stat,chmod} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID,createHash,createHmac} from 'node:crypto';
import {del, get, put} from '@vercel/blob';

const root=resolve(process.env.PRIVATE_STORAGE_DIR||'private-data');
const sha256=value=>createHash('sha256').update(value).digest('hex');
const hmac=(key,value)=>createHmac('sha256',key).update(value).digest();
function s3Config(){return {endpoint:new URL(process.env.S3_ENDPOINT||'http://objectstore:8333'),bucket:process.env.S3_BUCKET||'propertysphere-private',region:process.env.S3_REGION||'us-east-1',accessKey:process.env.S3_ACCESS_KEY,secretKey:process.env.S3_SECRET_KEY};}
async function s3Request(method,key='',body=Buffer.alloc(0)){
 const cfg=s3Config();if(!cfg.accessKey||!cfg.secretKey)throw new Error('S3 credentials are not configured');
 const path='/'+cfg.bucket+(key?'/'+key.split('/').map(encodeURIComponent).join('/'):'');
 const url=new URL(path,cfg.endpoint),host=url.host,date=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),payloadHash=sha256(body);
 const signedHeaders='host;x-amz-content-sha256;x-amz-date';
 const canonicalHeaders=`host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${date}`;
 const canonicalRequest=`${method}\n${url.pathname}\n\n${canonicalHeaders}\n\n${signedHeaders}\n${payloadHash}`;
 const scope=`${day}/${cfg.region}/s3/aws4_request`,toSign=`AWS4-HMAC-SHA256\n${date}\n${scope}\n${sha256(canonicalRequest)}`;
 const signingKey=hmac(hmac(hmac(hmac(Buffer.from('AWS4'+cfg.secretKey),day),cfg.region),'s3'),'aws4_request');
 const signature=createHmac('sha256',signingKey).update(toSign).digest('hex');
 return fetch(url,{method,headers:{Host:host,'x-amz-date':date,'x-amz-content-sha256':payloadHash,Authorization:`AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`},...(method==='GET'||method==='DELETE'?{}:{body})});
}
let bucketReady;
async function ensureBucket(){if(!bucketReady)bucketReady=(async()=>{for(let i=0;i<30;i++){try{const response=await s3Request('PUT');if(response.ok||response.status===409)return;throw new Error(`S3 bucket initialization failed: ${response.status}`);}catch(error){if(i===29)throw error;await new Promise(resolve=>setTimeout(resolve,500));}}})();await bucketReady;}
export async function putPrivateObject(bytes,key=randomUUID()+'.blob'){
 if(!/^[0-9a-f-]{36}\.blob$/.test(key))throw new Error('Invalid private object key');
 if(process.env.OBJECT_STORAGE_DRIVER==='blob'){
  await put(key,Buffer.from(bytes),{access:'private',addRandomSuffix:false});
  return key;
 }
 if(process.env.OBJECT_STORAGE_DRIVER==='s3'){await ensureBucket();const response=await s3Request('PUT',key,Buffer.from(bytes));if(!response.ok)throw new Error(`Private object upload failed: ${response.status}`);return key;}
 await mkdir(root,{recursive:true,mode:0o700});const info=await stat(root);if(typeof process.getuid==='function'&&info.uid===process.getuid())await chmod(root,0o700);await writeFile(join(root,key),bytes,{flag:'wx',mode:0o600});return key;
}
export async function getPrivateObject(key){if(!/^[0-9a-f-]{36}\.blob$/.test(key))throw new Error('Invalid private object key');
 if(process.env.OBJECT_STORAGE_DRIVER==='blob'){
  const object=await get(key,{access:'private'});
  if(!object?.stream)throw new Error('Private object unavailable');
  return Buffer.from(await new Response(object.stream).arrayBuffer());
 }
 if(process.env.OBJECT_STORAGE_DRIVER==='s3'){await ensureBucket();const response=await s3Request('GET',key);if(!response.ok)throw new Error(`Private object unavailable: ${response.status}`);return Buffer.from(await response.arrayBuffer());}return readFile(join(root,key));}
export async function removePrivateObject(key){if(!/^[0-9a-f-]{36}\.blob$/.test(key))throw new Error('Invalid private object key');
 if(process.env.OBJECT_STORAGE_DRIVER==='blob'){await del(key);return;}
 if(process.env.OBJECT_STORAGE_DRIVER==='s3'){await ensureBucket();const response=await s3Request('DELETE',key);if(!response.ok&&response.status!==404)throw new Error(`Private object deletion failed: ${response.status}`);return;}await unlink(join(root,key));}
