import {expect,test} from '@playwright/test';

test('public search renders live seeded listings on desktop and mobile',async({page})=>{
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:850});
  await page.goto('http://localhost:3000');
  await page.getByLabel('Neighbourhood or property').fill('Indiranagar');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Elm Court'})).toBeVisible();
  await page.getByRole('button',{name:'View home'}).click();
  await expect(page.getByRole('link',{name:'View on OpenStreetMap'})).toBeVisible();
  await page.screenshot({path:'test-results/listings-'+width+'.png',fullPage:true});
 }
});
