export type ViewDetails={company?:string;project?:string;staffing?:string;date?:string;employee?:string;people?:string};
export const timesheetReportsView='Timesheet Reports';

export function openPortalView(section:string,view:string,details:ViewDetails={},returnToParent=false){
 const params=new URLSearchParams({section,view});
 for(const [key,value] of Object.entries(details))if(value)params.set(key,value);
 const next=window.location.pathname+'?'+params.toString();
 const current=window.location.pathname+window.location.search;
 if(next===current)return;
 const previous=window.history.state?.portalPrevious;
 if(returnToParent&&previous===next){
  window.history.back();
 }else if(returnToParent){
  window.history.replaceState({portalPrevious:previous},'',next);
 }else{
  window.history.pushState({portalPrevious:current},'',next);
 }
}

export function setPortalOptions(options:Record<string,string|null>){
 const url=new URL(window.location.href);
 for(const [key,value] of Object.entries(options)){
  if(value===null)url.searchParams.delete(key);
  else url.searchParams.set(key,value);
 }
 if(url.href!==window.location.href)window.history.replaceState({portalPrevious:window.history.state?.portalPrevious},'',url);
}
