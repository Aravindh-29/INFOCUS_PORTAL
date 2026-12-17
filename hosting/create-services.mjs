import {readFileSync,writeFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
const env=parseEnv(readFileSync('.env.local','utf8'));
const [mode,user]=process.argv.slice(2), port=Number(env.PORT||3200), host=env.HOST||'127.0.0.1';
if(!/^[a-z_][a-z0-9_-]*[$]?$/.test(user||'')||user==='root')throw Error('A non-root Linux service user is required.');
if(!Number.isInteger(port)||port<1024||port>65535||!['0.0.0.0','127.0.0.1'].includes(host))throw Error('Set PORT (1024–65535) and HOST (0.0.0.0 or 127.0.0.1).');
const url=new URL(env.APP_URL);
if(!['http:','https:'].includes(url.protocol)||['your_public_ip','portal.example.com'].includes(url.hostname.toLowerCase()))throw Error('Fill APP_URL with your actual IP or domain.');
if(mode==='validate'){
 const listening=spawnSync('ss',['-H','-ltn',`sport = :${port}`],{encoding:'utf8'});
 const active=spawnSync('systemctl',['is-active','--quiet','infocus-portal']);
 if(listening.stdout?.trim()&&active.status!==0)throw Error(`Port ${port} is occupied. Stop the other process or choose a different PORT and APP_URL.`);
 if(url.protocol==='http:'&&!['localhost','127.0.0.1'].includes(url.hostname)&&env.ALLOW_INSECURE_HTTP_LOGIN!=='true')throw Error('For IP testing set ALLOW_INSECURE_HTTP_LOGIN=true explicitly, or configure HTTPS.');
}else if(mode==='write'){
 const quote=s=>'"'+s.replaceAll('%','%%').replaceAll('\\','\\\\').replaceAll('"','\\"')+'"';
 const cwd=process.cwd();
 for(const [name,command] of [
 ['infocus-portal',`${quote(process.execPath)} ${quote(cwd+'/node_modules/next/dist/bin/next')} start --hostname ${host} --port ${port}`],
 ['infocus-worker',`${quote(process.execPath)} --env-file=.env.local --experimental-strip-types ${quote(cwd+'/scripts/approval-worker.ts')}`]
 ])writeFileSync('/etc/systemd/system/'+name+'.service',`[Unit]
Description=INFOCUS ${name}
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=${user}
WorkingDirectory=${quote(cwd)}
Environment=NODE_ENV=production
ExecStart=${command}
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
`);
}else if(mode==='check'){
 let ok=false;
 for(let n=0;n<30;n++){
  try{const r=await fetch(`http://127.0.0.1:${port}/login`,{redirect:'manual',signal:AbortSignal.timeout(3000)});if(r.status===200||r.status===307){ok=true;break;}}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 if(!ok)throw Error('Application did not become ready. Check journalctl -u infocus-portal.');
 console.log('Application is responding. Open '+env.APP_URL+' in your browser.');
 console.log('Allow inbound TCP '+port+' from YOUR IP in the VM security group/firewall. Keep PostgreSQL private.');
}else throw Error('Unknown operation');
