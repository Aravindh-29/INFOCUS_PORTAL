import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {tableModel,wfhSummaryChart,type TableRecord} from '../src/domain/report-table.ts';
import {writeTableWorkbook} from '../src/components/portal/table-workbook.ts';

test('WFH monthly groups count working dates, while the request card counts distinct requests',()=>{
 const shared={employee_id:'e1',employee:'Sai',requested_days:4,start:'2026-11-30',finish:'2026-12-03'};
 const rows:TableRecord[]=[{...shared,id:'r1',status:'Approved',dates:['2026-11-30','2026-12-01','2026-12-02','2026-12-03']},
  {...shared,id:'r2',employee_id:'e2',employee:'Meena',status:'Pending',dates:['2026-12-03']}];
 const model=tableModel(rows,'wfh',{primary:'employee',secondary:'status',bucket:'month'},'sai','Period',false);
 assert.deepEqual(model.rows.map(row=>row.cells),[['2026-11','Sai','Approved',1,1,1,0],['2026-12','Sai','Approved',1,3,3,0]]);
 assert.deepEqual(Object.fromEntries(model.cards),{Requests:1,Employees:1,'Approved days':4,'Pending days':0});
 assert.deepEqual(model.chart,{
  byEmployee:[{id:'e1',name:'Sai',value:4}],
  share:[{id:'Approved',name:'Approved',value:4}],
  total:4,
 });
});

test('filtered Excel contains every sorted detail row across pages and matching cards',async()=>{
 const rows:TableRecord[]=Array.from({length:34},(_,i)=>({id:String(i),employee_id:String(i%2),employee:'Sai',date:'2026-12-10',minutes:i+1,
  company:i<32?'North':'South',company_id:i<32?'n':'s',category:'Project',project:'Delivery'}));
 const model=tableModel(rows,'time',{primary:'',secondary:'',bucket:'total'},'north','Hours',true);
 assert.equal(model.rows.length,32);
 assert.equal(Object.fromEntries(model.cards)['Recorded hours'],8.8);
 const sheet=new ExcelJS.Workbook();
 const blob=await writeTableWorkbook(model,[['Search','north']]);
 await sheet.xlsx.load(await blob.arrayBuffer());
 const report=sheet.getWorksheet('Report')!;
 assert.equal(report.rowCount,33);
 const values=(index:number)=>model.columns.map((_,col)=>report.getRow(index).getCell(col+1).value);
 assert.deepEqual(values(1),model.columns);
 for(const [index,row] of model.rows.entries())assert.deepEqual(values(index+2),row.cells);
 assert.equal(sheet.getWorksheet('Summary')!.getCell('B2').value,8.8);
 assert.equal(sheet.getWorksheet('Filters')!.getCell('B2').value,'north');
 const grouped=tableModel(rows,'time',{primary:'employee',secondary:'company',bucket:'year'},'north','Hours',true);
 assert.equal(grouped.rows.length,2);
 assert.equal(grouped.rows.reduce((total,row)=>total+Number(row.cells.at(-2)),0),32);
});

test('table charts use matching records once, including internal work, across grouped and detail views',()=>{
 const records:TableRecord[]=[
  {id:'1',employee_id:'e1',employee:'Sai',date:'2026-12-01',minutes:61,category:'Project',project_id:'p1',project:'Delivery'},
  {id:'2',employee_id:'e1',employee:'Sai',date:'2026-12-02',minutes:59,category:'Non-project',activity_code:'training'},
  {id:'3',employee_id:'e2',employee:'Meena',date:'2026-12-02',minutes:480,category:'Project',project_id:'p1',project:'Delivery'},
 ];
 const detail=tableModel(records,'time',{primary:'',secondary:'',bucket:'total'},'sai','Hours',true);
 const grouped=tableModel(records,'time',{primary:'employee',secondary:'project',bucket:'day'},'sai','Hours',true);
 assert.deepEqual(detail.chart,grouped.chart);
 assert.deepEqual(grouped.chart.byEmployee,[{id:'e1',name:'Sai',value:2}]);
 assert.deepEqual(grouped.chart.share,[
  {id:'p1',name:'Delivery',value:61/60},
  {id:'internal',name:'Non-project',value:59/60},
 ]);
 assert.equal(grouped.chart.total,2);
 assert.equal(detail.rows.find(row=>row.ids.includes('2'))?.cells[detail.columns.indexOf('Project')],'Non-project');
 assert.ok(grouped.rows.some(row=>row.cells[grouped.columns.indexOf('Project')]==='Non-project'));
 assert.equal(tableModel(records,'time',{primary:'',secondary:'',bucket:'total'},'missing','Hours',true).chart.total,0);
});

test('leave table, chart and Excel totals use half-days and scoped working dates',async()=>{
 const shared={employee_id:'e1',employee:'Sai',leave_type:'Annual leave',leave_type_id:'annual',status:'Approved',requested_days:3,start:'2026-11-30',finish:'2026-12-02'};
 const records:TableRecord[]=[
  {...shared,id:'r1',dates:['2026-11-30','2026-12-01','2026-12-02']},
  {...shared,id:'r2',leave_type:'Sick leave',leave_type_id:'sick',dates:['2026-12-03'],start:'2026-12-03',finish:'2026-12-03',requested_days:.5,half_day:true},
  {...shared,id:'r3',employee_id:'e2',employee:'Meena',status:'Pending',dates:['2026-12-04']},
 ];
 const model=tableModel(records,'leave',{primary:'leave_type',secondary:'status',bucket:'month'},'sai','Period',false);
 assert.deepEqual(model.rows.map(row=>row.cells),[
  ['2026-11','Annual leave','Approved',1,1,1,0],
  ['2026-12','Annual leave','Approved',1,2,2,0],
  ['2026-12','Sick leave','Approved',1,.5,.5,0],
 ]);
 assert.equal(model.chart.total,3.5);
 assert.equal(Object.fromEntries(model.cards)['Approved days'],3.5);
 assert.deepEqual(model.chart.share,[{id:'Approved',name:'Approved',value:3.5}]);
 const detail=tableModel(records,'leave',{primary:'',secondary:'',bucket:'total'},'sick leave','Days in period',false);
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(await (await writeTableWorkbook(detail,[['Search','sick leave']])).arrayBuffer());
 const report=workbook.getWorksheet('Report')!;
 assert.equal(report.rowCount,2);
 assert.equal(report.getRow(2).getCell(detail.columns.indexOf('Days in period')+1).value,.5);
});
test('graphical WFH totals include each filtered request status and exclude Home-only employees',()=>{
 const chart=wfhSummaryChart([
  {id:'a',display_name:'A',approved_days:1,pending_days:2,rejected_days:0,cancelled_days:1},
  {id:'b',display_name:'B',approved_days:0,pending_days:0,rejected_days:1,cancelled_days:0},
  {id:'c',display_name:'C',approved_days:0,pending_days:0,rejected_days:0,cancelled_days:0},
 ]);
 assert.deepEqual(chart.byEmployee.map(g=>[g.id,g.value]),[['a',4],['b',1]]);
 assert.deepEqual(Object.fromEntries(chart.share.map(g=>[g.id,g.value])),{Approved:1,Pending:2,Rejected:1,Cancelled:1});
 assert.equal(chart.total,5);
 assert.deepEqual(wfhSummaryChart([]),{byEmployee:[],share:[],total:0});
});
