import {z} from 'zod';
import {createHash,randomUUID} from 'node:crypto';
import {pool,transaction,audit} from './db.ts';
import {AppError,requireAdmin,hr,validDate,type Actor} from '../domain/rules.ts';
import {configuration} from './configuration.ts';
import {verifyPassword} from './password.ts';
import {resetSetupAdminPassword} from './password-change.ts';
import {setWfhApprovers} from './wfh.ts';
import {clientEmailsSchema} from '../domain/client-contacts.ts';
const uuid=z.uuid();
type Client=Parameters<Parameters<typeof transaction>[0]>[0];
const projectDeletion=z.object({id:uuid,confirmationName:z.string().trim().min(1).max(150),password:z.string().min(1).max(200)});
const policyToday="(now() AT TIME ZONE (SELECT timezone FROM work_policies WHERE id=1))::date";

async function confirmAdminPassword(actor:Actor,password:string){
 const credential=(await pool.query(`SELECT c.password_hash FROM local_credentials c
 JOIN employees e ON e.id=c.employee_id WHERE e.id=$1 AND e.auth_source='local' AND e.employment_status='Active' AND 'Admin'=ANY(e.roles)`,[actor.id])).rows[0];
 if(!credential)throw new AppError('This account does not have a local Admin password for project deletion.',403);
 const identifier=createHash('sha256').update('project-delete:'+actor.id).digest('hex');
 const attempt=(await pool.query(`INSERT INTO login_attempts(identifier,attempts) VALUES($1,1)
 ON CONFLICT(identifier) DO UPDATE SET
 attempts=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
 window_started_at=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_started_at END
 RETURNING attempts`,[identifier])).rows[0];
 if(attempt.attempts>8)throw new AppError('Too many password attempts. Try again in 15 minutes.',429);
 if(!await verifyPassword(password,credential.password_hash))throw new AppError('The Admin password is incorrect.',403);
 await pool.query('DELETE FROM login_attempts WHERE identifier=$1',[identifier]);
}

