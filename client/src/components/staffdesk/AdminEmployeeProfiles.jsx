import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, RefreshCw, Search, X } from 'lucide-react';
import { getEmployeeProfiles, getEmployeeProfile } from '../../services/api';
import MyProfileModal from './MyProfileModal';

// Admin & Management → Employee Directory → Employee Profiles: what every employee has
// saved in My Profile. Admin can correct it here (same form as My Profile).
const day = (v) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(`${v}T00:00:00`) : new Date(v || NaN);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
const errMsg = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const PAGE = 25;
// Part-timers of every branch, listed in the Branch filter as one group. Known by the login's role,
// as in attendance and payroll (server/src/utils/partTime.js).
const PART_TIME = '__part_time__';
const PART_TIME_RX = /part.?time/i;
const isPartTimer = (r) => PART_TIME_RX.test(r.role || '') || PART_TIME_RX.test(r.branch || '');
const STATES = [['all', 'All employees'], ['complete', 'Complete'], ['partial', 'Some details missing'], ['none', 'Not updated yet']];
const stateOf = (r) => (!r.profileUpdatedAt ? 'none' : r.missing.length ? 'partial' : 'complete');
const STATE_STYLE = { complete: 'bg-emerald-50 text-emerald-800 border-emerald-200', partial: 'bg-amber-50 text-amber-800 border-amber-200', none: 'bg-slate-100 text-slate-600 border-slate-200' };
const selectCls = 'px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white text-slate-900';

const StateBadge = ({ row }) => {
  const s = stateOf(row);
  return <span className={`inline-block px-2 py-0.5 rounded-md border text-xs font-semibold whitespace-nowrap ${STATE_STYLE[s]}`}>{s === 'partial' ? `${row.filled} of ${row.total} filled` : STATES.find(([k]) => k === s)[1]}</span>;
};

const Section = ({ title, rows }) => (
  <section>
    <h4 className="text-sm font-bold text-slate-900 mb-2">{title}</h4>
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
      {rows.map(([label, value, wide]) => (
        <div key={label} className={wide ? 'sm:col-span-2' : ''}>
          <dt className="text-xs text-slate-500">{label}</dt>
          <dd className={`text-sm whitespace-pre-wrap break-words ${value ? 'font-semibold text-slate-900' : 'text-slate-400'}`}>{value || 'Not filled'}</dd>
        </div>
      ))}
    </dl>
  </section>
);

