import React, { useEffect, useMemo, useState } from 'react';
import { getHrBranchReport, getHrBranchReportStudents, onDataUpdate } from '../services/api';

// Branch-wise report on the HR Department Head / Branch Head Home page.
//   Own students   — study branch is this branch (whoever admitted them)
//   Outgoing       — this branch's HRs admitted them, but they study in another branch
//   Incoming       — they study here, but another branch's HR admitted them
// Department Head: every branch in one table, click a branch for its cross-branch lists.
// Branch Head: their branch only, with the two cross-branch lists below.

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
const fmtDate = (k) => {
  if (!k) return '—';
  const d = new Date(`${k}T00:00:00`);
  return isNaN(d.getTime()) ? k : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

function downloadCsv(filename, rows) {
  const head = ['Student ID', 'Name', 'Phone', 'Course', 'Mode', 'Admitted by (HR)', 'HR branch', 'Studying at', 'Admission date', 'Paid', 'Pending'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(',')].concat(rows.map((r) => [
    r.studentId, r.name, r.phone, r.course, r.mode, r.hrName, r.hrBranch, r.studyBranch, r.admissionDate, Math.round(r.paid || 0), Math.round(r.pending || 0)
  ].map(esc).join(',')));
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Months for the built-in picker (used when the page has no month selector of its own)
const recentMonths = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
  });
};

