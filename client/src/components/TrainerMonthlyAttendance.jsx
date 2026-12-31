import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { getTrainerAttendanceSummary, onDataUpdate } from '../services/api';
import { GROUPS, WorkModeBadge, groupFits } from './WorkMode';

const monthKey = (back = 0) => {
  const ist = new Date(Date.now() + 330 * 60000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
};
const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' });
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const box = 'w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold text-slate-700 outline-none focus:border-teal-500';
const NONE = { branch: 'all', shift: 'all', show: 'all', search: '' };

const SHOW = {
  all: ['All trainers', () => true],
  high: ['Attendance 90% and above', (r) => r.attendancePct !== null && r.attendancePct >= 90],
  mid: ['Attendance 75% to 89%', (r) => r.attendancePct !== null && r.attendancePct >= 75 && r.attendancePct < 90],
  low: ['Attendance below 75%', (r) => r.attendancePct !== null && r.attendancePct < 75],
  missing: ['Logout missing', (r) => r.logoutMissingDates.length > 0],
  nologin: ['No staff login', (r) => !r.hasLogin]
};

function Filter({ label, children }) {
  return <label className="block"><span className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">{label}</span>{children}</label>;
}

// Trainers' month from their own login / logout, leave, week offs, holidays and Admin's
// corrections: the same rules as the Attendance Sheet used for payroll.
export default function TrainerMonthlyAttendance({ onlyIds = null, group = 'all', mode = 'all' }) {
  const [month, setMonth] = useState(monthKey());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [f, setF] = useState(NONE);
  const [open, setOpen] = useState('');
  const asked = useRef('');

  const load = useCallback(() => {
    asked.current = month;
    getTrainerAttendanceSummary(month)
      .then((d) => { if (asked.current === month) { setData(d); setError(''); } })
      .catch((e) => { if (asked.current === month) setError(e?.response?.data?.error || 'Could not load the attendance. Please try again.'); });
  }, [month]);
  useEffect(() => {
    setData(null); setOpen('');
    load();
    let timer = null;
    const unsub = onDataUpdate((entity) => {
      if (!['attendance', 'trainer_attendance', 'approvals', 'leader_leaves'].includes(entity)) return;
      clearTimeout(timer); timer = setTimeout(load, 500);
    });
    return () => { asked.current = ''; clearTimeout(timer); unsub(); };
  }, [load]);

  const rows = useMemo(() => {
    const allowed = onlyIds && new Set(onlyIds);
    return (data?.rows || []).filter((r) => (!allowed || r.ids.some((id) => allowed.has(id))) && groupFits(group, mode, r.role, r.workMode));
  }, [data, onlyIds, group, mode]);
  const branches = useMemo(() => [...new Set(rows.map((r) => r.branch).filter(Boolean))].sort(), [rows]);
  const shifts = useMemo(() => [...new Set(rows.map((r) => r.shift).filter(Boolean))].sort(), [rows]);
  const q = f.search.trim().toLowerCase();
  const shown = rows.filter((r) => (f.branch === 'all' || r.branch === f.branch) && (f.shift === 'all' || r.shift === f.shift)
    && SHOW[f.show][1](r) && (!q || `${r.trainerName} ${r.branch} ${r.shift}`.toLowerCase().includes(q)));
  const set = (k) => (e) => setF((cur) => ({ ...cur, [k]: e.target.value }));
  const filtered = Object.keys(NONE).some((k) => f[k] !== NONE[k]);
  const cols = data?.isCurrent ? 10 : 9;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
      <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">{group === 'all' ? 'Monthly Trainer Attendance' : `${GROUPS[group]}: monthly attendance`} {data && `(${shown.length} of ${rows.length})`}</h3>
          <p className="text-xs text-slate-500">Counted from each trainer's own login and logout{data?.isCurrent ? ', up to today' : ''}. Click a trainer to see the dates.</p>
        </div>
        <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className="text-xs bg-white border border-slate-300 rounded-lg px-3 py-2 font-bold text-slate-800 outline-none focus:border-teal-500">
          {Array.from({ length: 12 }, (_, i) => monthKey(i)).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </div>

      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
        <Filter label="Branch"><select value={f.branch} onChange={set('branch')} className={box}><option value="all">All branches</option>{branches.map((b) => <option key={b} value={b}>{b}</option>)}</select></Filter>
        <Filter label="Shift"><select value={f.shift} onChange={set('shift')} className={box}><option value="all">All shifts</option>{shifts.map((b) => <option key={b} value={b}>{b}</option>)}</select></Filter>
        <Filter label="Show"><select value={f.show} onChange={set('show')} className={box}>{Object.entries(SHOW).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select></Filter>
        <Filter label="Search">
          <span className="relative block">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input type="text" value={f.search} onChange={set('search')} placeholder="Trainer, branch, shift..." className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-slate-800 outline-none focus:border-teal-500" />
          </span>
        </Filter>
        {filtered && <div className="sm:col-span-2 md:col-span-4 flex justify-end"><button type="button" onClick={() => setF(NONE)} className="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer">✕ Reset Filters</button></div>}
      </div>

      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold px-3 py-2">{error} <button type="button" onClick={load} className="underline cursor-pointer">Try again</button></div>}

      {data?.recordsFrom > data?.from && <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs px-3 py-2">Login attendance is recorded only from {dayLabel(data.recordsFrom)} {data.recordsFrom.slice(0, 4)}. Earlier days are not counted as absent.</div>}

      <div className="overflow-x-auto border border-slate-200 rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
            <tr>
              {['Trainer', 'Branch', 'Shift', 'Present', 'Absent', 'Leave', 'Week off / holiday', 'Attendance %', 'Classes marked', ...(data?.isCurrent ? ['Today'] : [])].map((h) => <th key={h} className="py-3 px-3 whitespace-nowrap">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {shown.map((r) => (
              <React.Fragment key={r.trainerId}>
                <tr className="hover:bg-slate-50 cursor-pointer" onClick={() => setOpen(open === r.trainerId ? '' : r.trainerId)}>
                  <td className="py-3 px-3 font-extrabold text-slate-900">
                    <button type="button" aria-expanded={open === r.trainerId} className="inline-flex items-center gap-1.5 text-left cursor-pointer"><ChevronDown className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${open === r.trainerId ? '' : '-rotate-90'}`} />{r.trainerName}</button>
                    <div className="ml-5 mt-1"><WorkModeBadge mode={r.workMode} />{/part.?time/i.test(r.role || '') && <span className="ml-1.5 text-[11px] font-semibold text-slate-600">Part-time</span>}</div>
                    {!r.hasLogin && <div className="ml-5 text-[10px] font-bold text-amber-700">No active staff login</div>}
                  </td>
                  <td className="py-3 px-3">{r.branch || '—'}</td>
                  <td className="py-3 px-3 text-slate-500">{r.shift || '—'}</td>
                  <td className="py-3 px-3 whitespace-nowrap"><span className="font-bold text-emerald-700">{days(r.present)}</span>{r.logoutMissingDates.length > 0 && <div className="text-[10px] font-bold text-amber-700">{r.logoutMissingDates.length} logout missing</div>}</td>
                  <td className="py-3 px-3 font-bold text-rose-600 whitespace-nowrap">{r.hasLogin || r.absent ? days(r.absent) : '—'}</td>
                  <td className="py-3 px-3 whitespace-nowrap">{days(r.leave)}</td>
                  <td className="py-3 px-3 whitespace-nowrap">{days(r.weekOff + r.holidays)}</td>
                  <td className="py-3 px-3 font-black text-slate-900">{r.attendancePct === null ? '—' : `${r.attendancePct}%`}</td>
                  <td className="py-3 px-3">{r.classesMarked}</td>
                  {data?.isCurrent && <td className="py-3 px-3 whitespace-nowrap">{r.today || '—'}</td>}
                </tr>
                {open === r.trainerId && (
                  <tr className="bg-slate-50">
                    <td colSpan={cols} className="px-8 py-3 space-y-1">
                      {[['Absent', r.absentDates], ['Leave', r.leaveDates], ['Half day', r.halfDates], ['Logout missing', r.logoutMissingDates]].filter(([, d]) => d.length).map(([label, d]) => <div key={label}><b>{label}:</b> {d.map(dayLabel).join(' · ')}</div>)}
                      {r.late > 0 && <div><b>Late login:</b> {days(r.late)}</div>}
                      {!r.hasLogin && <div>No active staff login matches this trainer's name or email, so absent days can't be counted. Check the trainer in User Accounts.</div>}
                      {r.hasLogin && !r.absentDates.length && !r.leaveDates.length && !r.halfDates.length && !r.logoutMissingDates.length && !r.late && <div>No absent, leave, half days or missing logouts this month.</div>}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
            {data && !shown.length && <tr><td colSpan={cols} className="py-8 text-center text-slate-500">No trainers match these filters.</td></tr>}
            {!data && !error && <tr><td colSpan={cols} className="py-8 text-center text-slate-500">Loading attendance…</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">Attendance % = present ÷ (present + absent). Leave, week offs and holidays are not counted against the trainer. A half day counts as half present. Days before joining, and today until it ends, are never counted as absent.</p>
    </div>
  );
}