async function approver(client:Client,id:string,...employeeIds:string[]){
 if(employeeIds.includes(id))throw new AppError('An employee cannot approve their own requests.');
 const e=(await client.query("SELECT roles FROM employees WHERE id=$1 AND employment_status='Active'",[id])).rows[0];
 if(!e||!e.roles.some((r:string)=>['Approver','HR','Admin'].includes(r)))throw new AppError('Choose an active employee with approval permission.');
}
export async function administration(actor:Actor,input:unknown){const base=z.object({action:z.string()}).parse(input);
 if(base.action==='resetSetupAdminPassword')return resetSetupAdminPassword(actor,input);
 if(['policy','leaveType','holiday','user','createLocalUser'].includes(base.action))return configuration(actor,input);if(!hr(actor))throw new AppError('HR or Administrator access is required.',403);
 if(['project','updateProject','deleteProject','projectHierarchy','assignment','updateAssignment','removeAssignment','hierarchy'].includes(base.action))requireAdmin(actor);
 const deletion=base.action==='deleteProject'?projectDeletion.parse(input):null;
 if(deletion)await confirmAdminPassword(actor,deletion.password);
 return transaction(async client=>{
 if(deletion){
  const project=(await client.query('SELECT name FROM projects WHERE id=$1 AND deleted_on IS NULL FOR UPDATE',[deletion.id])).rows[0];
  if(!project)throw new AppError('Project not found.',404);
  if(deletion.confirmationName!==project.name)throw new AppError('Enter the exact project name to confirm deletion.');
  await client.query(`UPDATE projects SET deleted_on=${policyToday} WHERE id=$1`,[deletion.id]);
  await audit(client,actor.id,'ProjectDeleted','project',deletion.id,{name:project.name});
  return {ok:true};
 }
 if(base.action==='removeAssignment'){
  const b=z.object({id:uuid,projectId:uuid}).parse(input);
  const assignment=(await client.query('SELECT employee_id FROM project_assignments WHERE id=$1 AND project_id=$2',[b.id,b.projectId])).rows[0];
  if(!assignment)throw new AppError('Assignment not found.',404);
  await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[assignment.employee_id]);
  if(!(await client.query('SELECT id FROM projects WHERE id=$1 AND deleted_on IS NULL FOR SHARE',[b.projectId])).rowCount)throw new AppError('Project not found.',404);
  const removed=await client.query(`UPDATE project_assignments SET removed_on=${policyToday}
   WHERE id=$1 AND removed_on IS NULL AND (ends_on IS NULL OR ends_on>=${policyToday}) RETURNING id`,[b.id]);
  if(!removed.rowCount)throw new AppError('This assignment has already ended.',409);
  await audit(client,actor.id,'ProjectAssignmentRemoved','assignment',b.id,{projectId:b.projectId,employeeId:assignment.employee_id});
  return {ok:true};
 }
 if(base.action==='updateCompany'){
  const b=z.object({id:uuid,name:z.string().trim().min(2).max(150),registrationNumber:z.string().max(80),active:z.boolean()}).parse(input);
  if(!(await client.query('UPDATE companies SET name=$2,registration_number=$3,active=$4 WHERE id=$1 RETURNING id',[b.id,b.name,b.registrationNumber,b.active])).rowCount)throw new AppError('Company not found.',404);await audit(client,actor.id,'CompanyUpdated','company',b.id,b);return {ok:true};
 }
 if(base.action==='updateProject'){
  const b=z.object({id:uuid,name:z.string().trim().min(2).max(150),description:z.string().max(1000),active:z.boolean(),location:z.string().trim().max(150).optional()}).parse(input);
  if(!(await client.query('UPDATE projects SET name=$2,description=$3,active=$4,location=COALESCE($5,location) WHERE id=$1 AND deleted_on IS NULL RETURNING id',[b.id,b.name,b.description,b.active,b.location??null])).rowCount)throw new AppError('Project not found.',404);await audit(client,actor.id,'ProjectUpdated','project',b.id,b);return {ok:true};
 }
 if(base.action==='updateAssignment'){
  const b=z.object({id:uuid,startsOn:z.string(),endsOn:z.string().nullable()}).parse(input);validDate(b.startsOn);if(b.endsOn){validDate(b.endsOn);if(b.endsOn<b.startsOn)throw new AppError('End must follow start.');}
  const owner=(await client.query('SELECT employee_id,project_id FROM project_assignments WHERE id=$1',[b.id])).rows[0];
  if(!owner)throw new AppError('Assignment not found.',404);
  await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[owner.employee_id]);
  const project=(await client.query('SELECT id FROM projects WHERE id=$1 AND deleted_on IS NULL FOR SHARE',[owner.project_id])).rows[0];
  if(!project)throw new AppError('Project not found.',404);
  const assignment=(await client.query('SELECT employee_id,project_id FROM project_assignments WHERE id=$1 AND removed_on IS NULL FOR UPDATE',[b.id])).rows[0];
  if(!assignment)throw new AppError('Assignment not found.',404);
  const outside=(await client.query('SELECT 1 FROM time_entries WHERE assignment_id=$1 AND (work_date<$2 OR ($3::date IS NOT NULL AND work_date>$3))',[b.id,b.startsOn,b.endsOn])).rowCount;if(outside)throw new AppError('Assignment dates must retain already-recorded hours.');
  if((await client.query("SELECT 1 FROM project_assignments WHERE id<>$1 AND employee_id=$2 AND project_id=$3 AND starts_on<=LEAST(COALESCE($5::date,'infinity'::date),COALESCE(removed_on-1,'infinity'::date)) AND LEAST(COALESCE(ends_on,'infinity'::date),COALESCE(removed_on-1,'infinity'::date))>=GREATEST($4::date,starts_on)",[b.id,assignment.employee_id,assignment.project_id,b.startsOn,b.endsOn])).rowCount)throw new AppError('This assignment overlaps another assignment.',409);
  await client.query('UPDATE project_assignments SET starts_on=$2,ends_on=$3 WHERE id=$1',[b.id,b.startsOn,b.endsOn]);
  await audit(client,actor.id,'AssignmentUpdated','assignment',b.id,b);
  return {ok:true};
 }
 if(base.action==='company'){
  const b=z.object({name:z.string().trim().min(2).max(150),registrationNumber:z.string().trim().max(80).default('')}).parse(input);
  const row=(await client.query('INSERT INTO companies(name,registration_number) VALUES($1,$2) RETURNING id',[b.name,b.registrationNumber])).rows[0];await audit(client,actor.id,'CompanyCreated','company',row.id);return row;
 }
 if(base.action==='project'){
  const b=z.object({
   companyId:uuid.optional(),companyName:z.string().trim().max(150).default(''),
   code:z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_-]+$/).optional(),
   name:z.string().trim().min(2).max(150),location:z.string().trim().min(1).max(150).optional(),
   description:z.string().trim().max(1000).default(''),
  }).parse(input);
  let companyId=b.companyId??null;
  if(!b.location&&!b.code)throw new AppError('Enter the project location.');
  if(companyId&&b.companyName)throw new AppError('Choose one company for the project.');
  if(companyId&&!(await client.query('SELECT id FROM companies WHERE id=$1 AND active FOR SHARE',[companyId])).rowCount)throw new AppError('Choose an active company.');
  if(b.companyName){
   await client.query('SELECT pg_advisory_xact_lock(hashtext(lower($1)))',['infocus-company:'+b.companyName]);
   const company=(await client.query('SELECT id,active FROM companies WHERE lower(name)=lower($1) ORDER BY active DESC,id LIMIT 1 FOR SHARE',[b.companyName])).rows[0];
   if(company&&!company.active)throw new AppError('That company is inactive. Choose an active company.');
   companyId=company?.id??(await client.query('INSERT INTO companies(name) VALUES($1) RETURNING id',[b.companyName])).rows[0].id;
   if(!company)await audit(client,actor.id,'CompanyCreated','company',companyId!,{name:b.companyName});
  }
  const code=b.code??'PRJ-'+randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
  const row=(await client.query('INSERT INTO projects(company_id,code,name,description,location) VALUES($1,$2,$3,$4,$5) RETURNING id',[companyId,code,b.name,b.description,b.location??''])).rows[0];
  await audit(client,actor.id,'ProjectCreated','project',row.id,{name:b.name,location:b.location??'',companyId});
  return row;
 }
 if(base.action==='assignment'){
  const b=z.object({
   employeeId:uuid.optional(),employeeIds:z.array(uuid).min(1,'Select at least one employee.').optional(),
   projectId:uuid,startsOn:z.string(),endsOn:z.string().optional(),
  }).refine(value=>Boolean(value.employeeId)!==Boolean(value.employeeIds),'Provide a single employee or a selection of employees.').parse(input);
  validDate(b.startsOn);
  if(b.endsOn){
   validDate(b.endsOn);
   if(b.endsOn<b.startsOn)throw new AppError('Assignment end must follow its start.');
  }
  const employeeIds=[...new Set((b.employeeIds??[b.employeeId!]).map(id=>id.toLowerCase()))];
  const staff=await client.query(`SELECT id FROM employees WHERE id=ANY($1::uuid[]) AND employment_status='Active'
   ORDER BY id FOR UPDATE`,[employeeIds]);
  if(staff.rowCount!==employeeIds.length)throw new AppError('Every selected employee must have an active account.');
  const project=(await client.query('SELECT id FROM projects WHERE id=$1 AND active AND deleted_on IS NULL FOR SHARE',[b.projectId])).rows[0];
  if(!project)throw new AppError('Choose an active project.');
  const overlap=(await client.query(`SELECT e.display_name FROM project_assignments a JOIN employees e ON e.id=a.employee_id
   WHERE a.employee_id=ANY($1::uuid[]) AND a.project_id=$2 AND a.starts_on<=COALESCE($4::date,'infinity'::date)
   AND LEAST(COALESCE(a.ends_on,'infinity'::date),COALESCE(a.removed_on-1,'infinity'::date))>=GREATEST($3::date,a.starts_on)
   ORDER BY e.display_name LIMIT 1`,[employeeIds,b.projectId,b.startsOn,b.endsOn??null])).rows[0];
  if(overlap)throw new AppError(`${overlap.display_name} already has an overlapping assignment to this project.`,409);
  const {rows:assignments}=await client.query<{id:string;employee_id:string}>(`INSERT INTO project_assignments
   (employee_id,project_id,starts_on,ends_on)
   SELECT employee_id,$2,$3,$4 FROM unnest($1::uuid[]) AS selected(employee_id) RETURNING id,employee_id`,
  [employeeIds,b.projectId,b.startsOn,b.endsOn??null]);
  for(const assignment of assignments){
   await audit(client,actor.id,'ProjectAssigned','assignment',assignment.id,{employeeId:assignment.employee_id});
  }
  return b.employeeIds?{ids:assignments.map(assignment=>assignment.id)}:{id:assignments[0].id};
 }
 if(base.action==='hierarchy'){
  await client.query("SELECT pg_advisory_xact_lock(hashtext('infocus-hierarchy'))");
  const b=z.object({employeeId:uuid,managerId:uuid,hrPartnerId:uuid,clientEmails:clientEmailsSchema.optional(),wfhApproverIds:z.array(uuid).max(3).optional()}).parse(input);
  if(b.wfhApproverIds?.length)throw new AppError('WFH requests now use the Manager and HR Manager. Refresh this page before saving the hierarchy.');
  if(!(await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[b.employeeId])).rowCount)throw new AppError('Employee not found.',404);
  await approver(client,b.managerId,b.employeeId);
  if(!(await client.query("SELECT 1 FROM employees WHERE id=$1 AND id<>$2 AND employment_status='Active' AND 'HR'=ANY(roles)",[b.hrPartnerId,b.employeeId])).rowCount)throw new AppError('Choose another active user with the HR role.');
  if(b.clientEmails!==undefined){
   // Preserve retained contact IDs, and retire pending mail before removing a contact.
   await client.query(`UPDATE mail_outbox SET status='Skipped',last_error='Client contact was removed from the employee hierarchy.',updated_at=now()
    WHERE client_contact_id IN (SELECT id FROM employee_client_contacts WHERE employee_id=$1 AND NOT(email=ANY($2::text[])))
    AND status IN ('Queued','Retry','Failed')`,[b.employeeId,b.clientEmails]);
   await client.query('DELETE FROM employee_client_contacts WHERE employee_id=$1 AND NOT(email=ANY($2::text[]))',[b.employeeId,b.clientEmails]);
   await client.query(`INSERT INTO employee_client_contacts(employee_id,email) SELECT $1,email FROM unnest($2::text[]) AS address(email)
    ON CONFLICT(employee_id,email) DO NOTHING`,[b.employeeId,b.clientEmails]);
  }
  await client.query(`INSERT INTO employee_hierarchy(employee_id,manager_id,leave_approver_id,hr_partner_id) VALUES($1,$2,$2,$3)
   ON CONFLICT(employee_id) DO UPDATE SET manager_id=$2,leave_approver_id=$2,hr_partner_id=$3,updated_at=now()`,[b.employeeId,b.managerId,b.hrPartnerId]);
  // Preserve completed decisions and move pending requests when Admin saves the hierarchy.
  await client.query("UPDATE leave_requests SET approver_id=$2,hr_approver_id=$3 WHERE employee_id=$1 AND status='Pending' AND (approver_id,hr_approver_id) IS DISTINCT FROM ($2::uuid,$3::uuid)",[b.employeeId,b.managerId,b.hrPartnerId]);
  await setWfhApprovers(client,b.employeeId,[...new Set([b.managerId,b.hrPartnerId])]);
  await audit(client,actor.id,'HierarchyUpdated','employee',b.employeeId,b);return {ok:true};
 }
 throw new AppError('Unknown administrative action.');
 });
}
export async function updateProfile(actor:Actor,input:unknown){
 const profile=z.object({
  phone:z.string().trim().max(40),
  emergencyContact:z.string().trim().max(200),
  primarySkill:z.string().trim().max(100).default(''),
  additionalSkills:z.string().trim().max(500).default('')
 }).strict().parse(input);
 return transaction(async client=>{
  await client.query('UPDATE employees SET phone=$2,emergency_contact=$3,primary_skill=$4,additional_skills=$5,updated_at=now() WHERE id=$1',
   [actor.id,profile.phone,profile.emergencyContact,profile.primarySkill,profile.additionalSkills]);
  await audit(client,actor.id,'ProfileUpdated','employee',actor.id);
  return {ok:true};
 });
}

