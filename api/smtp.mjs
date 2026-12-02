import net from 'node:net';

export async function sendLocalMail({to,subject,text}){
 const host=process.env.SMTP_HOST;if(!host)return {delivery:'local-simulator'};
 const port=Number(process.env.SMTP_PORT||1025),from=process.env.SMTP_FROM||'notifications@property-sphere.test';
 const socket=net.createConnection({host,port});socket.setTimeout(7000);
 let buffered='';
 const response=()=>new Promise((resolve,reject)=>{const onData=chunk=>{buffered+=chunk.toString('utf8');const lines=buffered.split('\r\n'),last=lines.at(-2);if(last&&/^\d{3} /.test(last)){socket.off('data',onData);const value=buffered;buffered='';resolve(value);}};socket.on('data',onData);socket.once('error',reject);socket.once('timeout',()=>reject(new Error('SMTP timeout')));});
 const expect=async(code,command)=>{if(command)socket.write(command+'\r\n');const value=await response();if(!value.includes(code))throw new Error(`SMTP rejected command (${code})`);};
 try{
  await response();await expect('250','EHLO propertysphere.local');await expect('250',`MAIL FROM:<${from}>`);await expect('250',`RCPT TO:<${to}>`);await expect('354','DATA');
  const encoded=Buffer.from(text,'utf8').toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
  socket.write(`From: PropertySphere <${from}>\r\nTo: <${to}>\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${encoded}\r\n.\r\n`);await expect('250');await expect('221','QUIT');return {delivery:'local-smtp'};
 }finally{socket.destroy();}
}
