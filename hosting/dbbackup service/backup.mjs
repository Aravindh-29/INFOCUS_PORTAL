import {mkdir, readdir, stat, rename, unlink, appendFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';

function execute(command, args, env) {
  return new Promise((resolve, reject) => {
    // Do not print command output: database errors may contain connection details.
    const child = spawn(command, args, {env, stdio: 'ignore'});
    child.on('error', () => reject(new Error(`${command} could not start`)));
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${command} failed (exit ${code})`)));
  });
}

export async function backup({directory='/var/backups/infocus', environment=process.env, run=execute}={}) {
  process.umask(0o077);
  await mkdir(directory, {recursive:true, mode:0o700});
  const log = async message => {
    const line = `${new Date().toISOString()} ${message}\n`;
    console.log(line.trim());
    await appendFile(join(directory, 'backup.log'), line, {mode:0o600});
  };
  const name = `infocus-${new Date().toISOString().replace(/[:.]/g,'-')}-${process.pid}.dump`;
  const target=join(directory,name), temporary=target+'.partial';
  try {
    await log('START database backup');
    const url=new URL(environment.DATABASE_URL);
    if (!['postgres:','postgresql:'].includes(url.protocol)) throw Error('Invalid database URL protocol');
    if ([...url.searchParams.keys()].some(key => key !== 'sslmode')) throw Error('Unsupported database URL options; configure the backup explicitly');
    const env={...environment, PGHOST:url.hostname, PGPORT:url.port||'5432',
      PGUSER:decodeURIComponent(url.username), PGPASSWORD:decodeURIComponent(url.password),
      PGDATABASE:decodeURIComponent(url.pathname.slice(1)), PGCONNECT_TIMEOUT:'15',
      PGSSLMODE:environment.DATABASE_SSL_CA_FILE?'verify-full':(url.searchParams.get('sslmode')||'prefer')};
    if (!env.PGDATABASE || !env.PGUSER) throw Error('Database name and user are required');
    if (environment.DATABASE_SSL_CA_FILE) env.PGSSLROOTCERT=environment.DATABASE_SSL_CA_FILE;
    delete env.DATABASE_URL;
    await run('pg_dump',['--format=custom','--no-password','--file',temporary],env);
    if ((await stat(temporary)).size===0) throw Error('Empty backup file');
    await run('pg_restore',['--list',temporary],env);
    await rename(temporary,target);
    await log(`SUCCESS ${name} archive directory validated`);
    // Prune only our completed archives, and only after a successful new backup.
    const files=(await readdir(directory)).filter(f=>/^infocus-\d{4}-\d{2}-\d{2}T[\d-]+Z-\d+\.dump$/.test(f)).sort().reverse();
    for (const file of files.slice(5)) {await unlink(join(directory,file));await log(`REMOVED old backup ${file}`);}
    await log('COMPLETE retention: five newest successful backups');
  } catch(error) {
    await unlink(temporary).catch(()=>{});
    // Keep credentials and raw database errors out of both log destinations.
    await log('FAILED backup or retention; existing completed backups preserved unless already pruned after success');
    throw new Error('Database backup failed. Check disk space, database access, and PostgreSQL client installation.');
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  backup().catch(error=>{console.error(error.message);process.exitCode=1;});
}
