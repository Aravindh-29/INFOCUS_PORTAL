import {z} from 'zod';
import {randomUUID,randomBytes} from 'node:crypto';
import {transaction,audit,pool} from './db.ts';
import {applicationRoles,AppError,requireAdmin,validDate,type Actor} from '../domain/rules.ts';
import {hashPassword} from './password.ts';
import {connection} from './entra-settings.ts';
import {setupAdminEmail} from './login-policy.ts';
const uuid=z.uuid();
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const singleRole=z.array(z.enum(applicationRoles)).length(1,'Select exactly one application role.');
export async function configuration(actor:Actor,input:unknown){requireAdmin(actor);const {action}=z.object({action:z.string()}).parse(input);
 return transaction(async c=>{
 if(action==='policy'){
  const b=z.object({version:z.number().int(),dailyMinutes:z.number().int().min(60).max(1440),timezone:z.string().max(80),workStart:time,workEnd:time,workingDays:z.array(z.number().int().min(0).max(6)).min(1).max(7),weekendEntryEnabled:z.boolean(),defaultLocation:z.enum(['Office','Home','Client office']),defaultLandingPage:z.enum(['Dashboard','Personal Staffing Page','Fill timesheet'])}).parse(input);
  try{new Intl.DateTimeFormat('en-GB',{timeZone:b.timezone}).format()}catch{throw new AppError('Choose a valid IANA time zone.')}
  if(b.workEnd<=b.workStart)throw new AppError('Work end must be after work start.');
  if(b.dailyMinutes%15)throw new AppError('Use 15-minute increments.');
  const before=(await c.query('SELECT * FROM work_policies WHERE id=1 FOR UPDATE')).rows[0];if(before.version!==b.version)throw new AppError('Configuration changed. Refresh before saving.',409);
  await c.query(`UPDATE work_policies SET daily_minutes=$1,max_daily_minutes=1440,max_weekly_minutes=10080,timezone=$2,work_start=$3,work_end=$4,working_days=$5,weekend_entry_enabled=$6,enforce_max_hours=false,default_location=$7,default_landing_page=$8,version=version+1,updated_at=now() WHERE id=1`,[b.dailyMinutes,b.timezone,b.workStart,b.workEnd,[...new Set(b.workingDays)].sort(),b.weekendEntryEnabled,b.defaultLocation,b.defaultLandingPage]);
  await audit(c,actor.id,'PolicyUpdated','configuration','1',{before,after:b});return {ok:true};
 }
 if(action==='leaveType'){
  const days=z.number().min(0).max(366).refine(n=>n*2===Math.round(n*2),'Use half-day increments.');
  const b=z.object({id:uuid.optional(),name:z.string().trim().min(2).max(100),active:z.boolean(),defaultDays:days.nullable()}).parse(input);
  const capped=b.defaultDays!==null,allowance=b.defaultDays??0;
  const row=b.id?(await c.query(
   'UPDATE leave_types SET name=$2,active=$3,requires_balance=$4,default_days=$5 WHERE id=$1 AND removed_at IS NULL RETURNING id',
   [b.id,b.name,b.active,capped,allowance]
  )).rows[0]:(await c.query(
   'INSERT INTO leave_types(code,name,active,requires_balance,default_days) VALUES($1,$2,$3,$4,$5) RETURNING id',
   ['LEAVE_'+randomUUID().replaceAll('-','').slice(0,20).toUpperCase(),b.name,b.active,capped,allowance]
  )).rows[0];
  if(!row)throw new AppError('Leave type not found.',404);
  await audit(c,actor.id,'LeaveTypeConfigured','leave_type',row.id,b);
  return row;
 }
 if(action==='holiday'){
  const b=z.object({day:z.string(),name:z.string().trim().min(2).max(100)}).parse(input);
  validDate(b.day);
  await c.query('INSERT INTO holidays(day,name) VALUES($1,$2) ON CONFLICT(day) DO UPDATE SET name=$2',[b.day,b.name]);
  await audit(c,actor.id,'HolidayUpdated','holiday',b.day,b);
  return {ok:true};
 }
 if(action==='leaveApprovalRule'){
  const rule=z.object({id:uuid,enabled:z.boolean(),waitHours:z.number().int().min(0).max(8760)}).parse(input);
  const updated=await c.query('UPDATE leave_types SET auto_approve=$2,approval_wait_hours=$3 WHERE id=$1 AND removed_at IS NULL',[rule.id,rule.enabled,rule.waitHours]);
  if(!updated.rowCount)throw new AppError('Leave type not found.',404);
  await audit(c,actor.id,'LeaveApprovalRuleConfigured','leave_type',rule.id,rule);
  return {ok:true};
 }
 if(action==='removeLeaveType'){
  const {id}=z.object({id:uuid}).parse(input);
  const result=await c.query('UPDATE leave_types SET active=false,removed_at=now() WHERE id=$1 AND removed_at IS NULL RETURNING code,name',[id]);
  if(!result.rowCount)throw new AppError('Leave type not found.',404);
  await audit(c,actor.id,'LeaveTypeRemoved','leave_type',id,result.rows[0]);
  return {ok:true};
 }
 if(action==='user'){
  const b=z.object({id:uuid,displayName:z.string().trim().min(2).max(150),employeeNumber:z.string().trim().max(40),department:z.string().trim().max(100),jobTitle:z.string().trim().max(100),location:z.string().trim().max(100),employmentStatus:z.enum(['Active','Inactive']),roles:singleRole,joinedOn:z.string().nullable(),employmentType:z.string().max(60),workArrangement:z.string().max(60)}).parse(input);
  await c.query("SELECT pg_advisory_xact_lock(hashtext('infocus-access-management'))");
  const user=(await c.query('SELECT * FROM employees WHERE id=$1 FOR UPDATE',[b.id])).rows[0];if(!user)throw new AppError('Employee not found.',404);
  const roles=[...new Set(b.roles)];
  if(user.roles.includes('Admin')&&(!roles.includes('Admin')||b.employmentStatus!=='Active')){
   const settings=connection(),microsoftOnly=!!settings?.ssoEnabled||process.env.AUTH_MODE==='entra';
   const count=(await c.query(`SELECT count(*)::int AS n FROM employees WHERE id<>$1
    AND roles @> ARRAY['Admin']::text[] AND employment_status='Active'
    AND ((auth_source='entra' AND tenant_id=$2::uuid)
      OR (NOT $3::boolean AND auth_source='local' AND ($4::text='local' OR ($4='bootstrap' AND email=$5))))`,
    [b.id,settings?.tenant??null,microsoftOnly,process.env.AUTH_MODE??'',setupAdminEmail])).rows[0].n;
   if(count<1)throw new AppError('Keep at least one active administrator who can sign in with the current login settings.');
  }
  if(b.joinedOn)validDate(b.joinedOn);
  await c.query('UPDATE employees SET display_name=$2,employee_number=$3,department=$4,job_title=$5,location=$6,employment_status=$7,roles=$8,joined_on=$9,employment_type=$10,work_arrangement=$11,updated_at=now() WHERE id=$1',[b.id,b.displayName,b.employeeNumber,b.department,b.jobTitle,b.location,b.employmentStatus,roles,b.joinedOn,b.employmentType,b.workArrangement]);
  if(b.employmentStatus!=='Active'||roles.sort().join()!==[...user.roles].sort().join())await c.query('DELETE FROM sessions WHERE employee_id=$1',[b.id]);
  await audit(c,actor.id,'EmployeeUpdated','employee',b.id,{...b,previousRoles:user.roles});return {ok:true};
 }
 if(action==='createLocalUser'){
  if(process.env.AUTH_MODE!=='local')throw new AppError('Create Entra users in Microsoft Entra ID.',403);
  const b=z.object({displayName:z.string().trim().min(2).max(150),email:z.email(),roles:singleRole}).parse(input);
  const password=randomBytes(18).toString('base64url')+'!7aA',id=randomUUID();
  await c.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)",[id,'00000000-0000-4000-8000-000000000001',randomUUID(),b.displayName,b.email.toLowerCase(),[...new Set(b.roles)]]);
  await c.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[id,b.email.toLowerCase(),await hashPassword(password)]);await audit(c,actor.id,'LocalUserCreated','employee',id,{email:b.email,roles:b.roles});return {id,password};
 }
 throw new AppError('Unknown configuration action.');
 });
}
export async function auditLog(actor:Actor){requireAdmin(actor);return (await pool.query('SELECT a.id,a.action,a.entity_type,a.entity_id,a.created_at,e.display_name AS actor_name FROM audit_events a LEFT JOIN employees e ON e.id=a.actor_id ORDER BY a.id DESC LIMIT 500')).rows}
