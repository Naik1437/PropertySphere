import {PrismaClient} from '@prisma/client';
import bcrypt from 'bcryptjs';
import {createHmac} from 'node:crypto';
const db=new PrismaClient();
if(process.env.ENABLE_SIMULATIONS!=='true')throw new Error('Demo seed requires ENABLE_SIMULATIONS=true');
const demoSecret=process.env.CLOUD_DEMO_SECRET;
if(process.env.VERCEL && (!demoSecret || demoSecret.length<32))throw new Error('Configure CLOUD_DEMO_SECRET');
try {
 const accounts={};
 for(const role of ['owner','broker','prospective','tenant','facility','administrator']){
  const email=role+'@propertysphere.test';
  const password=await bcrypt.hash(demoSecret?createHmac('sha256',demoSecret).update(role).digest('base64url'):'PropertySphereDemo1!',12);
  accounts[role]=await db.account.upsert({where:{email},update:demoSecret?{password}:{},create:{email,role,password}});
 }
 const properties=[
  ['Elm Court','Indiranagar','A light-filled apartment with a balcony and a dedicated work nook.',12.9784,77.6408,38000],
  ['The Canopy','Whitefield','A quiet garden-facing home near neighbourhood shops.',12.9698,77.7500,29000],
  ['Parkline Residences','Koramangala','A furnished home near local cafes and bus connections.',12.9352,77.6245,44000],
 ];
 for(const [index,[title,area,description,latitude,longitude,monthlyRent]] of properties.entries()){
  const id='00000000-0000-4000-8000-'+String(index+1).padStart(12,'0');
  await db.property.upsert({where:{id},update:{},create:{id,title,area,address:area+', Bengaluru',description,latitude,longitude,ownerId:accounts.owner.id,brokerId:accounts.broker.id,units:{create:{label:'2 BHK',monthlyRent,listed:true}}}});
 }
} finally {await db.$disconnect();}
