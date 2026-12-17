import {AppError} from './rules.ts';
import {INTERNAL_ACTIVITIES} from './time-activities.ts';

export const workCategories=['all','project','non-project'] as const;
export const workLocations=['Office','Home','Client office'] as const;
export type EffortReportFilters={workCategory:typeof workCategories[number];activityCode:string|null;workLocation:typeof workLocations[number]|null};

export function effortReportFilters(params:URLSearchParams):EffortReportFilters{
 const workCategory=params.get('workCategory')||'all',activityCode=params.get('activityCode')||null,workLocation=params.get('workLocation')||null;
 if(!workCategories.some(value=>value===workCategory))throw new AppError('Choose a valid work category.');
 if(activityCode&&!INTERNAL_ACTIVITIES.some(activity=>activity.code===activityCode))throw new AppError('Choose a valid non-project activity.');
 if(workLocation&&!workLocations.some(value=>value===workLocation))throw new AppError('Choose a valid work location.');
 if(activityCode&&workCategory==='project')throw new AppError('Non-project activities cannot be combined with project work.');
 if((workCategory==='non-project'||activityCode)&&(params.getAll('project').some(Boolean)||params.get('company'))){
  throw new AppError('Clear project and client selections to report on non-project work.');
 }
 return {workCategory:workCategory as EffortReportFilters['workCategory'],activityCode,workLocation:workLocation as EffortReportFilters['workLocation']};
}

export function activityName(code:string|null){return INTERNAL_ACTIVITIES.find(activity=>activity.code===code)?.name??'Project work';}