export default function HrBranchWiseReport({ month: monthProp, monthLabel: monthLabelProp, branch = '' }) {
  const ownPicker = !monthProp;
  const months = useMemo(recentMonths, []);
  const [pickedMonth, setPickedMonth] = useState(months[0].key);
  const month = monthProp || pickedMonth;
  const monthLabel = monthLabelProp || months.find((o) => o.key === month)?.label || month;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openBranch, setOpenBranch] = useState('');
  const [listTab, setListTab] = useState('outgoing'); // 'outgoing' | 'incoming'
  const [query, setQuery] = useState('');
  const isBranchDesk = Boolean(branch);
  // 'month' = students admitted in the selected month (default) · 'all' = every student
  const [period, setPeriod] = useState('month');
  const monthView = period === 'month';

  useEffect(() => {
    let alive = true;
    const load = (silent = false) => {
      if (!silent) setLoading(true);
      getHrBranchReport({ month, period, ...(branch ? { branch } : {}) })
        .then((r) => { if (alive) { setData(r); setError(''); } })
        .catch((e) => { if (alive) setError(e?.response?.data?.error || e.message); })
        .finally(() => { if (alive) setLoading(false); });
    };
    load();
    const off = onDataUpdate((entity) => { if (['students', 'team', 'branches'].includes(entity)) load(true); });
    return () => { alive = false; off(); };
  }, [month, branch, period]);

  const rows = data?.rows || [];
  const focusRow = isBranchDesk ? rows[0] : rows.find((r) => r.branch === openBranch);

  const totals = useMemo(() => rows.reduce((t, r) => ({
    own: t.own + r.own.students,
    cross: t.cross + r.outgoing.students,
    admissions: t.admissions + r.own.admissions,
    fees: t.fees + r.own.fees,
    pending: t.pending + r.own.pending
  }), { own: 0, cross: 0, admissions: 0, fees: 0, pending: 0 }), [rows]);

  // The student list is fetched only when a branch's list is open
  const [crossList, setCrossList] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const focusBranch = focusRow?.branch || '';
  useEffect(() => {
    if (!focusBranch) { setCrossList([]); return undefined; }
    let alive = true;
    setListLoading(true);
    setCrossList([]);
    getHrBranchReportStudents({ month, period, branch: focusBranch, dir: listTab })
      .then((r) => { if (alive) setCrossList(Array.isArray(r) ? r : []); })
      .catch(() => { if (alive) setCrossList([]); })
      .finally(() => { if (alive) setListLoading(false); });
    return () => { alive = false; };
  }, [focusBranch, listTab, month, period]);

  const list = useMemo(() => {
    if (!focusRow) return [];
    const all = crossList;
    const q = query.trim().toLowerCase();
    return q ? all.filter((c) => `${c.name} ${c.studentId} ${c.phone} ${c.hrName} ${c.course} ${c.studyBranch} ${c.hrBranch}`.toLowerCase().includes(q)) : all;
  }, [crossList, focusRow, query]);

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-4 text-xs text-rose-700 font-semibold">
        Branch-wise report could not load: {error}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Branch-wise Report{isBranchDesk && focusRow ? ` · ${focusRow.branch}` : ' · All Branches'}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Own-branch students kept separate from students admitted by one branch's HRs but studying in another branch.
            {monthView ? ` Showing students admitted in ${monthLabel}; fees = all collected in ${monthLabel}.` : ` Showing every student; admissions & fees are for ${monthLabel}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {loading && <span className="text-[11px] text-slate-400">Loading…</span>}
          <div className="flex items-center bg-slate-100 rounded-xl p-0.5 text-[11px] font-bold">
            {[['month', 'Month-wise'], ['all', 'All students']].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setPeriod(k)}
                className={`px-2.5 py-1 rounded-lg ${period === k ? 'bg-white text-[#0e6977] shadow-xs' : 'text-slate-500'}`}>{l}</button>
            ))}
          </div>
          {ownPicker && (
            <select value={month} onChange={(e) => setPickedMonth(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              {months.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          )}
        </div>
      </div>

      {loading && !data && (
        <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => <div key={i} className="h-32 rounded-2xl bg-slate-100 animate-pulse" />)}
        </div>
      )}

      {/* ---------- Branch Head: their branch, three cards ---------- */}
      {isBranchDesk && focusRow && (
        <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <SplitCard
            tone="teal"
            title={monthView ? `Our branch · admitted ${monthLabel}` : 'Our branch students'}
            sub={`Studying at ${focusRow.branch} · ${num(focusRow.ownByOurHr)} admitted by our HRs, ${num(focusRow.incoming.students)} by other branches' HRs`}
            b={focusRow.own}
          />
          <SplitCard
            tone="amber"
            title="Our HRs' students in other branches"
            sub="Admitted by our HRs — studying at another branch"
            b={focusRow.outgoing}
            onOpen={() => setListTab('outgoing')}
            active={listTab === 'outgoing'}
          />
          <SplitCard
            tone="violet"
            title="From other branches' HRs"
            sub="Studying here — admitted by another branch's HR"
            b={focusRow.incoming}
            onOpen={() => setListTab('incoming')}
            active={listTab === 'incoming'}
          />
        </div>
      )}
      {isBranchDesk && !focusRow && !loading && (
        <div className="p-6 text-center text-xs text-slate-500">This branch could not be matched to a branch record — ask Admin to check the branch name on your account.</div>
      )}

      {/* ---------- Department Head: every branch ---------- */}
      {!isBranchDesk && (
        <>
          <div className="px-5 pt-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <Mini label={monthView ? `Admitted · ${monthLabel}` : 'Students (all branches)'} value={num(totals.own)} />
            <Mini label="Cross-branch students" value={num(totals.cross)} tone="amber" />
            <Mini label={monthView ? 'Branches with admissions' : `Admissions · ${monthLabel}`} value={num(monthView ? rows.filter((r) => r.own.students).length : totals.admissions)} />
            <Mini label={`Fees · ${monthLabel}`} value={inr(totals.fees)} tone="emerald" />
          </div>
          <div className="overflow-x-auto p-5">
            <table className="w-full text-xs text-left border border-slate-100 rounded-xl overflow-hidden">
              <thead>
                <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2.5" rowSpan={2}>Branch</th>
                  <th className="px-3 py-2 text-center border-l border-slate-200 text-[#0e6977]" colSpan={5}>Own branch students{monthView ? ` · ${monthLabel}` : ''}</th>
                  <th className="px-3 py-2 text-center border-l border-slate-200 text-amber-700" colSpan={3}>Our HRs → other branches</th>
                  <th className="px-3 py-2 text-center border-l border-slate-200 text-violet-700" colSpan={2}>Other HRs → this branch</th>
                </tr>
                <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-3 py-2 text-right border-l border-slate-200">{monthView ? 'Admitted' : 'Students'}</th>
                  <th className="px-3 py-2 text-right">Online / Offline</th>
                  <th className="px-3 py-2 text-right">Admissions</th>
                  <th className="px-3 py-2 text-right">Fees</th>
                  <th className="px-3 py-2 text-right">Pending</th>
                  <th className="px-3 py-2 text-right border-l border-slate-200">Students</th>
                  <th className="px-3 py-2 text-right">Fees</th>
                  <th className="px-3 py-2 text-right">Pending</th>
                  <th className="px-3 py-2 text-right border-l border-slate-200">Students</th>
                  <th className="px-3 py-2 text-right">Fees</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const open = openBranch === r.branch;
                  return (
                    <tr key={r.branchId} onClick={() => { setOpenBranch(open ? '' : r.branch); setQuery(''); }}
                      className={`cursor-pointer ${open ? 'bg-teal-50/60' : 'hover:bg-slate-50'}`}>
                      <td className="px-3 py-2.5 font-bold text-slate-900">{open ? '▾' : '▸'} {r.branch}</td>
                      <td className="px-3 py-2.5 text-right font-bold border-l border-slate-100">{num(r.own.students)}</td>
                      <td className="px-3 py-2.5 text-right"><span className="text-sky-700">{num(r.own.online)}</span> / <span className="text-violet-700">{num(r.own.offline)}</span></td>
                      <td className="px-3 py-2.5 text-right">{num(r.own.admissions)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700">{inr(r.own.fees)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700">{inr(r.own.pending)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-amber-800 border-l border-slate-100">{num(r.outgoing.students)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700">{inr(r.outgoing.fees)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700">{inr(r.outgoing.pending)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-violet-800 border-l border-slate-100">{num(r.incoming.students)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700">{inr(r.incoming.fees)}</td>
                    </tr>
                  );
                })}
                {data?.unassigned?.students > 0 && (
                  <tr className="text-slate-500">
                    <td className="px-3 py-2.5 italic">No branch on record</td>
                    <td className="px-3 py-2.5 text-right border-l border-slate-100">{num(data.unassigned.students)}</td>
                    <td className="px-3 py-2.5 text-right">{num(data.unassigned.online)} / {num(data.unassigned.offline)}</td>
                    <td className="px-3 py-2.5 text-right">{num(data.unassigned.admissions)}</td>
                    <td className="px-3 py-2.5 text-right">{inr(data.unassigned.fees)}</td>
                    <td className="px-3 py-2.5 text-right">{inr(data.unassigned.pending)}</td>
                    <td colSpan={5} className="border-l border-slate-100" />
                  </tr>
                )}
                {!rows.length && !loading && (
                  <tr><td colSpan={11} className="px-3 py-8 text-center text-slate-400">No students found.</td></tr>
                )}
              </tbody>
            </table>
            <p className="text-[10.5px] text-slate-400 mt-2">Click a branch to see its cross-branch students. Fees = collected in {monthLabel}; Pending = balance still to collect{monthView ? ` from students admitted in ${monthLabel}` : ''}.</p>
          </div>
        </>
      )}

      {/* ---------- Cross-branch student list (separate report) ---------- */}
      {focusRow && (
        <div className="px-5 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1 text-xs font-bold">
              <button onClick={() => setListTab('outgoing')}
                className={`px-3 py-1.5 rounded-lg ${listTab === 'outgoing' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-500'}`}>
                {focusRow.branch} HRs → other branches ({num(focusRow.outgoing.students)})
              </button>
              <button onClick={() => setListTab('incoming')}
                className={`px-3 py-1.5 rounded-lg ${listTab === 'incoming' ? 'bg-white text-violet-800 shadow-xs' : 'text-slate-500'}`}>
                Other HRs → {focusRow.branch} ({num(focusRow.incoming.students)})
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student, HR, course…"
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs w-56 focus:outline-none focus:border-teal-500" />
              <button
                onClick={() => downloadCsv(`${focusRow.branch}-${listTab === 'outgoing' ? 'students-in-other-branches' : 'students-from-other-branches'}-${month}.csv`, list)}
                disabled={!list.length}
                className="px-3 py-1.5 rounded-xl bg-[#0e6977] hover:bg-[#0b5560] text-white text-xs font-bold disabled:opacity-50">
                Download CSV
              </button>
            </div>
          </div>
          <div className="overflow-x-auto border border-slate-100 rounded-xl max-h-[420px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0">
                <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-3 py-2.5">Student</th>
                  <th className="px-3 py-2.5">Course · Mode</th>
                  <th className="px-3 py-2.5">Admitted by</th>
                  <th className="px-3 py-2.5">Studying at</th>
                  <th className="px-3 py-2.5">Admission</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <div className="font-bold text-slate-900">{c.name}</div>
                      <div className="text-[10.5px] text-slate-400 font-mono">{c.studentId || '—'}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{c.course || '—'}{c.mode ? ` · ${c.mode === 'Classroom' ? 'Offline' : 'Online'}` : ''}</td>
                    <td className="px-3 py-2"><div className="font-semibold text-slate-800">{c.hrName || '—'}</div><div className="text-[10.5px] text-amber-700">{c.hrBranch}</div></td>
                    <td className="px-3 py-2 font-semibold text-violet-800">{c.studyBranch}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {fmtDate(c.admissionDate)}
                      {c.admittedThisMonth && <span className="ml-1.5 text-[9.5px] font-black px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">THIS MONTH</span>}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-700">{inr(c.paid)}</td>
                    <td className="px-3 py-2 text-right text-amber-700">{c.pending ? inr(c.pending) : '—'}</td>
                  </tr>
                ))}
                {!list.length && (
                  <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">{listLoading ? 'Loading students…' : `No cross-branch students${query ? ' match your search' : ''}.`}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function SplitCard({ tone, title, sub, b, onOpen, active }) {
  const cls = {
    teal: 'border-teal-200 bg-teal-50/40 text-[#0e6977]',
    amber: 'border-amber-200 bg-amber-50/50 text-amber-800',
    violet: 'border-violet-200 bg-violet-50/50 text-violet-800'
  }[tone];
  return (
    <div onClick={onOpen} className={`rounded-2xl border p-4 ${cls} ${onOpen ? 'cursor-pointer hover:shadow-sm' : ''} ${active ? 'ring-2 ring-offset-1 ring-current' : ''}`}>
      <div className="text-[10.5px] font-bold uppercase tracking-wider">{title}</div>
      <div className="text-2xl font-extrabold mt-1">{num(b.students)}</div>
      <div className="text-[11px] text-slate-600 mt-0.5">{sub}</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-3 text-[11px] text-slate-700">
        <span>Online <b>{num(b.online)}</b></span>
        <span>Offline <b>{num(b.offline)}</b></span>
        <span>Admissions <b>{num(b.admissions)}</b></span>
        <span>Fees <b className="text-emerald-700">{inr(b.fees)}</b></span>
        <span className="col-span-2">Pending <b className="text-amber-700">{inr(b.pending)}</b></span>
      </div>
    </div>
  );
}

function Mini({ label, value, tone }) {
  const c = tone === 'amber' ? 'text-amber-800' : tone === 'emerald' ? 'text-emerald-700' : 'text-slate-900';
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`text-lg font-extrabold mt-0.5 ${c}`}>{value}</div>
    </div>
  );
}
