import type {CSSProperties} from 'react';
import type {Balance} from './types';
import {identityColor} from './report-colors';
import styles from './LeaveMeters.module.css';
import './time-dashboard.css';

const fixedColors:Record<string,string>={
 ANNUAL:'#7544cd',EMERGENCY:'#b04a67',PERSONAL:'#286da9',SICK:'#117e73',UNPAID:'#59677f',
};
const duration=(days:number)=>days+' '+(days===1?'day':'days');

export default function LeaveMeters({balances,year}:{balances:Balance[];year:number}){
 return <div className="time-dashboard leave-overview-meters">
  <section className="td-card" aria-label="Leave balances">
   <header className="td-card-header">
    <div><h2>My leave</h2><p>Used, pending and available days for each leave type</p></div>
    <span className="td-year">{year}</span>
   </header>
   {balances.length?<div className={styles.meters}>{balances.map(balance=>{
    const used=balance.used_units/2,total=balance.entitled_units/2;
    const available=balance.available_units/2,pending=balance.pending_units/2;
    const capped=balance.requires_balance;
    const usedPct=total?Math.max(0,Math.min(100,used/total*100)):0;
    const pendingPct=total?Math.max(0,Math.min(100-usedPct,pending/total*100)):0;
    return <article key={balance.id} className={styles.meter}
     style={{'--leave-color':fixedColors[balance.code]??identityColor(balance.id)} as CSSProperties}>
     <h3>{balance.name}</h3>
     <div className={styles.gauge} {...(capped&&total>0?{
      role:'meter','aria-label':balance.name+' allowance','aria-valuemin':0,'aria-valuemax':total,
      'aria-valuenow':Math.max(0,Math.min(used,total)),
      'aria-valuetext':duration(used)+' used of '+duration(total)+', '+duration(pending)+' pending, '+(available<0?duration(-available)+' over allowance':duration(available)+' available'),
     }:{})}>
      <svg viewBox="0 0 156 86" aria-hidden="true">
       <path className={styles.track} d="M 9 78 A 69 69 0 0 1 147 78" pathLength="100"/>
       {pendingPct>0&&<path className={styles.pending} d="M 9 78 A 69 69 0 0 1 147 78" pathLength="100" strokeDasharray={(usedPct+pendingPct)+' 100'}/>}
       {usedPct>0&&<path className={styles.used} d="M 9 78 A 69 69 0 0 1 147 78" pathLength="100" strokeDasharray={usedPct+' 100'}/>}
      </svg>
      <div className={styles.amount}><strong>{used}</strong>{capped&&<span> / {total}</span>}<small>{capped?'days used / allowance':'days used'}</small></div>
     </div>
     <div className={styles.availability}>
      <span>{capped?(available<0?duration(-available)+' over allowance':duration(available)+' available'):'No fixed allowance'}</span>
      {pending>0&&<small>{duration(pending)} pending</small>}
     </div>
    </article>;
   })}</div>:<p className={styles.empty}>No active leave types are available.</p>}
  </section>
 </div>;
}
