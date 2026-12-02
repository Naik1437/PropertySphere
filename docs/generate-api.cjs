const fs=require('node:fs');
const routes={
 '/health':['get'],'/ready':['get'],'/login':['post'],'/refresh':['post'],'/logout':['post'],'/listings':['get'],'/me':['get'],
 '/interactions':['get','post'],'/interactions/{id}/status':['patch'],'/applications':['get','post'],'/applications/{id}/approve':['post'],
 '/leases':['get'],'/leases/{id}/renew':['post'],'/leases/{id}/simulate-signature':['post'],'/leases/{id}/deposit/settle':['post'],'/leases/{id}/documents':['get'],
 '/properties':['get','post'],'/properties/{id}/units':['post'],'/invoices':['get'],'/invoices/{id}/simulate-pay':['post'],
 '/analytics/portfolio':['get'],'/analytics/areas':['get'],
 '/documents/{id}':['get'],'/maintenance':['get','post'],'/maintenance/{id}/transition':['post'],
 '/webhooks/payment':['post']
};
const base='http://localhost:3000/api/v1';
const cookieRoutes=new Set(['/refresh','/logout']);
const bodyRoutes=new Set(['/login','/webhooks/payment','/interactions','/interactions/{id}/status','/applications','/applications/{id}/approve','/properties','/properties/{id}/units','/leases/{id}/renew','/leases/{id}/deposit/settle','/maintenance','/maintenance/{id}/transition']);
const paths={};
const item=[];
for(const [path,methods] of Object.entries(routes)){
 paths[path]={};
 for(const method of methods){
  const publicRoute=['/health','/ready','/login','/listings','/webhooks/payment'].includes(path);
  const cookieRoute=cookieRoutes.has(path);
  paths[path][method]={summary:method.toUpperCase()+' '+path,
   security:cookieRoute?[{refreshCookie:[]}]:publicRoute?[]:[{bearer:[]}],
   parameters:[...(path.includes('{id}')?[{in:'path',name:'id',required:true,schema:{type:'string',format:'uuid'}}]:[]),...(path==='/listings'?['q','page','max','lat','lon','radiusKm'].map(name=>({in:'query',name,required:false,schema:{type:name==='q'?'string':'number'}})):[])],
   ...(bodyRoutes.has(path)?{requestBody:{required:true,content:{'application/json':{schema:{type:'object',additionalProperties:true}}}}}:{ }),
   ...(path==='/webhooks/payment'?{parameters:[{in:'header',name:'X-PropertySphere-Signature',required:true,schema:{type:'string',pattern:'^[0-9a-f]{64}$'}}]}:{}),
   responses:{200:{description:'Successful response'},400:{description:'Invalid input'},401:{description:'Authentication failed'},404:{description:'Unavailable'},409:{description:'Conflict'}}};
  item.push({name:method.toUpperCase()+' '+path,request:{method:method.toUpperCase(),url:'{{baseUrl}}'+path.replace('{id}','{{id}}'),header:publicRoute?[]:[{key:'Authorization',value:'Bearer {{token}}'}]}});
 }
}
const write=(file,value)=>fs.writeFileSync('docs/'+file,JSON.stringify(value,null,2)+'\n');
write('openapi.json',{openapi:'3.0.3',info:{title:'PropertySphere API',version:'1.0.0',description:'PropertySphere REST API. Payment simulation routes are enabled only when configured. Refresh sessions use a same-site httpOnly cookie.'},servers:[{url:base}],components:{securitySchemes:{bearer:{type:'http',scheme:'bearer',bearerFormat:'JWT'},refreshCookie:{type:'apiKey',in:'cookie',name:'ps_refresh'}}},paths});
write('propertysphere.postman_collection.json',{info:{name:'PropertySphere',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},variable:[{key:'baseUrl',value:base},{key:'token',value:''},{key:'id',value:''}],item});
