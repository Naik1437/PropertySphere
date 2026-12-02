import {expect,test} from '@playwright/test';
const appUrl=process.env.PS_BASE_URL||'http://localhost:3000';

test('public search renders live seeded listings on desktop and mobile',async({page})=>{
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:850});
  await page.goto(appUrl);
  await page.getByLabel('Neighbourhood or property').fill('The Canopy');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await expect(page.getByRole('heading',{name:'The Canopy'})).toBeVisible();
  await page.getByRole('button',{name:'View home'}).click();
  await expect(page.getByRole('link',{name:'View on OpenStreetMap'})).toBeVisible();
  await page.screenshot({path:'test-results/listings-'+width+'.png',fullPage:true});
 }
});

test('all six role portals show their role-specific screens',async({page})=>{
 const roles:[string,string,string[]][]=[
  ['owner','Owner portfolio',['properties','interactions','applications','leases','analytics']],
  ['broker','Broker workspace',['properties','interactions','applications','leases']],
  ['prospective','Find your next home',['listings','applications','leases']],
  ['tenant','Tenant workspace',['leases','maintenance','invoices','listings']],
  ['facility','Facilities desk',['maintenance']],
  ['administrator','Operations console',['properties','interactions','applications','leases','maintenance','analytics']],
 ];
 for(const [role,title,tabs] of roles){
  await page.goto(appUrl);
  await page.getByLabel('Email').fill(`${role}@propertysphere.test`);
  await page.getByLabel('Password').fill('PropertySphereDemo1!');
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByRole('heading',{name:title})).toBeVisible();
  for(const tab of tabs){
   const control=page.getByRole('navigation').getByRole('button',{name:tab,exact:true});
   await expect(control).toBeVisible();
   await control.click();
   await expect(page.getByRole('heading',{name:tab==='listings'?'Available homes':tab,exact:true})).toBeVisible();
   if(tab==='properties') await expect(page.getByRole('button',{name:'Create property'})).toBeVisible();
   if(tab==='applications') await expect(page.getByRole('heading',{name:'applications',exact:true})).toBeVisible();
   if(tab==='leases') await expect(page.getByRole('heading',{name:'leases',exact:true})).toBeVisible();
   if(tab==='maintenance') await expect(page.getByRole('heading',{name:'maintenance',exact:true})).toBeVisible();
   if(tab==='invoices') await expect(page.getByRole('heading',{name:'invoices',exact:true})).toBeVisible();
  }
 }
});

test('public listing radius filter returns nearby inventory',async({page})=>{
 await page.goto(appUrl);
 await page.getByLabel('Neighbourhood or property').fill('');
 await page.getByText('Filter by distance').click();
 await page.getByLabel('Latitude').fill('12.9698');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await expect(page.getByText('Provide latitude, longitude and radius together.',{exact:true})).toBeVisible();
 await page.getByLabel('Longitude').fill('77.7500');
 await page.getByLabel('Radius, km').fill('5');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await expect(page.getByRole('heading',{name:'The Canopy'})).toBeVisible();
});

test('tenant uploads and downloads a private lease document',async({page})=>{
 const filename='browser-e2e-'+Date.now()+'.txt';
 await page.goto(appUrl);
 await page.getByLabel('Email').fill('administrator@propertysphere.test');
 await page.getByLabel('Password').fill('PropertySphereDemo1!');
 const loginResponse=page.waitForResponse(response=>response.url().includes('/api/v1/login'));
 await page.getByRole('button',{name:'Sign in'}).click();
 expect((await loginResponse).status()).toBe(200);
 await expect(page.getByRole('heading',{name:'Operations console'})).toBeVisible({timeout:15000});
 await page.getByRole('navigation').getByRole('button',{name:'leases',exact:true}).click();
 const lease=page.locator('article').filter({hasText:'ACTIVE'}).first();
 await lease.getByLabel('Upload a private text document').setInputFiles({name:filename,mimeType:'text/plain',buffer:Buffer.from('Synthetic browser upload')});
 await lease.getByRole('button',{name:'Upload document'}).click();
 await expect(page.getByRole('status').filter({hasText:'Saved successfully'})).toBeVisible();
 const download=lease.getByRole('button',{name:'Download '+filename});
 await expect(download).toBeVisible();
 const [file]=await Promise.all([page.waitForEvent('download'),download.click()]);
 expect(file.suggestedFilename()).toBe(filename);const stream=await file.createReadStream();let content='';for await(const chunk of stream)content+=chunk.toString();expect(content).toBe('Synthetic browser upload');
});

test('partial radius input is rejected before a new inventory request',async({page})=>{
 let requests=0;page.on('request',request=>{if(request.url().includes('/api/v1/listings'))requests++;});
 await page.goto(appUrl);await page.waitForTimeout(300);const before=requests;
 await page.getByText('Filter by distance').click();await page.getByLabel('Latitude').fill('12.97');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await expect(page.getByText('Provide latitude, longitude and radius together.')).toBeVisible();
 expect(requests).toBe(before);
});

test('owner inquiry status button sends PATCH and refreshes the record',async({page})=>{
 let status='OPEN';
 await page.route('**/api/v1/login',route=>route.fulfill({json:{data:{role:'owner',token:'browser-test-token'}}}));
 await page.route('**/api/v1/properties',route=>route.fulfill({json:{data:[]}}));
 await page.route('**/api/v1/interactions',route=>route.fulfill({json:{data:[{id:'workflow-fixture',status,title:'Visit request'}]}}));
 await page.route('**/api/v1/interactions/workflow-fixture/status',async route=>{expect(route.request().method()).toBe('PATCH');status=route.request().postDataJSON().status;await route.fulfill({json:{data:{id:'workflow-fixture',status}}});});
 await page.goto(appUrl);await page.getByLabel('Email').fill('owner@propertysphere.test');await page.getByLabel('Password').fill('demo');await page.getByRole('button',{name:'Sign in'}).click();
 await page.getByRole('navigation').getByRole('button',{name:'interactions',exact:true}).click();await page.getByRole('button',{name:'contacted'}).click();
 await expect(page.locator('p.eyebrow').filter({hasText:'CONTACTED'}).first()).toBeVisible();await expect(page.getByRole('status').filter({hasText:'Saved successfully'})).toBeVisible();
});
