import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effortReportFilters,activityName} from '../src/domain/effort-report-filters.ts';

test('report filters distinguish non-project activities from recorded work location',()=>{
 assert.deepEqual(effortReportFilters(new URLSearchParams()),{workCategory:'all',activityCode:null,workLocation:null});
 assert.deepEqual(effortReportFilters(new URLSearchParams({workCategory:'non-project',activityCode:'others',workLocation:'Home'})),{workCategory:'non-project',activityCode:'others',workLocation:'Home'});
 assert.equal(activityName('others'),'Others');
 assert.equal(activityName('training'),'Learning & training');
 assert.equal(activityName(null),'Project work');
});

test('report filters reject unsupported and mutually exclusive selections',()=>{
 const invalid:Record<string,string>[]=[
  {workCategory:'all-users'}, {activityCode:'unknown'}, {workLocation:'WFH approved'},
  {workCategory:'project',activityCode:'training'},
  {workCategory:'non-project',project:'7b58501e-292a-4645-9745-0173d835ce7a'},
  {activityCode:'others',company:'7b58501e-292a-4645-9745-0173d835ce7a'},
 ];
 for(const query of invalid)assert.throws(()=>effortReportFilters(new URLSearchParams(query)),{status:400});
});
