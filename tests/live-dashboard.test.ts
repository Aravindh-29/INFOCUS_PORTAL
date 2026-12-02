import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveObservation,rangeDates,monthBounds} from '../src/domain/effort-observation.ts';
import {scheduleLabel} from '../src/domain/policy.ts';
import type {Workspace} from '../src/components/portal/types.ts';

const data={actor:{id:'employee'},assignments:[{id:'a',employee_id:'employee',project_id:'p',project_name:'Actual client project',company_name:'Actual client',starts_on:'2026-01-01',ends_on:null}],policy:{daily_minutes:480,timezone:'Asia/Singapore',working_days:[1,2,3,4,5]},holidays:[{day:'2026-11-03'}]} as unknown as Workspace;
const today='2026-11-30';

test('live observations account for logged weekends, holidays and approved leave',()=>{
 const view=liveObservation(data,{entries:[
  {assignment_id:'a',activity_code:null,work_date:'2026-11-02',minutes:480},
  {assignment_id:'a',activity_code:null,work_date:'2026-11-07',minutes:120},
 ],leave:[
  {starts_on:'2026-11-04',ends_on:'2026-11-04',half_day:true},
  {starts_on:'2026-11-05',ends_on:'2026-11-05',half_day:false},
 ]},today);
 const day=(date:string)=>view.observeDay(view.PROJECTS,date);
 assert.equal(day('2026-11-02').captured,8);
 assert.equal(day('2026-11-03').state,'off');
 assert.equal(day('2026-11-04').state,'missing');
 assert.equal(day('2026-11-05').state,'leave');
 assert.equal(day('2026-11-07').state,'filled');
 assert.equal(day('2026-12-01').state,'future');
 assert.equal(view.observeRange(view.PROJECTS,'2026-11-01','2026-11-08').captured,10);
});

test('configured schedules and valid date ranges are respected',()=>{
 assert.equal(scheduleLabel({work_start:'09:00:00',work_end:'17:30:00'}),'09:00 AM – 05:30 PM');
 assert.equal(rangeDates('2028-02-28','2028-03-01').length,3);
 assert.deepEqual(monthBounds('2028-02'),{from:'2028-02-01',to:'2028-02-29'});
 assert.deepEqual(rangeDates('invalid','2028-03-01'),[]);
});

test('personal reports count any recorded hours and scope totals, entries and days to the project and date range',()=>{
 const extra={...data.assignments[0],id:'b',project_id:'q',project_name:'Second project'};
 const colleague={...extra,id:'c',employee_id:'colleague',project_id:'third'};
 const entry=(assignment_id:string,work_date:string,minutes:number)=>({assignment_id,work_date,minutes,activity_code:null});
 const view=liveObservation({...data,assignments:[...data.assignments,extra,colleague]},{
  entries:[
   entry('a','2026-11-02',120),
   entry('b','2026-11-02',240),
   entry('b','2026-11-03',480),
   entry('c','2026-11-02',240),
   entry('a','2026-10-30',360),
  ],leave:[],
 },today);
 assert.deepEqual(view.PROJECTS.map(project=>project.id),['p','q']);
 assert.deepEqual(view.observeDay(view.PROJECTS,'2026-11-02'),{date:'2026-11-02',captured:6,entries:2,state:'filled'});
 assert.deepEqual(view.observeDay([view.PROJECTS[0]],'2026-11-02',false),{date:'2026-11-02',captured:2,entries:1,state:'filled'});
 const all=view.observeRange(view.PROJECTS,'2026-11-01','2026-11-30');
 const filtered=view.observeRange([view.PROJECTS[0]],'2026-11-01','2026-11-30',false);
 assert.deepEqual([all.captured,all.entries,all.filled.length],[14,3,2]);
 assert.deepEqual([filtered.captured,filtered.entries,filtered.filled.length],[2,1,1]);
});
