const fs = require('node:fs');
const file = 'docs/propertysphere.postman_collection.json';
const collection = JSON.parse(fs.readFileSync(file, 'utf8'));
const raw = (path, body, method, name, test='pm.test("Successful API response",()=>pm.expect(pm.response.code).to.be.oneOf([200,201]));') => ({name, request:{method, url:'{{baseUrl}}'+path, header:[{key:'Content-Type',value:'application/json'}], body:{mode:'raw',raw:JSON.stringify(body),options:{raw:{language:'json'}}}}, event:[{listen:'test',script:{type:'text/javascript',exec:test.split('\n')}}]});
const req=(name,path,method,body,token,test)=>{const x=raw(path,body,method,name,test);if(token)x.request.auth={type:'bearer',bearer:{token:`{{${token}}}`}};return x;};
const workflow = [
 req('01 Owner login','/login','POST',{email:'owner@propertysphere.test',password:'PropertySphereDemo1!'},null,`pm.test("Owner login",()=>pm.response.to.have.status(200));pm.environment.set("ownerToken",pm.response.json().data.token);`),
 req('02 Owner property','/properties','GET',null,'ownerToken',`pm.test("Owner properties",()=>pm.response.to.have.status(200));pm.environment.set("propertyId",pm.response.json().data[0].id);`),
 req('03 Create unit','/properties/{{propertyId}}/units','POST',{label:'Newman-{{$guid}}',monthlyRent:27500,listed:true},'ownerToken',`pm.test("Unit created",()=>pm.response.to.have.status(200));pm.environment.set("unitId",pm.response.json().data.id);`),
 req('04 Applicant login','/login','POST',{email:'prospective@propertysphere.test',password:'PropertySphereDemo1!'},null,`pm.test("Applicant login",()=>pm.response.to.have.status(200));pm.environment.set("tenantToken",pm.response.json().data.token);`),
 req('05 Submit application','/applications','POST',{unitId:'{{unitId}}'},'tenantToken',`pm.test("Application submitted",()=>pm.response.to.have.status(200));pm.environment.set("applicationId",pm.response.json().data.id);`),
 req('06 Approve application','/applications/{{applicationId}}/approve','POST',{start:'2027-03-01',end:'2027-04-01',deposit:25000},'ownerToken',`pm.test("Lease approved",()=>pm.response.to.have.status(200));const x=pm.response.json().data;pm.environment.set("leaseId",x.id);for(const k of ["unitId","applicationId","tenantId","start","end","monthlyRent","deposit"])pm.environment.set("lease_"+k,x[k]);`),
 req('07 Signed e-sign sandbox callback','/webhooks/esign-sandbox/callback','POST',{},null,`pm.test("Signed e-sign callback activates lease",()=>pm.response.to.have.status(200));pm.expect(pm.response.json().data.accepted).equal(true);`),
 req('08 Tenant role login after signing','/login','POST',{email:'prospective@propertysphere.test',password:'PropertySphereDemo1!'},null,`pm.test("Promoted tenant login",()=>pm.response.to.have.status(200));pm.environment.set("tenantToken",pm.response.json().data.token);`),
 req('09 Tenant invoices','/invoices','GET',null,'tenantToken',`pm.test("Invoices listed",()=>pm.response.to.have.status(200));const rows=pm.response.json().data;const unpaid=rows.find(x=>!x.paid);pm.expect(unpaid).to.exist;pm.environment.set("invoiceId",unpaid.id);pm.environment.set("callbackInvoiceId",unpaid.id);pm.environment.set("callbackAmount",unpaid.amount);`),
 req('10 Signed payment webhook','/webhooks/payment','POST',{id:'',invoiceId:'{{callbackInvoiceId}}',amount:'{{callbackAmount}}',status:'PAID'},null,`pm.test("Signed payment webhook accepted",()=>pm.response.to.have.status(200));pm.expect(pm.response.json().data.accepted).equal(true);`),
 req('11 Sandbox invoice payment','/invoices/{{invoiceId}}/simulate-pay','POST',{},'tenantToken',`pm.test("Invoice paid",()=>pm.response.to.have.status(200));pm.expect(pm.response.json().data.paid).equal(true);`),
 req('12 Tenant inbox','/notifications','GET',null,'tenantToken',`pm.test("Tenant inbox",()=>pm.response.to.have.status(200));`),
 req('13 Owner analytics','/analytics/portfolio','GET',null,'ownerToken',`pm.test("Portfolio analytics",()=>pm.response.to.have.status(200));`),
 req('14 Expected authorization rejection','/payments/reconcile','POST',{},'tenantToken',`pm.test("Non-admin denied reconciliation",()=>pm.response.to.have.status(403));`)
];
const payment=workflow[9];payment.request.header.push({key:'X-PropertySphere-Signature',value:'{{paymentSignature}}'});
payment.event=[{listen:'prerequest',script:{type:'text/javascript',exec:[`var CryptoJS=require('crypto-js');const p=JSON.parse(pm.request.body.raw);p.id=pm.variables.replaceIn("{{$guid}}");p.invoiceId=pm.environment.get("callbackInvoiceId");p.amount=Number(pm.environment.get("callbackAmount"));pm.request.body.update(JSON.stringify(p));const canonical=[p.id,p.invoiceId,p.amount,p.status].join("\\n");pm.request.headers.upsert({key:"X-PropertySphere-Signature",value:CryptoJS.HmacSHA256(canonical,pm.environment.get("paymentSecret")).toString()});`]}},{listen:'test',script:{type:'text/javascript',exec:['pm.test("Signed payment callback accepted",()=>pm.response.to.have.status(200));pm.expect(pm.response.json().data.accepted).equal(true);']}}];
const callback=workflow[6];
callback.request.header.push({key:'X-PropertySphere-Esign-Signature',value:'{{esignSignature}}'});
callback.event=[{listen:'prerequest',script:{type:'text/javascript',exec:[`var CryptoJS=require('crypto-js');const e=pm.environment;const signedAt=new Date().toISOString(),expiresAt=new Date(Date.now()+15*60*1000).toISOString(),id=pm.variables.replaceIn("{{$guid}}");const date=x=>String(x).slice(0,10);const bytes=["PROPERTYSPHERE LOCAL E-SIGNATURE SANDBOX","NOT LEGALLY BINDING","Lease: "+e.get("leaseId"),"Application: "+e.get("lease_applicationId"),"Tenant: "+e.get("lease_tenantId"),"Unit: "+e.get("lease_unitId"),"Start: "+date(e.get("lease_start")),"End: "+date(e.get("lease_end")),"Monthly rent: INR "+e.get("lease_monthlyRent"),"Deposit: INR "+e.get("lease_deposit")].join("\\n");const hash=CryptoJS.SHA256(bytes).toString();const p={eventId:id,leaseId:e.get("leaseId"),status:"SIGNED",documentHash:hash,signedAt,expiresAt};const canonical=[p.eventId,p.leaseId,p.status,p.documentHash,p.signedAt,p.expiresAt].join("\\n");pm.request.body.update(JSON.stringify(p));pm.request.headers.upsert({key:"X-PropertySphere-Esign-Signature",value:CryptoJS.HmacSHA256(canonical,e.get("esignSecret")).toString()});`]}},{listen:'test',script:{type:'text/javascript',exec:['pm.test("Signed e-sign callback accepted",()=>pm.response.to.have.status(200));pm.expect(pm.response.json().data.accepted).equal(true);']}}];
const examples={
 '/login':{email:'owner@propertysphere.test',password:'PropertySphereDemo1!'},
 '/interactions':{unitId:'{{unitId}}',kind:'INQUIRY',message:'Postman local test'},
 '/interactions/{id}/status':{status:'CONTACTED'},'/applications':{unitId:'{{unitId}}'},
 '/applications/{id}/approve':{start:'2027-03-01',end:'2027-04-01',deposit:25000},
 '/leases/{id}/renew':{start:'2027-04-01',end:'2027-05-01'},
 '/leases/{id}/simulate-signature':{},'/leases/{id}/deposit/settle':{amount:100,note:'Postman local test'},
 '/properties':{title:'Postman fixture',area:'Local',address:'Local test address',description:'Temporary local fixture',latitude:12.97,longitude:77.59,ownerId:'{{ownerId}}'},
 '/properties/{id}/units':{label:'Postman fixture unit',monthlyRent:25000,listed:true},
 '/invoices/{id}/simulate-pay':{},'/maintenance':{leaseId:'{{leaseId}}',title:'Postman test',description:'Local test ticket'},
 '/maintenance/{id}/transition':{status:'ASSIGNED',assigneeId:'{{facilityId}}'},
 '/webhooks/payment':{id:'{{$guid}}',invoiceId:'{{invoiceId}}',amount:25000,status:'PAID'},
 '/leases/{id}/documents':{name:'postman.txt',content:'Local fixture'},
 '/webhooks/esign-sandbox/callback':{},'/payments/reconcile':{}
};
for(const item of collection.item){
 if(item.item)continue;
 const path=String(item.request.url).replace('{{baseUrl}}','').replace(/\{\{id\}\}/g,'{id}');
 const template=Object.entries(examples).find(([key])=>path===key||path.startsWith(key.replace('{id}','')))?.[1];
 if(item.request.method==='POST'||item.request.method==='PATCH'){
  item.request.body={mode:'raw',raw:JSON.stringify(template||{}),options:{raw:{language:'json'}}};
  if(!item.request.header.some(h=>h.key.toLowerCase()==='content-type'))item.request.header.push({key:'Content-Type',value:'application/json'});
 }
 if(item.request.header.some(h=>h.key==='Authorization'))item.request.header.find(h=>h.key==='Authorization').value='Bearer {{token}}';
 if(path==='/login')item.event=[{listen:'test',script:{type:'text/javascript',exec:['pm.test("Login succeeds",()=>pm.response.to.have.status(200));pm.environment.set("token",pm.response.json().data.token);']}}];
 if(path==='/webhooks/payment')item.event=[{listen:'prerequest',script:{type:'text/javascript',exec:[`var CryptoJS=require('crypto-js');const p=JSON.parse(pm.request.body.raw);const canonical=[p.id,p.invoiceId,p.amount,p.status].join("\\n");const sig=CryptoJS.HmacSHA256(canonical,pm.environment.get("paymentSecret")).toString();pm.request.headers.upsert({key:"X-PropertySphere-Signature",value:sig});`] }},{listen:'test',script:{type:'text/javascript',exec:['pm.test("Signed payment callback accepted",()=>pm.response.to.have.status(200));']}}];
}
collection.variable=[...(collection.variable||[]),...['ownerToken','tenantToken','propertyId','unitId','applicationId','leaseId','invoiceId','runId'].map(key=>({key,value:''}))];
collection.item=collection.item.filter(item=>item.name!=='Authenticated local business workflow');
collection.item.push({name:'Authenticated local business workflow',item:workflow});
fs.writeFileSync(file,JSON.stringify(collection,null,2)+'\n');
