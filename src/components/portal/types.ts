import type {WorkPolicy} from '../../domain/policy';
import {applicationRoles,type Actor} from '../../domain/rules';
export type Person={id:string;display_name:string;email?:string;employee_number?:string;department:string;job_title:string;location?:string;roles:string[];employment_status?:string;auth_source?:string;data_origin?:string|null;phone?:string;emergency_contact?:string;joined_on?:string;primary_skill?:string;additional_skills?:string;employment_type?:string;work_arrangement?:string};
export type Project={id:string;company_id:string|null;company_name:string;code:string;name:string;description:string;location:string;active:boolean;deleted_on:string|null;};
export type ProjectMemberHours={loggedMinutes:number};
export type Assignment={id:string;employee_id:string;project_id:string;employee_name:string;employee_email?:string;project_name:string;name?:string;code:string;company_name:string;starts_on:string;ends_on:string|null;project_active?:boolean;entry_cutoff?:string|null};
export type Hierarchy={employee_id:string;manager_id:string|null;hr_partner_id:string|null;manager_name:string|null;hr_name:string|null;defined:boolean;client_emails?:string[]};
export type LeaveType={id:string;name:string;code:string;requires_balance:boolean;paid:boolean;active:boolean;default_days:number;allow_half_day:boolean;auto_approve:boolean;approval_wait_hours:number;removed_at:string|null};
export type Balance=LeaveType&{entitled_units:number;used_units:number;pending_units:number;available_units:number};
export type Leave={id:string;employee_id:string;employee_name:string;employee_email:string;leave_type_id:string;leave_name:string;approver_id:string;hr_approver_id:string|null;approver_name:string;manager_name:string;hr_approver_name:string|null;decided_by:string|null;decided_by_name:string|null;decision_source:string;decided_at:string|null;starts_on:string;ends_on:string;half_day:boolean;half_day_period:string|null;requested_units:number;reason:string;status:string;decision_comment:string};
export type Workspace={actor:Actor;profile:Person;people:Person[];companies:{id:string;name:string;registration_number?:string;active?:boolean}[];projects:Project[];assignments:Assignment[];hierarchy:Hierarchy[];policy:WorkPolicy;leaveTypes:LeaveType[];balances:Balance[];leaveRequests:Leave[];leaveApprovals:Leave[];holidays:{day:string;name:string}[];localAuth:boolean};
export type Sheet={sheet:{id:string|null;week_start:string;notes:string;version:number};days:string[];assignments:Assignment[];entries:{assignment_id:string|null;activity_code?:string;work_date:string;minutes:number;work_location:string;activity:string}[];holidays:{day:string;name:string}[];leave:{starts_on:string;ends_on:string;half_day:boolean;status:string}[]};
export type Mutate=(url:string,body:unknown,method?:string)=>Promise<unknown>;
export const key=(date:string)=>date.slice(0,10);
export const dateLabel=(date:string)=>new Date(key(date)+'T12:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});




export function profileRoleLabel(roles:string[]){return roles.map(role=>role==='Approver'?'Manager':role).join(' · ')}
export function highestRoleLabel(roles:string[]){if(roles.includes('Admin'))return 'Admin';if(roles.includes('HR'))return 'HR';if(roles.includes('Approver')||roles.includes('Manager'))return 'Manager';return roles.includes('Employee')?'Employee':'';}
export const applicationRoleOptions=applicationRoles.map(role=>({id:role,name:role==='Approver'?'Manager / Approver':role}));
