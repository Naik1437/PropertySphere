const fs=require('node:fs');
const routes={
 '/health':['get'],'/ready':['get'],'/login':['post'],'/listings':['get'],'/me':['get'],
 '/interactions':['get','post'],'/applications':['get','post'],'/applications/{id}/approve':['post'],
 '/leases':['get'],'/leases/{id}/simulate-signature':['post'],'/leases/{id}/documents':['get'],
 '/documents/{id}':['get'],'/maintenance':['get','post'],'/maintenance/{id}/transition':['post'],
 '/webhooks/payment':['post']
};
const base='http://localhost:3000/api/v1';
const paths={};
const item=[];
for(const [path,methods] of Object.entries(routes)){
 paths[path]={};
 for(const method of methods){
  const publicRoute=['/health','/ready','/login','/listings','/webhooks/payment'].includes(path);
  paths[path][method]={summary:method.toUpperCase()+' '+path,
   security:publicRoute?[]:[{bearer:[]}],
   parameters:path.includes('{id}')?[{in:'path',name:'id',required:true,schema:{type:'string',format:'uuid'}}]:[],
   responses:{200:{description:'Successful response'},400:{description:'Invalid input'},401:{description:'Authentication failed'},404:{description:'Unavailable'},409:{description:'Conflict'}}};
  item.push({name:method.toUpperCase()+' '+path,request:{method:method.toUpperCase(),url:'{{baseUrl}}'+path.replace('{id}','{{id}}'),header:publicRoute?[]:[{key:'Authorization',value:'Bearer {{token}}'}]}});
 }
}
const write=(file,value)=>fs.writeFileSync('docs/'+file,JSON.stringify(value,null,2)+'\n');
write('openapi.json',{openapi:'3.0.3',info:{title:'PropertySphere API',version:'1.0.0'},servers:[{url:base}],components:{securitySchemes:{bearer:{type:'http',scheme:'bearer',bearerFormat:'JWT'}}},paths});
write('propertysphere.postman_collection.json',{info:{name:'PropertySphere',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},variable:[{key:'baseUrl',value:base},{key:'token',value:''},{key:'id',value:''}],item});
