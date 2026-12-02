const fs=require('node:fs');
const newman=require('newman');
const values=Object.fromEntries(fs.readFileSync('.env','utf8').split(/\r?\n/).filter(x=>x&&x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const collection=JSON.parse(fs.readFileSync('docs/propertysphere.postman_collection.json','utf8'));
newman.run({collection,folder:'Authenticated local business workflow',reporters:'cli',envVar:[{key:'baseUrl',value:'http://localhost:3000/api/v1'},{key:'esignSecret',value:values.ESIGN_SIMULATION_SECRET},{key:'paymentSecret',value:values.PAYMENT_SIMULATION_SECRET}]},(error,result)=>{if(error){console.error(error.message);process.exitCode=1;return;}process.exitCode=result.run.failures.length?1:0;});
