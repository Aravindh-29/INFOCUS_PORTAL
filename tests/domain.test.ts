import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workingDates,weekDates,recognisedRoles,validDate,mondayOf} from '../src/domain/rules.ts';
import {hashPassword,verifyPassword} from '../src/server/password.ts';
import {initialLeaveDate} from '../src/domain/leave-calendar.ts';

test('leave calendar reveals upcoming leave across month and year boundaries',()=>{
 const approved={starts_on:'2026-12-10',ends_on:'2026-12-11',status:'Approved'};
 assert.equal(initialLeaveDate([approved],'2026-11-30'),'2026-12-10');
 assert.equal(initialLeaveDate([approved],'2026-12-01'),'2026-12-01');
 assert.equal(initialLeaveDate([{...approved,starts_on:'2027-01-04',ends_on:'2027-01-05'}],'2026-12-31'),'2027-01-04');
 assert.equal(initialLeaveDate([{...approved,status:'Cancelled'}],'2026-11-30'),'2026-11-30');
 assert.equal(initialLeaveDate([approved,{starts_on:'2026-12-02',ends_on:'2026-12-02',status:'Pending'}],'2026-11-30'),'2026-12-02');
 assert.equal(initialLeaveDate([approved],'2027-01-01'),'2027-01-01');
});
test('calendar dates exclude weekends and configured holidays',()=>{assert.deepEqual(workingDates('2026-12-24','2026-12-28',['2026-12-25']),['2026-12-24','2026-12-28']);assert.equal(weekDates('2026-11-30').length,7);assert.equal(mondayOf(new Date('2026-12-06T12:00:00Z')),'2026-11-30');assert.throws(()=>weekDates('2026-12-01'));assert.throws(()=>validDate('2026-02-30'));assert.throws(()=>workingDates('2026-12-02','2026-12-01'));});
test('only recognised roles survive claim mapping',()=>{assert.deepEqual(recognisedRoles(['Portal.Employee','Portal.HR','Unknown','Portal.HR']),['Employee','HR']);assert.deepEqual(recognisedRoles(undefined),[])});
test('passwords use salted hashes and constant-time comparison',async()=>{const first=await hashPassword('test-password'),second=await hashPassword('test-password');assert.notEqual(first,second);assert.equal(await verifyPassword('test-password',first),true);assert.equal(await verifyPassword('wrong',first),false)});
