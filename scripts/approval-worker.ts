import {runMailbox} from '../src/server/mailbox.ts';
import {runAutoApprovals} from '../src/server/automation.ts';
import {pool} from '../src/server/db.ts';
let running=false;
async function tick(){if(running)return;running=true;try{const result=await runAutoApprovals();if(result.processed||result.failed)console.log(new Date().toISOString(),JSON.stringify(result));}catch(e){console.error('Auto approval worker:',e instanceof Error?e.message:'Failed')}finally{try{await runMailbox()}catch(e){console.error('Mailbox worker:',e instanceof Error?e.message:'Failed')}running=false}}
await tick();const timer=setInterval(()=>void tick(),60000);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearInterval(timer);void pool.end().then(()=>process.exit(0))});
