import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { getAllRosters, onDataUpdateSoon } from '../services/api';
import { WorkModeBadge } from './WorkMode';

// Admin → Rosters: the month roster of every department in one sheet. View only: each roster is
// set in its own department's dashboard, and shows here as saved (server: GET /admin/rosters).
const DEPTS = [['hr', 'HR & Admissions'], ['training', 'Trainers'], ['cccp', 'CCCP'], ['marketing', 'Marketing'], ['leadership', 'Leadership & Operations'], ['accounts', 'Accounts'], ['admin', 'Admin & others']];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // India
const move = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// k: W work · O week off · L leave
const LOOK = { W: 'bg-white text-slate-700', O: 'bg-sky-100 text-sky-900 font-bold', L: 'bg-rose-100 text-rose-800 font-bold', B: 'bg-amber-100 text-amber-900 font-bold' };
const lookOf = (d) => (d.k === 'L' && /long\s*break/i.test(d.t) ? 'B' : d.k);
const nameOf = (d) => (d.k === 'O' ? 'Week off' : d.k === 'L' ? (/long\s*break/i.test(d.t) ? 'Long break' : /medical|\bml\b/i.test(d.t) ? 'Medical leave' : 'Leave') : `Working ${d.t || ''}`.trim());
function Cell({ d }) {
  if (d.k === 'O') return 'WO';
  if (d.k === 'L') return lookOf(d) === 'B' ? 'LB' : /medical|\bml\b/i.test(d.t) ? 'ML' : 'L';
  const [from, to] = String(d.t || '').split(/\s*[–-]\s*/);
  return to ? <>{from}<br />{to}</> : d.t || '✓';
}
const PICK = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';
const chip = (on) => `h-10 rounded-xl px-3.5 text-[13px] font-bold cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${on ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;

export default function AdminRosters() {
  const now = today();
  const [month, setMonth] = useState(now.slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [dept, setDept] = useState('');
  const [branch, setBranch] = useState('');
  const [show, setShow] = useState(''); // '' | W | O | L on today
  const [q, setQ] = useState('');
  const box = useRef(null);
  const wanted = useRef('');

  const load = useCallback(async () => {
    wanted.current = month;
    setBusy(true);
    try {
      const d = await getAllRosters(month);
      if (wanted.current === month) { setData(d); setError(''); }
    } catch (e) { if (wanted.current === month) setError(e?.response?.data?.error || 'The rosters could not be loaded. Check your connection and try again.'); }
    if (wanted.current === month) setBusy(false);
  }, [month]);
  // Changes made by the department heads show by themselves, within a minute at most
  useEffect(() => {
    load();
    const off = onDataUpdateSoon(load, 800);
    const t = setInterval(() => { if (!document.hidden) load(); }, 60000);
    return () => { off(); clearInterval(t); wanted.current = ''; };
  }, [load]);

  const ready = data?.month === month ? data : null;
  const at = ready ? ready.days.indexOf(now) : -1; // today's column, -1 in any other month
  const people = ready?.people || [];
  const branches = useMemo(() => [...new Set(people.map((p) => p.branch).filter(Boolean))].sort(), [people]);
  const inBranch = people.filter((p) => !branch || p.branch === branch);
  const inDept = inBranch.filter((p) => !dept || p.dept === dept);
  const text = q.trim().toLowerCase();
  const rows = inDept.filter((p) => (!show || at < 0 || p.days[at].k === show) && (!text || `${p.name} ${p.role} ${p.branch}`.toLowerCase().includes(text)));
  const groups = DEPTS.map(([key, label]) => [key, label, rows.filter((p) => p.dept === key)]).filter(([, , list]) => list.length);
  const count = (k) => inDept.filter((p) => p.days[at]?.k === k).length;

  // Open the sheet at today instead of the 1st
  useEffect(() => {
    const el = box.current; const col = el?.querySelector('[data-today]');
    if (el) el.scrollLeft = col ? Math.max(0, col.offsetLeft - 360) : 0;
  }, [ready?.month]);

  return (
    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black tracking-tight text-slate-900">Rosters of all departments</h2>
          <p className="mt-0.5 text-sm text-slate-600">View only. Changes made on the department rosters show here within a minute.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setMonth(move(month, -1))} aria-label="Previous month" className={`${chip(false)} px-2.5`}><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[140px] text-center text-sm font-extrabold text-slate-900" aria-live="polite">{monthName(month)}</span>
          <button type="button" onClick={() => setMonth(move(month, 1))} aria-label="Next month" className={`${chip(false)} px-2.5`}><ChevronRight className="h-4 w-4" /></button>
          <button type="button" onClick={load} aria-label="Refresh" className={`${chip(false)} px-2.5`}><RefreshCw className={`h-4 w-4 ${busy ? 'motion-safe:animate-spin' : ''}`} /></button>
        </div>
      </header>

      <div role="group" aria-label="Department" className="flex flex-wrap gap-1.5">
        {[['', 'All departments'], ...DEPTS].map(([k, label]) => {
          const n = inBranch.filter((p) => !k || p.dept === k).length;
          return !k || people.some((p) => p.dept === k) ? <button key={k} type="button" aria-pressed={dept === k} onClick={() => setDept(k)} className={chip(dept === k)}>{label} ({n})</button> : null;
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} className={`${PICK} cursor-pointer`}><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>
        <label className="relative min-w-[200px] flex-1 sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or role" aria-label="Search by name or role" className={`${PICK} w-full pl-9`} /></label>
        {at >= 0 && (
          <div role="group" aria-label="Today" className="flex flex-wrap items-center gap-1.5">
            <span className="text-[13px] font-semibold text-slate-600">Today:</span>
            {[['W', 'Working'], ['O', 'Week off'], ['L', 'On leave']].map(([k, label]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(show === k ? '' : k)} className={chip(show === k)}>{label} {count(k)}</button>)}
          </div>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{error} <button type="button" onClick={load} className="ml-1 underline cursor-pointer">Try again</button></p>}
      {!ready && !error && <div role="status" className="h-72 rounded-2xl bg-slate-100 motion-safe:animate-pulse"><span className="sr-only">Loading</span></div>}
      {ready && !groups.length && <p className="py-12 text-center text-sm font-medium text-slate-600">No employees for these choices.</p>}
      {ready && groups.length > 0 && (
        <div ref={box} className="relative max-h-[70vh] overflow-auto rounded-2xl border border-slate-200">
          <table className="border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 top-0 z-30 min-w-[170px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left text-[13px] font-bold text-slate-700 sm:min-w-[230px]">Employee</th>
                {ready.days.map((d, i) => <th key={d} scope="col" data-today={i === at ? '' : undefined} className={`sticky top-0 z-20 min-w-[42px] border-b border-slate-200 px-1 py-1.5 text-center font-bold ${i === at ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-700'}`}>{Number(d.slice(8))}<span className="block text-[11px] font-medium">{DAY[new Date(`${d}T00:00:00Z`).getUTCDay()]}</span></th>)}
              </tr>
            </thead>
            {groups.map(([key, label, list]) => (
              <tbody key={key}>
                <tr><th scope="colgroup" colSpan={ready.days.length + 1} className="border-b border-slate-200 bg-indigo-50 px-3 py-2 text-left text-[13px] font-extrabold text-indigo-900"><span className="sticky left-3">{label} ({list.length})</span></th></tr>
                {list.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="sticky left-0 z-10 max-w-[170px] border-b border-r border-slate-200 bg-white px-3 py-2 text-left font-normal sm:max-w-[230px]">
                      <span className="block text-[13px] font-bold text-slate-900">{p.name}</span>
                      <span className="block text-slate-600">{[p.role, p.branch].filter(Boolean).join(', ')}</span>
                      {p.hours && <span className="block text-slate-600">Hours: {p.hours}</span>}
                      {p.mode && <span className="mt-1 block"><WorkModeBadge mode={p.mode} /></span>}
                      {!p.set && <span className="block font-semibold text-amber-800">Roster not set</span>}
                    </th>
                    {p.days.map((d, i) => <td key={i} title={`${p.name}, ${Number(ready.days[i].slice(8))} ${monthName(month)}: ${nameOf(d)}${p.set ? '' : ' (standard week, roster not set)'}`} className={`border-b border-slate-100 px-0.5 py-1 text-center leading-tight tabular-nums ${LOOK[lookOf(d)]} ${p.set ? '' : 'opacity-70'} ${i === at ? 'border-x-2 border-x-slate-900' : ''}`}><Cell d={d} /></td>)}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {ready && <p className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-slate-700">{[['W', '10/7', 'Working, shift 10 to 7'], ['O', 'WO', 'Week off'], ['L', 'L', 'Leave'], ['L', 'ML', 'Medical leave'], ['B', 'LB', 'Long break']].map(([k, code, label]) => <span key={code} className="inline-flex items-center gap-1.5"><span className={`rounded border border-slate-200 px-1.5 py-0.5 text-xs ${LOOK[k]}`}>{code}</span>{label}</span>)}<span>Faded: no roster set yet, standard week shown</span></p>}
    </section>
  );
}
