import {runMailbox} from '../src/server/mailbox.ts';
import {runAutoApprovals} from '../src/server/automation.ts';
import {runAuditRetention} from '../src/server/audit-retention.ts';
import {pool} from '../src/server/db.ts';
let running=false;
async function tick(){
 if(running)return;
 running=true;
 try {
  try {
   const result=await runAutoApprovals();
   if(result.processed||result.failed)console.log(new Date().toISOString(),JSON.stringify(result));
  } catch(e) {console.error('Auto approval worker:',e instanceof Error?e.message:'Failed')}
  try {await runMailbox()} catch(e) {console.error('Mailbox worker:',e instanceof Error?e.message:'Failed')}
  try {
   const deleted=await runAuditRetention();
   if(deleted)console.log(new Date().toISOString(), 'Expired audit events removed:', deleted);
  } catch(e) {console.error('Audit retention worker:',e instanceof Error?e.message:'Failed')}
 } finally {running=false}
}
await tick();const timer=setInterval(()=>void tick(),60000);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearInterval(timer);void pool.end().then(()=>process.exit(0))});
