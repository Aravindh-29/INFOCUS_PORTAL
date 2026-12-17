import ExcelJS from 'exceljs';
import type {tableModel} from '../../domain/report-table';

export async function writeTableWorkbook(model:ReturnType<typeof tableModel>, settings:[string,string][]){
 const book=new ExcelJS.Workbook();
 book.creator='INFOCUS';
 function sheet(name:string,headers:string[]){
  const ws=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
  ws.columns=headers.map(header=>({header,width:Math.max(header.length+5,20)}));
  const row=ws.getRow(1);
  row.height=23;
  row.font={bold:true,color:{argb:'FFFFFFFF'}};
  row.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF464988'}};
  return ws;
 }
 const maxRows=1048575;
 for(let offset=0;offset<Math.max(1,model.rows.length);offset+=maxRows){
  const ws=sheet(offset?'Report '+(1+offset/maxRows):'Report',model.columns);
  ws.autoFilter={from:{row:1,column:1},to:{row:1,column:model.columns.length}};
  const hourIndex=model.columns.indexOf('Hours');
  if(hourIndex>=0)ws.getColumn(hourIndex+1).numFmt='0.00';
  for(const row of model.rows.slice(offset,offset+maxRows))ws.addRow(row.cells);
 }
 const filters=sheet('Filters',['Setting','Applied value']);
 filters.getColumn(2).width=64;
 for(const setting of settings)filters.addRow(setting);
 const summary=sheet('Summary',['Metric','Value']);
 for(const metric of model.cards)summary.addRow(metric);
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());
 return new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
