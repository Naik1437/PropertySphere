import {mkdir,readFile,writeFile,unlink,stat,chmod} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

const root=resolve(process.env.PRIVATE_STORAGE_DIR||'private-data');
export async function putPrivateObject(bytes){await mkdir(root,{recursive:true,mode:0o700});const info=await stat(root);if(typeof process.getuid==='function'&&info.uid===process.getuid())await chmod(root,0o700);const key=randomUUID()+'.blob';await writeFile(join(root,key),bytes,{flag:'wx',mode:0o600});return key;}
export async function getPrivateObject(key){if(!/^[0-9a-f-]{36}\.blob$/.test(key))throw new Error('Invalid private object key');return readFile(join(root,key));}
export async function removePrivateObject(key){if(!/^[0-9a-f-]{36}\.blob$/.test(key))throw new Error('Invalid private object key');await unlink(join(root,key));}
