'use client';

import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {RotateCcw, Search, Settings2} from 'lucide-react';
import {monthBounds, utcDate} from '../../domain/effort-observation';
import {localToday} from '../../domain/policy';
import {checkSessionResponse} from './auth-client';
import DatePicker from './DatePicker';
import {Modal, Panel} from './ui';
import styles from './AuditLog.module.css';
import configurationStyles from './Configuration.module.css';

const periods = {
 all: 'All dates', today: 'Today', month: 'This month', last: 'Last month',
 day: 'Specific day', pickMonth: 'Specific month', range: 'Custom dates'
};
type Period = keyof typeof periods;
type AuditRow = {id: string; created_at: string; actor_name: string | null; action: string; entity_type: string; entity_id: string};
type AuditPage = {rows: AuditRow[]; total: number; page: number; pageSize: number; timeZone: string};
type Policy = {retentionDays: number | null; rememberedDays: number | null; version: number};

function periodBounds(period: Period, today: string, day: string, month: string, from: string, to: string) {
 switch (period) {
  case 'all': return {from: '', to: ''};
  case 'day': return {from: day, to: day};
  case 'today': return {from: today, to: today};
  case 'month': return monthBounds(today.slice(0, 7));
  case 'pickMonth': return monthBounds(month);
  case 'range': return {from, to};
  case 'last': {
   const previous = utcDate(today.slice(0, 7) + '-01');
   previous.setUTCDate(0);
   return monthBounds(previous.toISOString().slice(0, 7));
  }
 }
}

function RetentionSettings({close, saved}: {close: () => void; saved: (policy: Policy) => void}) {
 const [policy, setPolicy] = useState<Policy | null>(null);
 const [enabled, setEnabled] = useState(false);
 const [days, setDays] = useState('');
 const [saving, setSaving] = useState(false);
 const [reload, setReload] = useState(0);
 const [error, setError] = useState('');
 const [conflict, setConflict] = useState(false);

 useEffect(() => {
  const controller = new AbortController();
  async function load() {
   try {
    const response = await fetch('/api/audit-history/retention', {cache: 'no-store', signal: controller.signal});
    checkSessionResponse(response);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to load the retention policy.');
    if (controller.signal.aborted) return;
    setPolicy(result);
    setEnabled(result.retentionDays !== null);
    setDays(String(result.retentionDays ?? result.rememberedDays ?? 30));
   } catch (cause) {
    if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load the retention policy.');
   }
  }
  void load();
  return () => controller.abort();
 }, [reload]);

 const value = enabled ? Number(days) : null;
 const valid = value === null || (Number.isInteger(value) && value >= 1 && value <= 36500);
 async function save(event: FormEvent) {
  event.preventDefault();
  if (saving || !policy || !valid || value === policy.retentionDays) return;
  setSaving(true);
  setError('');
  setConflict(false);
  try {
   const response = await fetch('/api/audit-history/retention', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({retentionDays: value, version: policy.version})
   });
   checkSessionResponse(response);
   if (response.status === 409) {
    setPolicy(null);
    setConflict(true);
    setReload(current => current + 1);
    return;
   }
   const result = await response.json();
   if (!response.ok) throw new Error(result.error || 'Unable to save the retention policy.');
   saved(result);
  } catch (cause) {
   setError(cause instanceof Error ? cause.message : 'Unable to save the retention policy.');
  } finally {
   setSaving(false);
  }
 }

 return <Modal title="Audit retention settings" close={() => {if (!saving) close();}}>
  <form onSubmit={save} className={styles.policyForm}>
   {conflict && <p className="form-error" role="alert">Another administrator changed the policy. Review the latest setting before saving.</p>}
   {error && <p className="form-error" role="alert">{error}</p>}
   {!policy && !error && <p role="status">Loading retention policy…</p>}
   {!policy && error && <button type="button" className="secondary" onClick={() => {setError(''); setReload(current => current + 1);}}>Retry</button>}
   {policy && <>
    <label className={configurationStyles.toggle + ' ' + styles.switchRow}>
     <span>Automatic audit cleanup</span>
     <span className={styles.switchState} aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
     <input type="checkbox" role="switch" aria-label="Automatic audit cleanup" aria-describedby="audit-cleanup-description"
      checked={enabled} disabled={saving} onChange={event => setEnabled(event.target.checked)}/>
    </label>
    <label className={styles.field}><span>Retention in days</span>
     <input type="number" inputMode="numeric" min={1} max={36500} step={1} required disabled={!enabled || saving}
      value={enabled ? days : (policy.retentionDays ?? policy.rememberedDays ?? '')} onChange={event => setDays(event.target.value)}/>
    </label>
    <p id="audit-cleanup-description" className={enabled ? styles.retentionNote : undefined}>
     {enabled ? 'Saving starts permanent deletion of existing and future audit events older than this period.'
      : 'When cleanup is off, all audit events are kept. Your last saved retention period is remembered.'}
    </p>
   </>}
   <div className={styles.formActions}>
    <button type="button" className="secondary" disabled={saving} onClick={close}>Cancel</button>
    <button type="submit" className="primary" disabled={!policy || saving || !valid || value === policy.retentionDays}>
     {saving ? 'Saving…' : 'Save retention policy'}
    </button>
   </div>
  </form>
 </Modal>;
}