function ProfileWindow({ row, onClose, onEdit }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    getEmployeeProfile(row.id).then((r) => live && setData(r)).catch((e) => live && setErr(errMsg(e)));
    return () => { live = false; };
  }, [row.id]);
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const p = data?.profile || {};
  const t = data?.trainer;
  return createPortal(
    <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Profile of ${row.name}`} className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col text-left text-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-base font-bold">Employee profile</h3>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onEdit} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"><Pencil className="w-3.5 h-3.5" />Edit profile</button>
            <button type="button" aria-label="Close" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
        </div>
        {err && <div role="alert" className="m-5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{err}</div>}
        {!data && !err && <div className="p-10 text-center text-sm text-slate-500">Loading…</div>}
        {data && (
          <div className="p-5 overflow-y-auto space-y-6">
            <div className="flex items-center gap-4">
              {data.photo
                ? <img src={data.photo} alt={data.name} className="w-24 h-24 rounded-2xl object-cover border border-slate-200 shrink-0" />
                : <div aria-hidden="true" className="w-24 h-24 rounded-2xl bg-slate-200 text-slate-600 text-3xl font-bold flex items-center justify-center shrink-0">{(data.name || '?')[0].toUpperCase()}</div>}
              <div className="min-w-0">
                <div className="text-lg font-bold break-words">{data.name}</div>
                <div className="text-sm text-slate-600 break-words">{[data.designation || data.role, data.branch].filter(Boolean).join(' · ')}</div>
                <div className="text-sm text-slate-600 break-all">{data.email}</div>
                <div className="text-xs text-slate-500 mt-1">{data.profileUpdatedAt ? `Last updated by ${data.profileUpdatedBy ? `${data.profileUpdatedBy} (Admin)` : 'the employee'} on ${day(data.profileUpdatedAt)}` : 'This employee has not saved My Profile yet'}</div>
              </div>
            </div>
            <Section title="Personal details" rows={[
              ['Full name (as on documents)', p.fullName], ['Date of joining', day(p.dateOfJoining || data.payrollJoiningDate)],
              ['Date of birth', day(p.dob)], ['Gender', p.gender], ['Blood group', p.bloodGroup], ['Marital status', p.maritalStatus],
              ["Father's name", p.fatherName], ['Native place', p.nativePlace]
            ]} />
            <Section title="Contact" rows={[['Mobile number', data.phone], ['Alternate number', p.alternatePhone], ['Personal email', p.personalEmail, true]]} />
            <Section title="Address" rows={[['Current address', p.currentAddress, true], ['Permanent address', p.permanentAddress, true]]} />
            <Section title="Education and experience" rows={[['Highest qualification', p.qualification], ['Languages known', p.languages], ['Previous experience', p.previousExperience, true]]} />
            <Section title="Emergency contact" rows={[['Name', p.emergencyContactName], ['Relation', p.emergencyContactRelation], ['Phone', p.emergencyContactPhone]]} />
            <Section title="Work" rows={[['Role', data.role], ['Department', data.department], ['Branch', data.branch], ['Reports to', data.managerName], ['Account status', data.status]]} />
            {t && <Section title="Trainer details" rows={[
              ['Trainer ID', t.trainerId], ['Branch', t.branchName], ['Course', t.course], ['Specialization', t.specialization],
              ['Teaches in', (t.languages || []).join(', ')], ['Shift', t.shift], ['Working days', (t.workingDays || []).join(', ')],
              ['Available for demo classes', t.demoAvailable === true ? 'Yes' : t.demoAvailable === false ? 'No' : ''],
              ['Current batches', (t.batches || []).map((b) => [b.batchName, b.timing, b.days].filter(Boolean).join(' · ')).join('\n'), true]
            ]} />}
          </div>
        )}
      </div>
    </div>, document.body);
}

export default function AdminEmployeeProfiles() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [state, setState] = useState('all');
  const [branch, setBranch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const close = useCallback(() => setOpen(null), []);
  const [edit, setEdit] = useState(null); // the employee whose profile is being edited

  const load = useCallback(async () => {
    setBusy(true); setErr('');
    try { setRows(await getEmployeeProfiles()); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const branches = useMemo(() => [...new Set((rows || []).map((r) => r.branch).filter((b) => b && !PART_TIME_RX.test(b)))].sort(), [rows]);
  const partTimers = useMemo(() => (rows || []).filter(isPartTimer).length, [rows]);
  const counts = useMemo(() => (rows || []).reduce((c, r) => { c[stateOf(r)] += 1; c.all += 1; return c; }, { all: 0, complete: 0, partial: 0, none: 0 }), [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter((r) => (state === 'all' || stateOf(r) === state) && (!branch || (branch === PART_TIME ? isPartTimer(r) : r.branch === branch))
      && (!s || [r.name, r.profile.fullName, r.role, r.branch, r.email, r.phone].some((v) => String(v || '').toLowerCase().includes(s))));
  }, [rows, q, state, branch]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages);
  const pick = (fn) => (v) => { fn(v); setPage(1); };

  return (
    <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Employee Profiles</h2>
          <p className="text-sm text-slate-500 mt-1">Details each employee saved in My Profile. View a profile to see everything, or edit it to correct or complete the details.</p>
        </div>
        <button type="button" onClick={load} disabled={busy} className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer disabled:opacity-60"><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />Refresh</button>
      </div>
      {err && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{err}</div>}
      {!rows && !err && <div className="p-10 text-center text-sm text-slate-500">Loading…</div>}
      {rows && (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input aria-label="Search employees" value={q} onChange={(e) => pick(setQ)(e.target.value)} placeholder="Search name, role, mobile or email" className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900" />
            </div>
            <select aria-label="Branch" className={selectCls} value={branch} onChange={(e) => pick(setBranch)(e.target.value)}>
              <option value="">All branches</option><option value={PART_TIME}>{`Part-timers (${partTimers})`}</option>{branches.map((b) => <option key={b}>{b}</option>)}
            </select>
            <select aria-label="Profile status" className={selectCls} value={state} onChange={(e) => pick(setState)(e.target.value)}>
              {STATES.map(([k, l]) => <option key={k} value={k}>{`${l} (${counts[k]})`}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs">
                <tr>{['Employee', 'Branch', 'Mobile', 'Date of joining', 'Date of birth', 'Blood group', 'Qualification', 'Profile', ''].map((h) => <th key={h || 'open'} className="px-3 py-2.5 font-semibold whitespace-nowrap">{h || <span className="sr-only">Open</span>}</th>)}</tr>
              </thead>
              <tbody>
                {shown.slice((at - 1) * PAGE, at * PAGE).map((r) => (
                  <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2.5 min-w-[180px]"><div className="font-semibold text-slate-900">{r.name}</div><div className="text-xs text-slate-500">{r.role}</div></td>
                    <td className="px-3 py-2.5">{r.branch || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.phone || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{day(r.profile.dateOfJoining || r.payrollJoiningDate) || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{day(r.profile.dob) || '—'}</td>
                    <td className="px-3 py-2.5">{r.profile.bloodGroup || '—'}</td>
                    <td className="px-3 py-2.5">{r.profile.qualification || '—'}</td>
                    <td className="px-3 py-2.5" title={r.missing.length ? `Missing: ${r.missing.join(', ')}` : ''}><StateBadge row={r} /></td>
                    <td className="px-3 py-2.5"><div className="flex gap-2"><button type="button" onClick={() => setOpen(r)} aria-label={`View profile of ${r.name}`} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer">View profile</button>
                      <button type="button" onClick={() => setEdit(r)} aria-label={`Edit profile of ${r.name}`} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"><Pencil className="w-3.5 h-3.5" />Edit</button></div></td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={9} className="px-3 py-10 text-center text-slate-500">No employees match.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>{shown.length} employee{shown.length === 1 ? '' : 's'}</span>
            {pages > 1 && <div className="flex items-center gap-2">
              <button type="button" disabled={at === 1} onClick={() => setPage(at - 1)} className="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40 cursor-pointer">Previous</button>
              <span>Page {at} of {pages}</span>
              <button type="button" disabled={at === pages} onClick={() => setPage(at + 1)} className="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40 cursor-pointer">Next</button>
            </div>}
          </div>
        </>
      )}
      {open && <ProfileWindow row={open} onClose={close} onEdit={() => { setEdit(open); setOpen(null); }} />}
      {edit && <MyProfileModal key={edit.id} employeeId={edit.id} onClose={() => setEdit(null)} onSaved={load} />}
    </div>
  );
}
