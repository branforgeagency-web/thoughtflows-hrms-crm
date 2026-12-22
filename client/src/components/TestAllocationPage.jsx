import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, Unlock, MinusCircle, BarChart3, Download, Loader2, Lock, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { getLevelAllocation, allocateLevelTest, getStudentSeriesReport } from '../services/api';
import { levelInfo } from './LevelAllocationModal';

// Full-page "Allocate to Students" for one Test Series test (opened from the test's
// Action menu). Students list like the WiseApp students page: show N, search, tick
// students, Allocate / Remove, and a per-student "All participated tests" report.
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const fmtDate = (d) => { if (!d) return '—'; const x = new Date(d); return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
const STATUS_LABEL = { in_course: 'In course', placed: 'Placed', on_hold: 'On hold', all: 'Active' };

function downloadCsv(name, header, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const th = 'px-3 py-3 text-left text-[13px] font-bold text-slate-800 whitespace-nowrap';
const td = 'px-3 py-3 text-[13px] text-slate-700 align-middle';
const iconBtn = (bg) => `inline-flex items-center justify-center w-9 h-8 rounded-md text-white ${bg} disabled:opacity-40`;

export default function TestAllocationPage({ testId, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState('');
  const [show, setShow] = useState('all'); // all | allocated | not_allocated | eligible
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);
  const [reportFor, setReportFor] = useState(null); // student row

  const load = async () => {
    try { setData(await getLevelAllocation(testId)); setError(''); } catch (e) { setError(errOf(e)); }
  };
  useEffect(() => { load(); }, [testId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1); }, [q, batch, show, perPage]);

  const students = data?.students || [];
  const lvl = levelInfo(data?.test?.level);
  const prev = data?.previous;
  const batches = useMemo(() => [...new Set(students.map((s) => s.batch).filter(Boolean))].sort(), [students]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return students.filter((s) => (!batch || s.batch === batch)
      && (!needle || `${s.name} ${s.studentId} ${s.phone} ${s.email}`.toLowerCase().includes(needle))
      && (show === 'all' || (show === 'allocated' && s.allocated) || (show === 'not_allocated' && !s.allocated) || (show === 'eligible' && s.eligible && !s.allocated)));
  }, [students, q, batch, show]);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);
  const counts = {
    allocated: students.filter((s) => s.allocated).length,
    eligible: students.filter((s) => s.eligible && !s.allocated).length,
    locked: students.filter((s) => !s.eligible && !s.allocated).length
  };
  const byId = useMemo(() => Object.fromEntries(students.map((s) => [s.studentId, s])), [students]);
  const pickedToAllocate = picked.filter((id) => byId[id] && byId[id].eligible && !byId[id].allocated);
  const pickedToRemove = picked.filter((id) => byId[id]?.allocated);
  const pageIds = pageRows.map((s) => s.studentId);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => picked.includes(id));

  const act = async (ids, action) => {
    if (!ids.length) return;
    if (action === 'remove' && !window.confirm(`Remove this test from ${ids.length} student(s)? They will no longer be able to start it.`)) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const r = await allocateLevelTest(testId, ids, action);
      setResult({ action, ...r });
      setPicked([]);
      await load();
    } catch (e) { setError(errOf(e)); } finally { setBusy(false); }
  };

  const noLevel = data && !data.test?.level;
  const restricted = Boolean(data?.test?.allocateOnly);
  const openToAll = async () => {
    if (!window.confirm('Open this test to every student enrolled in its package again? Students who are not in the allocated list will also see it.')) return;
    setBusy(true); setError(''); setResult(null);
    try { await allocateLevelTest(testId, [], 'open_all'); await load(); } catch (e) { setError(errOf(e)); } finally { setBusy(false); }
  };

  const exportList = () => downloadCsv(`${(data?.test?.name || 'test').replace(/[^\w-]+/g, '_')}_students.csv`,
    ['#', 'Student ID', 'Student Name', 'Email', 'Mobile', 'Batch', 'Branch', 'Trainer', 'Reg. Date', 'Allocation', 'Score'],
    rows.map((s, i) => [i + 1, s.studentId, s.name, s.email, s.phone, s.batch, s.branch, s.trainer, fmtDate(s.regDate),
      s.allocated ? 'Allocated' : s.eligible ? 'Not allocated' : 'Locked', s.result ? s.result.score : '']));

  if (reportFor) return <StudentTestsReport testId={testId} student={reportFor} onBack={() => setReportFor(null)} />;

  const statusChip = (s) => {
    if (s.allocated && s.enrolled === false) return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-900" title="Allocated, but cannot open the test until enrolled in a package that has it">Not in package</span>;
    if (s.allocated) return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-[#00a65a] text-white" title={s.allocatedBy ? `By ${s.allocatedBy}` : ''}>Allocated</span>;
    if (s.eligible) return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-700">Not allocated</span>;
    const p = s.previous;
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800" title={p?.status === 'failed' ? `Level ${prev?.level}: ${p.score} (pass ${p.passMark})` : `Level ${prev?.level} not taken`}><Lock className="w-3 h-3" />{p?.status === 'failed' ? `L${prev?.level} not passed` : `L${prev?.level} not taken`}</span>;
  };

  return (
    <div className="space-y-4 max-w-[1500px] text-slate-900">
      {/* Title */}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50" title="Back to tests"><ArrowLeft className="w-4 h-4" /></button>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-semibold text-slate-800">Allocate to Students</h2>
            {lvl && <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${lvl.tone}`}>{lvl.label}</span>}
          </div>
          <p className="text-xs text-slate-500 truncate">
            {data?.test?.name || '…'}{data?.test?.seriesName ? ` · ${data.test.seriesName}` : ''}
            {prev ? ` · Only students who passed Level ${prev.level} (${prev.levelName}) can be allocated` : ''}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <span className="text-lg text-slate-800">Students List</span>
          <button type="button" disabled={busy || !pickedToAllocate.length} onClick={() => act(pickedToAllocate, 'allocate')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-sm font-semibold disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}Allocate Selected{pickedToAllocate.length ? ` (${pickedToAllocate.length})` : ''}
          </button>
          <button type="button" disabled={busy || !pickedToRemove.length} onClick={() => act(pickedToRemove, 'remove')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#dd4b39] hover:bg-[#d73925] text-white text-sm font-semibold disabled:opacity-50">
            <MinusCircle className="w-4 h-4" />Remove Selected{pickedToRemove.length ? ` (${pickedToRemove.length})` : ''}
          </button>
          <button type="button" disabled={!rows.length} onClick={exportList}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#00a65a] hover:bg-[#008d4c] text-white text-sm font-semibold disabled:opacity-50">
            <Download className="w-4 h-4" />Export Students
          </button>
          <button type="button" onClick={load} title="Refresh" className="p-2 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"><RefreshCw className="w-4 h-4" /></button>
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, mobile, ID" className="w-full pl-9 pr-3 py-2 rounded border border-slate-300 text-sm focus:outline-none focus:border-[#3c8dbc]" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700">Show
            <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm font-normal">
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <select value={batch} onChange={(e) => setBatch(e.target.value)} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm">
            <option value="">All batches</option>
            {batches.map((b) => <option key={b}>{b}</option>)}
          </select>
          <select value={show} onChange={(e) => setShow(e.target.value)} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm">
            <option value="all">All students ({students.length})</option>
            <option value="allocated">Allocated ({counts.allocated})</option>
            <option value="not_allocated">Not allocated ({students.length - counts.allocated})</option>
            <option value="eligible">Ready to allocate ({counts.eligible})</option>
          </select>
          <div className="ml-auto flex flex-wrap gap-2 text-xs font-bold">
            <span className="px-3 py-1.5 rounded bg-[#00a65a] text-white">Allocated: {counts.allocated}</span>
            <span className="px-3 py-1.5 rounded bg-[#3c8dbc] text-white">Ready: {counts.eligible}</span>
            {prev && <span className="px-3 py-1.5 rounded bg-[#f39c12] text-white">Locked: {counts.locked}</span>}
          </div>
        </div>

        {noLevel && (
          <div className={`mx-4 mt-3 p-3 rounded text-xs border flex flex-wrap items-center gap-2 ${restricted ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
            <Lock className="w-4 h-4 shrink-0" />
            {restricted ? (
              <>
                <span className="font-semibold">Only the <b>{counts.allocated}</b> allocated student{counts.allocated === 1 ? '' : 's'} can see and take this test.</span>
                <button type="button" disabled={busy} onClick={openToAll} className="ml-auto px-3 py-1.5 rounded bg-white border border-sky-300 text-sky-800 font-bold hover:bg-sky-100 disabled:opacity-50">Open to every student</button>
              </>
            ) : (
              <span className="font-semibold">Right now every student enrolled in a package with this test can see it. Tick the students you want and click <b>Allocate Selected</b> — after that, only the allocated students will see it.</span>
            )}
          </div>
        )}
        {error && <div className="mx-4 mt-3 p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5"><AlertCircle className="w-4 h-4" />{error}</div>}
        {result && (
          <div className={`mx-4 mt-3 p-3 rounded text-xs border ${result.skipped?.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
            <div className="font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {result.action === 'remove' ? `Removed from ${result.removed} student(s).` : `Allocated to ${result.allocated} student(s)${result.alreadyAllocated ? ` · ${result.alreadyAllocated} already had it` : ''}.`}
              {result.skipped?.length ? ` ${result.skipped.length} not allocated:` : ''}
            </div>
            {result.skipped?.length > 0 && <ul className="mt-1 space-y-0.5 max-h-28 overflow-y-auto">{result.skipped.map((x) => <li key={x.studentId}>{x.name || x.studentId} — {x.reason}</li>)}</ul>}
          </div>
        )}

        {/* Table */}
        <div className="p-4 overflow-x-auto">
          <table className="w-full border border-slate-100 min-w-[1000px]">
            <thead>
              <tr className="border-b-2 border-slate-200">
                <th className={th}>#</th>
                <th className={th}><input type="checkbox" className="w-4 h-4" checked={allOnPage} disabled={!pageIds.length}
                  onChange={(e) => setPicked((list) => (e.target.checked ? [...new Set([...list, ...pageIds])] : list.filter((id) => !pageIds.includes(id))))} /></th>
                <th className={th}>Student Name</th>
                <th className={th}>Email</th>
                <th className={th}>Mobile</th>
                <th className={th}>Batch</th>
                <th className={th}>Reg. Date</th>
                <th className={th}>Status</th>
                <th className={th}>Score</th>
                <th className={th}>Action</th>
              </tr>
            </thead>
            <tbody>
              {!data && !error && (
                <tr><td colSpan={10} className="py-12 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#3c8dbc]" />Loading students…</td></tr>
              )}
              {data && !pageRows.length && (
                <tr><td colSpan={10} className="py-10 text-center text-sm text-slate-500">No students found. Students appear here once they are enrolled in a published package that has this test (Packages tab).</td></tr>
              )}
              {pageRows.map((s, i) => {
                const canAlloc = s.eligible && !s.allocated;
                return (
                  <tr key={s.studentId} className={(i % 2 ? 'bg-slate-50/70' : 'bg-white') + ' border-b border-slate-100'}>
                    <td className={`${td} font-bold`}>{(page - 1) * perPage + i + 1}</td>
                    <td className={td}><input type="checkbox" className="w-4 h-4" checked={picked.includes(s.studentId)}
                      onChange={(e) => setPicked((list) => (e.target.checked ? [...list, s.studentId] : list.filter((x) => x !== s.studentId)))} /></td>
                    <td className={td}>
                      <div className="font-medium text-slate-900">{s.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{s.studentId}{s.trainer ? <span className="font-sans"> · {s.trainer}</span> : ''}</div>
                    </td>
                    <td className={td}>{s.email || '—'}</td>
                    <td className={td}>{s.phone || '—'}</td>
                    <td className={td}>{s.batch || '—'}</td>
                    <td className={`${td} whitespace-nowrap`}>{fmtDate(s.regDate)}</td>
                    <td className={td}>{statusChip(s)}</td>
                    <td className={td}>{s.result ? <span className={`font-bold ${s.result.passed ? 'text-emerald-700' : 'text-slate-700'}`}>{s.result.score}{s.result.passed ? ' ✓' : ''}</span> : '—'}</td>
                    <td className={td}>
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setReportFor(s)} title="All participated tests" className={iconBtn('bg-[#00a65a] hover:bg-[#008d4c]')}><BarChart3 className="w-4 h-4" /></button>
                        {s.allocated ? (
                          <button type="button" disabled={busy} onClick={() => act([s.studentId], 'remove')} title="Remove allocation" className={iconBtn('bg-[#dd4b39] hover:bg-[#d73925]')}><MinusCircle className="w-4 h-4" /></button>
                        ) : (
                          <button type="button" disabled={busy || !canAlloc} onClick={() => act([s.studentId], 'allocate')}
                            title={canAlloc ? 'Allocate this test' : `Needs to pass Level ${prev?.level} first`} className={iconBtn('bg-[#00c0ef] hover:bg-[#00acd6]')}>
                            {canAlloc ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-slate-600">
              <span>Showing {(page - 1) * perPage + 1}–{Math.min(page * perPage, rows.length)} of {rows.length} students{picked.length ? ` · ${picked.length} selected` : ''}</span>
              <div className="flex items-center gap-1">
                <button type="button" disabled={page <= 1} onClick={() => setPage(1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">First</button>
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Previous</button>
                <span className="px-2">Page {page} of {pages}</span>
                <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Next</button>
                <button type="button" disabled={page >= pages} onClick={() => setPage(pages)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Last</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// "<Name>'s All Participated Tests" — every test of this course the student has submitted
function StudentTestsReport({ testId, student, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  useEffect(() => {
    let live = true;
    getStudentSeriesReport(testId, student.studentId)
      .then((d) => { if (live) setData(d); })
      .catch((e) => { if (live) setError(errOf(e)); });
    return () => { live = false; };
  }, [testId, student.studentId]);

  const rows = data?.rows || [];
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);
  const first = (student.name || '').trim().split(/\s+/)[0] || 'Student';
  const exportReport = () => downloadCsv(`${first}_participated_tests.csv`,
    ['S.No.', 'Test', 'Level', 'Correct', 'Incorrect', 'Max Score', 'Score', 'Per %', 'Submitted'],
    rows.map((r, i) => [i + 1, r.test, r.levelName, r.correct, r.incorrect ?? '', r.maxScore, r.score, r.percent, fmtDate(r.submittedAt)]));

  return (
    <div className="space-y-4 max-w-[1500px] text-slate-900">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50" title="Back to students"><ArrowLeft className="w-4 h-4" /></button>
        <div>
          <h2 className="text-2xl text-slate-800">{first}'s All Participated Tests</h2>
          <p className="text-xs text-slate-500">{student.name} · {student.studentId}{data?.seriesName ? ` · ${data.seriesName}` : ''}</p>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 p-4 bg-slate-50 border-b border-slate-200">
          <div>
            <div className="text-sm font-bold text-slate-800">Test wise Performance Summary</div>
            <button type="button" disabled={!rows.length} onClick={exportReport} className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-xs font-semibold disabled:opacity-50"><Download className="w-3.5 h-3.5" />Export Report</button>
          </div>
          <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm">
            {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div className="p-4 overflow-x-auto">
          {error && <div className="mb-3 p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
          <table className="w-full min-w-[800px]">
            <thead>
              <tr className="border-b border-slate-200">
                {['S.No.', 'Test', 'Correct', 'Incorrect', 'Max Score', 'Your Score', 'Per %', 'Submitted'].map((h) => <th key={h} className={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {!data && !error && <tr><td colSpan={8} className="py-10 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#3c8dbc]" />Loading…</td></tr>}
              {data && !rows.length && <tr><td colSpan={8} className={td}>No test found.</td></tr>}
              {pageRows.map((r, i) => {
                const passed = r.passMark != null && r.score >= r.passMark;
                return (
                  <tr key={r.testId} className="border-b border-slate-100">
                    <td className={td}>{(page - 1) * perPage + i + 1}</td>
                    <td className={td}><div className="font-medium text-slate-900">{r.test}</div>{r.levelName && <div className="text-[11px] text-sky-700 font-semibold">Level {r.level} · {r.levelName}</div>}</td>
                    <td className={`${td} text-emerald-700 font-semibold`}>{r.correct}</td>
                    <td className={`${td} text-rose-600 font-semibold`}>{r.incorrect ?? '—'}</td>
                    <td className={td}>{r.maxScore}</td>
                    <td className={`${td} font-bold`}>{r.score}{r.passMark != null && <span className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded ${passed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{passed ? 'Pass' : 'Below pass'}</span>}</td>
                    <td className={td}>{r.percent}%</td>
                    <td className={`${td} whitespace-nowrap`}>{fmtDate(r.submittedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length > perPage && (
            <div className="flex items-center justify-end gap-1 mt-3 text-xs">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Previous</button>
              <span className="px-2">Page {page} of {pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Next</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
