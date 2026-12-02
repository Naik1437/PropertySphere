import {PrismaClient} from '@prisma/client';
import bcrypt from 'bcryptjs';
const db=new PrismaClient();
if(process.env.ENABLE_SIMULATIONS!=='true')throw new Error('Demo seed requires ENABLE_SIMULATIONS=true');
try {
 const accounts={};
 for(const role of ['owner','broker','prospective','tenant','facility','administrator']){
  const email=role+'@propertysphere.test';
  accounts[role]=await db.account.upsert({where:{email},update:{},create:{email,role,password:await bcrypt.hash('PropertySphereDemo1!',12)}});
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
