import {app} from './app.mjs';
const server=app.listen(Number(process.env.PORT||4000),'0.0.0.0');
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>server.close(()=>process.exit(0)));