export default function AuditLog({initialTimeZone}: {initialTimeZone: string}) {
 const [result, setResult] = useState<AuditPage | null>(null);
 const timeZone = result?.timeZone ?? initialTimeZone;
 const today = localToday(timeZone);
 const [period, setPeriod] = useState<Period>('all');
 const [day, setDay] = useState(today);
 const [month, setMonth] = useState(today.slice(0, 7));
 const [from, setFrom] = useState(today);
 const [to, setTo] = useState(today);
 const [search, setSearch] = useState('');
 const [term, setTerm] = useState('');
 const [page, setPage] = useState(1);
 const [pageSize, setPageSize] = useState(50);
 const [version, setVersion] = useState(0);
 const [busy, setBusy] = useState(true);
 const [error, setError] = useState('');
 const [settingsOpen, setSettingsOpen] = useState(false);
 const [notice, setNotice] = useState('');
 const scrollRef = useRef<HTMLDivElement>(null);
 const formatter = useMemo(() => new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'medium', timeZone}), [timeZone]);

 useEffect(() => {
  const timer = window.setTimeout(() => {
   if (term !== search.trim()) {setTerm(search.trim()); setPage(1);}
  }, 250);
  return () => window.clearTimeout(timer);
 }, [search, term]);

 const bounds = periodBounds(period, today, day, month, from, to);
 const params = new URLSearchParams({page: String(page), pageSize: String(pageSize)});
 if (term) params.set('search', term);
 if (bounds.from) params.set('from', bounds.from);
 if (bounds.to) params.set('to', bounds.to);
 const query = params.toString();

 useEffect(() => {
  const controller = new AbortController();
  setBusy(true);
  setError('');
  async function load() {
   try {
    const response = await fetch('/api/audit-history?' + query, {cache: 'no-store', signal: controller.signal});
    checkSessionResponse(response);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to load audit events.');
    if (!controller.signal.aborted) {
     setResult(data);
     if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }
   } catch (cause) {
    if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load audit events.');
   } finally {
    if (!controller.signal.aborted) setBusy(false);
   }
  }
  void load();
  return () => controller.abort();
 }, [query, version]);

 function reset() {
  setSearch(''); setTerm(''); setPeriod('all'); setDay(today); setMonth(today.slice(0, 7));
  setFrom(today); setTo(today); setPage(1);
 }
 const total = result?.total ?? 0;
 const shownPage = result?.page ?? 1;
 const pageCount = Math.max(1, Math.ceil(total / pageSize));
 return <section className="management-page">
  <div className="page-heading">
   <div><h1>Audit history</h1><p>Review configuration, access, workflow and export events.</p></div>
   <button type="button" className="secondary" onClick={() => {setNotice(''); setSettingsOpen(true);}}>
    <Settings2 size={17} aria-hidden="true"/>Retention settings
   </button>
  </div>
  {notice && <p role="status" className="management-success">{notice}</p>}
  <Panel>
   <div className="panel-header"><h2 id="audit-events-title">Recorded actions</h2><span className={styles.zone}>{timeZone}</span></div>
   <div className={styles.filters}>
    <label className={'portal-list-search ' + styles.search}><Search aria-hidden="true" size={17}/>
     <input type="search" aria-label="Search audit events" placeholder="Search action, actor or record…" maxLength={200} value={search} onChange={event => setSearch(event.target.value)}/>
    </label>
    <label className={styles.field}><span>Date filter</span>
     <select value={period} onChange={event => {setPeriod(event.target.value as Period); setPage(1);}}>
      {Object.entries(periods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
     </select>
    </label>
    {period === 'day' && <DatePicker label="Day" showLabel required value={day} today={today} onChange={value => {setDay(value); setPage(1);}}/>}
    {period === 'pickMonth' && <DatePicker label="Month" mode="month" showLabel required value={month} today={today} onChange={value => {setMonth(value); setPage(1);}}/>}
    {period === 'range' && <>
     <DatePicker label="From" showLabel required value={from} today={today} onChange={value => {setFrom(value); if (value > to) setTo(value); setPage(1);}}/>
     <DatePicker label="Through" showLabel required value={to} min={from} today={today} onChange={value => {setTo(value); setPage(1);}}/>
    </>}
    <button type="button" className="secondary" disabled={!search && period === 'all'} onClick={reset}><RotateCcw size={16} aria-hidden="true"/>Reset filters</button>
   </div>
   {error && <div className={styles.loadError}><span className="form-error" role="alert">{error}</span><button type="button" className="secondary" onClick={() => setVersion(current => current + 1)}>Retry</button></div>}
   <div ref={scrollRef} className={styles.scroll} tabIndex={0} role="region" aria-labelledby="audit-events-title" aria-busy={busy}>
    <table className="portal-data-table"><thead><tr>{['Time', 'Actor', 'Action', 'Record type', 'Record ID'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
     <tbody>
      {!error && result?.rows.map(row => <tr key={row.id}>
       <td><time dateTime={row.created_at}>{formatter.format(new Date(row.created_at))}</time></td>
       <td>{row.actor_name || 'System automation'}</td><td>{row.action}</td><td>{row.entity_type}</td><td>{row.entity_id}</td>
      </tr>)}
      {!error && !result && <tr><td colSpan={5} className={styles.empty} role="status">Loading audit history…</td></tr>}
      {!error && result && !result.rows.length && <tr><td colSpan={5} className={styles.empty}>No audit events match these filters.</td></tr>}
     </tbody>
    </table>
   </div>
   <footer className={styles.footer}>
    <span role="status">{busy ? 'Loading events…' : !error && (total ? `Showing ${(shownPage - 1) * pageSize + 1}–${Math.min(shownPage * pageSize, total)} of ${total.toLocaleString()} events` : '0 events')}</span>
    <div className={styles.pager}>
     <label>Rows per page <select value={pageSize} onChange={event => {setPageSize(Number(event.target.value)); setPage(1);}}>
      {[25, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}
     </select></label>
     <button type="button" className="secondary" disabled={busy || !!error || shownPage <= 1} onClick={() => setPage(shownPage - 1)}>Previous</button>
     <span>Page {shownPage} of {pageCount}</span>
     <button type="button" className="secondary" disabled={busy || !!error || shownPage >= pageCount} onClick={() => setPage(shownPage + 1)}>Next</button>
    </div>
   </footer>
  </Panel>
  {settingsOpen && <RetentionSettings close={() => setSettingsOpen(false)} saved={policy => {
   setSettingsOpen(false); setPage(1); setVersion(current => current + 1);
   setNotice(policy.retentionDays === null ? 'Retention policy saved. Audit events will be kept indefinitely.' : `Retention policy saved. Audit events will be kept for ${policy.retentionDays} ${policy.retentionDays === 1 ? 'day' : 'days'}.`);
  }}/>}
 </section>;
}
