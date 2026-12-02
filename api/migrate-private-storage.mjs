import {readdir,readFile,lstat,chmod,mkdir,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {PrismaClient} from '@prisma/client';
import {putPrivateObject,getPrivateObject} from './storage.mjs';

if(process.env.OBJECT_STORAGE_DRIVER!=='s3')process.exit(0);
const root=resolve(process.env.PRIVATE_STORAGE_DIR||'private-data'),db=new PrismaClient();
try{
 await mkdir(root,{recursive:true,mode:0o700});
 const before=await stat(root),uid=typeof process.getuid==='function'?process.getuid():null;
 const names=await readdir(root),objects=[];
 for(const name of names){
  if(!/^[0-9a-f-]{36}\.blob$/.test(name))continue;
  const path=join(root,name),info=await lstat(path);
  if(!info.isFile())throw new Error(`Legacy storage contains a non-regular object: ${name}`);
  const bytes=await readFile(path);await putPrivateObject(bytes,name);
  const copied=await getPrivateObject(name);
  if(!bytes.equals(copied))throw new Error(`Legacy object verification failed: ${name}`);
  objects.push({path,uid:info.uid});
 }
 // Keep legacy copies until remote verification has succeeded for every object.
 if(uid!==null&&before.uid===uid)await chmod(root,0o700);
 let tightened=0;
 for(const object of objects)if(uid===null||object.uid===uid){await chmod(object.path,0o600);tightened++;}
 const referenced=await db.document.count({where:{storageKey:{not:null}}});
 console.log(JSON.stringify({migration:'legacy-files-to-local-s3',verifiedObjects:objects.length,permissionsTightened:tightened,legacyCopiesRetained:true,documentsWithStorageKey:referenced,legacyDirectoryOwnedByProcess:uid===null||before.uid===uid}));
}finally{await db.$disconnect();}
