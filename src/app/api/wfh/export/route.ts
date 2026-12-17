import ExcelJS from 'exceljs';
import {endpoint,requireActor} from '@/server/http';
import {wfhList} from '@/server/wfh';
export const runtime='nodejs';
export async function GET(request:Request){
 try{
  const actor=await requireActor(),data=await wfhList(actor,new URL(request.url).searchParams,true);
  const book=new ExcelJS.Workbook();book.creator='INFOCUS';
  const summary=book.addWorksheet('WFH summary');
  summary.columns=[{header:'Employee',key:'display_name',width:30},{header:'Employee ID',key:'employee_number',width:18},{header:'Department',key:'department',width:22},{header:'Approved WFH days',key:'approved_days',width:23},{header:'Pending days',key:'pending_days',width:18},{header:'Recorded Home days',key:'home_days',width:23},{header:'Recorded Home hours',key:'home_hours',width:23}];
  summary.addRows(data.summary.map(s=>({...s,home_hours:s.home_minutes/60})));summary.getColumn('home_hours').numFmt='0.00';
  const details=book.addWorksheet('WFH requests');
  details.columns=[{header:'Employee',key:'employee_name',width:30},{header:'Start date',key:'starts_on',width:16},{header:'End date',key:'ends_on',width:16},{header:'Total working days',key:'days',width:23},{header:'Days in report period',key:'period_days',width:25},{header:'Status',key:'status',width:16},{header:'Approvers',key:'reviewers',width:45},{header:'Decision by',key:'decision_by',width:30},{header:'Decision date (UTC)',key:'decision_date',width:25}];
  details.addRows(data.requests.map(r=>({...r,period_days:r.working_dates.filter((d:string)=>d>=data.from&&d<=data.to).length,reviewers:r.approvers.map((a:{name:string})=>a.name).join(', '),decision_date:r.decided_at?new Date(r.decided_at).toISOString():''})));
  const notes=book.addWorksheet('Read me');notes.addRows([['INFOCUS work-from-home report'],['From',data.from],['To',data.to],['Approved totals count only working dates within the report period.'],['Home days and hours count saved Home time through today; they do not prove WFH approval.'],['Private request reasons and decision comments are available only in the portal.']]);notes.getColumn(1).width=100;
  for(const sheet of [summary,details]){sheet.views=[{state:'frozen',ySplit:1}];sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF6333B5'}};sheet.autoFilter={from:'A1',to:{row:sheet.rowCount,column:sheet.columnCount}};}
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="infocus-wfh-${data.from}-${data.to}.xlsx"`,'Cache-Control':'no-store'}});
 }catch(error){return endpoint(async()=>{throw error});}
}
