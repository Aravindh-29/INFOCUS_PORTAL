// Draft decimal hours: allow partial typing, but never a third fractional digit.
export function acceptsHourInput(value:string){return /^\d{0,2}(?:\.\d{0,2})?$/.test(value)&&(value===''||value==='.'||Number(value)<=24);}
export function formatHourInput(value:string){return value===''||value==='.'?'':Number(value).toFixed(2);}
export function minutesAsHours(minutes:number){return (minutes/60).toFixed(2);}
