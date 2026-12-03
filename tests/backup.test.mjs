import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {backup} from '../hosting/dbbackup_service/backup.mjs';

for (const failure of [null,'pg_dump','pg_restore']) {
  test(`backup ${failure ? failure+' failure preserves previous files' : 'retains five successful archives'}`,async()=>{
    const directory=await mkdtemp(join(tmpdir(),'infocus-backup-test-'));
    try {
      for(let day=1;day<=5;day++)await writeFile(join(directory,`infocus-2020-01-0${day}T00-00-00-000Z-1.dump`),'old');
      await writeFile(join(directory,'unrelated.dump'),'preserve');
      const environment={DATABASE_URL:'postgresql://example:secret%40value@localhost:5432/example'};
      const run=async(command,args,env)=>{
        assert.equal(env.PGPASSWORD,'secret@value');
        assert.equal(env.DATABASE_URL,undefined);
        if(command==='pg_dump')await writeFile(args.at(-1),'archive');
        if(command===failure)throw Error('sensitive error secret@value');
      };
      if(failure)await assert.rejects(backup({directory,environment,run}));
      else await backup({directory,environment,run});
      const files=await readdir(directory);
      assert.equal(files.filter(f=>f.startsWith('infocus-')&&f.endsWith('.dump')).length,5);
      assert.ok(files.includes('unrelated.dump'));
      assert.equal(files.some(f=>f.endsWith('.partial')),false);
      assert.equal(files.includes('infocus-2020-01-01T00-00-00-000Z-1.dump'),!!failure);
      const log=await readFile(join(directory,'backup.log'),'utf8');
      assert.equal(log.includes('secret'),false);
      assert.ok(log.includes(failure?'FAILED':'COMPLETE'));
    } finally {await rm(directory,{recursive:true,force:true});}
  });
}
