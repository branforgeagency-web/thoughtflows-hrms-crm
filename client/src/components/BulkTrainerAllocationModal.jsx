import React, { useMemo, useState } from 'react';
import { X, Upload, Download, FileSpreadsheet, AlertTriangle, CheckCircle2, RefreshCw, Users, Search, UserCheck } from 'lucide-react';
import { previewBulkTrainerAllocation, commitBulkTrainerAllocation } from '../services/api';
import { readSpreadsheet, parseCsv } from './spreadsheetReader';
import { parseAllocationRows, parseClassTiming, ALLOCATION_TEMPLATE_HEADERS } from '../utils/allocationSheet';
import UndoTrainerUpload from './UndoTrainerUpload';
import { ALL_BRANCH_OPTIONS } from '../constants/branches';

/**
 * Bulk trainer allocation upload (Head of Trainer / Manager / TL).
 * Takes the training allocation sheet as-is. Every row is matched to the student
 * HR already admitted (Student ID → mobile + course → email + course; never name
 * alone) and the "BATCH ALLOCATED TO" trainer name is matched to a trainer with a
 * login. On confirm each student is allocated to that trainer's batch for
 * course + timing + days + mode/branch, so they show on that trainer's dashboard.
 */

const PREVIEW_CHUNK = 200;
const COMMIT_CHUNK = 100;

function downloadCsv(filename, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const trainerKey = (t) => (t ? (t.trainerId || `u:${t.userId}`) : '');

function rowState(r) {
  const issues = [];
  if (!r.studentRef) issues.push(r.match?.status === 'not_found' ? 'Not in HR admitted students' : 'Pick the admitted student');
  if (!r.trainerSel) issues.push(r.trainerName ? `Trainer "${r.trainerName}" ${r.trainerStatus === 'ambiguous' ? 'matches more than one trainer' : 'not found'}` : 'Choose a trainer');
  if (!parseClassTiming(r.timing)) issues.push(r.timing ? `Invalid timing "${r.timing}"` : 'No batch timing');
  if (r.mode === 'Classroom' && !r.branch) issues.push('Choose the branch');
  let state = 'ready';
  if (r.match?.status === 'not_found') state = 'missing';
  else if (issues.length) state = 'action';
  return { state, issues };
}

const Pill = ({ tone, children }) => {
  const tones = {
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-rose-50 text-rose-700 border-rose-200',
    blue: 'bg-sky-50 text-sky-700 border-sky-200',
    slate: 'bg-slate-50 text-slate-600 border-slate-200'
  };
  return <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${tones[tone] || tones.slate}`}>{children}</span>;
};

export default function BulkTrainerAllocationModal({ isOpen, onClose, onDone }) {
  const [text, setText] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [rows, setRows] = useState(null);
  const [trainers, setTrainers] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [bulkTrainer, setBulkTrainer] = useState('');
  const [results, setResults] = useState(null);

  const trainerByKey = useMemo(() => new Map(trainers.map((t) => [trainerKey(t), t])), [trainers]);

  const reset = () => {
    setRows(null); setResults(null); setError(''); setSelected(new Set()); setFilter('all'); setSearch('');
  };

  const runCheck = async (table) => {
    setError('');
    let parsed;
    try {
      parsed = parseAllocationRows(table, { year: Number(year) || new Date().getFullYear() });
    } catch (e) {
      setError(e.message);
      return;
    }
    if (!parsed.length) { setError('No student rows found under the header row.'); return; }
    setBusy(`Matching ${parsed.length} rows with HR admitted students…`);
    try {
      const matched = [];
      let dir = [];
      for (let i = 0; i < parsed.length; i += PREVIEW_CHUNK) {
        const chunk = parsed.slice(i, i + PREVIEW_CHUNK);
        const res = await previewBulkTrainerAllocation(chunk.map(({ rowNo, studentId, name, phones, email, course, trainerName, branch }) => ({ rowNo, studentId, name, phones, email, course, trainerName, branch })));
        dir = res.trainers || dir;
        matched.push(...(res.rows || []));
      }
      const byRow = new Map(matched.map((m) => [m.rowNo, m]));
      setTrainers(dir);
      const built = parsed.map((p) => {
        const m = byRow.get(p.rowNo) || {};
        const st = m.match?.student || null;
        const t = m.trainer?.trainer || null;
        return {
          ...p,
          match: m.match || { status: 'not_found' },
          studentRef: m.match?.status === 'matched' && st ? st._id : '',
          trainerStatus: m.trainer?.status || 'blank',
          trainerFuzzy: Boolean(m.trainer?.fuzzy),
          trainerCandidates: m.trainer?.candidates || [],
          trainerSel: m.trainer?.status === 'matched' && t ? trainerKey(t) : ''
        };
      });
      setRows(built);
      setSelected(new Set());
    } catch (e) {
      setError(e?.response?.data?.error || e.message || 'Could not check the sheet');
    } finally {
      setBusy('');
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setBusy('Reading file…');
      const { rows: table } = await readSpreadsheet(file);
      setBusy('');
      await runCheck(table);
    } catch (err) {
      setBusy('');
      setError(err.message);
    }
  };

  const update = (rowNo, patch) => setRows((prev) => prev.map((r) => (r.rowNo === rowNo ? { ...r, ...patch } : r)));

  const withState = useMemo(() => (rows || []).map((r) => ({ ...r, ...rowState(r) })), [rows]);
  const counts = useMemo(() => ({
    all: withState.length,
    ready: withState.filter((r) => r.state === 'ready').length,
    action: withState.filter((r) => r.state === 'action').length,
    missing: withState.filter((r) => r.state === 'missing').length
  }), [withState]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return withState.filter((r) => (filter === 'all' || r.state === filter)
      && (!q || [r.name, r.studentId, r.phone, r.course, r.timing, r.branch].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [withState, filter, search]);

  const toggle = (rowNo) => setSelected((prev) => { const n = new Set(prev); if (n.has(rowNo)) n.delete(rowNo); else n.add(rowNo); return n; });
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(r.rowNo));
  const toggleAllVisible = () => setSelected((prev) => {
    const n = new Set(prev);
    if (allVisibleSelected) visible.forEach((r) => n.delete(r.rowNo)); else visible.forEach((r) => n.add(r.rowNo));
    return n;
  });
  const applyBulkTrainer = () => {
    if (!bulkTrainer || !selected.size) return;
    setRows((prev) => prev.map((r) => (selected.has(r.rowNo) ? { ...r, trainerSel: bulkTrainer } : r)));
  };

  const readyRows = withState.filter((r) => r.state === 'ready');

  const commit = async () => {
    if (!readyRows.length) return;
    setBusy(`Allocating ${readyRows.length} students…`);
    const all = { results: [], batches: [] };
    try {
      for (let i = 0; i < readyRows.length; i += COMMIT_CHUNK) {
        const chunk = readyRows.slice(i, i + COMMIT_CHUNK).map((r) => {
          const t = trainerByKey.get(r.trainerSel);
          return {
            rowNo: r.rowNo,
            name: r.name,
            studentRef: r.studentRef,
            trainerId: t?.trainerId || '',
            trainerUserId: t?.userId || '',
            course: r.match?.student?.course || r.course,
            timing: parseClassTiming(r.timing)?.text || r.timing,
            days: r.days,
            mode: r.mode,
            branch: r.mode === 'Classroom' ? r.branch : '',
            startDate: r.startDate,
            note: r.note
          };
        });
        const res = await commitBulkTrainerAllocation(chunk);
        all.results.push(...(res.results || []));
        all.batches.push(...(res.batches || []));
      }
      setResults(all);
      onDone?.();
    } catch (e) {
      setError(e?.response?.data?.error || e.message || 'Allocation failed');
      if (all.results.length) setResults(all);
    } finally {
      setBusy('');
    }
  };

  const downloadReport = () => {
    const okByRow = new Map((results?.results || []).map((r) => [r.rowNo, r]));
    downloadCsv(`Trainer_Allocation_Result_${Date.now()}.csv`, [
      ['SHEET ROW', 'STUDENT ID (SHEET)', 'NAME', 'CONTACT', 'COURSE', 'RESULT', 'APP STUDENT ID', 'TRAINER', 'BATCH', 'REASON'],
      ...withState.map((r) => {
        const res = okByRow.get(r.rowNo);
        return [
          r.rowNo, r.studentId, r.name, r.phone, r.course,
          res ? (res.ok ? 'Allocated' : 'Failed') : (r.state === 'missing' ? 'Not in HR admitted' : 'Not sent'),
          res?.studentId || r.match?.student?.studentId || '', res?.trainerName || '', res?.batchName || '',
          res?.error || (res ? '' : r.issues.join('; ') || r.match?.reason || '')
        ];
      })
    ]);
  };

  if (!isOpen) return null;
  const okCount = results?.results.filter((r) => r.ok).length || 0;
  const failCount = results?.results.filter((r) => !r.ok).length || 0;

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
      <div className="bg-white w-full max-w-[1400px] max-h-[94vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-sky-100 bg-gradient-to-r from-sky-50 to-white">
          <div>
            <div className="flex items-center gap-2 text-sky-900">
              <FileSpreadsheet className="w-5 h-5 text-sky-600" />
              <h2 className="font-extrabold text-base sm:text-lg">Bulk Upload · Trainer Allocation</h2>
            </div>
            <p className="text-xs text-slate-600 mt-1 max-w-3xl">
              Upload the allocation sheet. Each row is matched to the student HR already admitted (Student ID, then mobile + course, then email + course), and allocated to the trainer in <b>BATCH ALLOCATED TO</b>. The student then shows on that trainer&rsquo;s dashboard. No new students are created.
            </p>
          </div>
          <button onClick={onClose} disabled={Boolean(busy)} className="p-1.5 rounded-lg hover:bg-sky-100 text-slate-600 disabled:opacity-40" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold rounded-xl px-3 py-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
            </div>
          )}
          {busy && (
            <div className="flex items-center gap-2 bg-sky-50 border border-sky-200 text-sky-800 text-xs font-bold rounded-xl px-3 py-2">
              <RefreshCw className="w-4 h-4 animate-spin" /> {busy}
            </div>
          )}

          {!rows && !results && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-xs font-bold text-slate-700">
                  Year for DOJ like &ldquo;Sep 18&rdquo;
                  <input type="number" value={year} onChange={(e) => setYear(e.target.value)} className="mt-1 w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-medium" />
                </label>
                <label className="cursor-pointer flex items-center justify-center gap-1.5 border border-sky-300 bg-sky-50 hover:bg-sky-100 rounded-lg px-3 py-2 text-xs font-bold text-sky-800 self-end">
                  <Upload className="w-4 h-4" /> Choose Excel / CSV
                  <input type="file" accept=".xlsx,.csv,.tsv,.txt" onChange={handleFile} className="hidden" disabled={Boolean(busy)} />
                </label>
                <button onClick={() => downloadCsv('Trainer_Allocation_Template.csv', [ALLOCATION_TEMPLATE_HEADERS])} className="flex items-center justify-center gap-1.5 border border-slate-300 hover:bg-slate-50 rounded-lg px-3 py-2 text-xs font-bold text-slate-800 self-end">
                  <Download className="w-4 h-4" /> Template
                </button>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={10}
                placeholder={'…or copy the rows from Google Sheets / Excel (with the header row) and paste here\nS NO\tSTUDENT ID\tNAME\tCONTACT\tCOURSE\tHR NAME\tMAIL ID\t…\tBATCH TIMINGS\tCONVERTED BATCH TIMINGS\tBATCH TYPE\tBRANCH\tMOJ\tDOJ\t…\tBATCH ALLOCATED TO'}
                className="w-full border border-slate-300 rounded-xl p-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
              <button onClick={() => runCheck(parseCsv(text))} disabled={!text.trim() || Boolean(busy)} className="flex items-center gap-1.5 bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white text-xs font-bold px-4 py-2 rounded-xl">
                <Search className="w-4 h-4" /> Check rows
              </button>
              <UndoTrainerUpload onDone={onDone} />
            </>
          )}

          {rows && !results && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {[
                  ['all', 'All rows', counts.all, 'text-slate-800 border-slate-200'],
                  ['ready', 'Ready to allocate', counts.ready, 'text-emerald-700 border-emerald-200'],
                  ['action', 'Needs action', counts.action, 'text-amber-700 border-amber-200'],
                  ['missing', 'Not in HR admitted', counts.missing, 'text-rose-700 border-rose-200']
                ].map(([k, label, n, cls]) => (
                  <button key={k} onClick={() => setFilter(k)} className={`text-left rounded-xl border px-3 py-2 bg-white ${cls} ${filter === k ? 'ring-2 ring-sky-400' : ''}`}>
                    <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">{label}</div>
                    <div className="text-2xl font-black">{n}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 bg-sky-50/60 border border-sky-100 rounded-xl px-3 py-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2 top-2.5 text-slate-400" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name / ID / mobile / timing" className="pl-7 pr-2 py-1.5 text-xs border border-slate-300 rounded-lg w-60" />
                </div>
                <span className="text-[11px] font-bold text-slate-600 ml-auto">{selected.size} selected</span>
                <select value={bulkTrainer} onChange={(e) => setBulkTrainer(e.target.value)} className="text-xs border border-slate-300 rounded-lg px-2 py-1.5 min-w-[220px]">
                  <option value="">Trainer for selected rows…</option>
                  {trainers.map((t) => <option key={trainerKey(t)} value={trainerKey(t)}>{t.name}{t.branch ? ` · ${t.branch}` : ''}</option>)}
                </select>
                <button onClick={applyBulkTrainer} disabled={!bulkTrainer || !selected.size} className="flex items-center gap-1 bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white text-xs font-bold px-3 py-1.5 rounded-lg">
                  <UserCheck className="w-3.5 h-3.5" /> Apply
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="px-2 py-2"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} /></th>
                      <th className="px-2 py-2">Row</th>
                      <th className="px-2 py-2">Sheet student</th>
                      <th className="px-2 py-2">HR admitted match</th>
                      <th className="px-2 py-2">Mode / Branch</th>
                      <th className="px-2 py-2">Days</th>
                      <th className="px-2 py-2">Timing</th>
                      <th className="px-2 py-2">Trainer</th>
                      <th className="px-2 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((r) => {
                      const st = r.match?.student;
                      const cands = r.match?.candidates || [];
                      const timingOk = Boolean(parseClassTiming(r.timing));
                      const chosenStudent = st && r.studentRef === st._id ? st : cands.find((c) => c._id === r.studentRef);
                      return (
                        <tr key={r.rowNo} className={r.state === 'missing' ? 'bg-rose-50/40' : r.state === 'action' ? 'bg-amber-50/30' : ''}>
                          <td className="px-2 py-2 align-top"><input type="checkbox" checked={selected.has(r.rowNo)} onChange={() => toggle(r.rowNo)} /></td>
                          <td className="px-2 py-2 align-top text-slate-500 font-mono">{r.rowNo}</td>
                          <td className="px-2 py-2 align-top min-w-[170px]">
                            <div className="font-bold text-slate-900">{r.name}</div>
                            <div className="text-slate-500 font-mono">{r.studentId} · {r.phone || 'no mobile'}</div>
                            <div className="text-slate-500">{r.course}{r.hrName ? ` · HR ${r.hrName}` : ''}</div>
                          </td>
                          <td className="px-2 py-2 align-top min-w-[210px]">
                            {r.match?.status === 'matched' && st && (
                              <>
                                <Pill tone="green"><CheckCircle2 className="w-3 h-3" /> {r.match.by}</Pill>
                                <div className="mt-1 font-mono font-bold text-slate-800">{st.studentId}</div>
                                <div className="text-slate-500">{st.name} · {st.course}</div>
                              </>
                            )}
                            {r.match?.status === 'review' && (
                              <>
                                <Pill tone="amber">Check: {r.match.by}</Pill>
                                <div className="text-amber-800 mt-1">{r.match.reason}</div>
                                <select value={r.studentRef} onChange={(e) => update(r.rowNo, { studentRef: e.target.value })} className="mt-1 w-full text-[11px] border border-slate-300 rounded-md px-1.5 py-1">
                                  <option value="">— Not this student / skip —</option>
                                  {cands.map((c) => <option key={c._id} value={c._id}>{c.studentId} · {c.name} · {c.phone} · {c.course}</option>)}
                                </select>
                              </>
                            )}
                            {r.match?.status === 'not_found' && (
                              <>
                                <Pill tone="red">Not in HR admitted</Pill>
                                <div className="text-rose-700 mt-1">Ask HR to admit this student first, then upload again.</div>
                              </>
                            )}
                            {chosenStudent?.trainerName && (
                              <div className="mt-1 text-sky-700">Now with {chosenStudent.trainerName}{chosenStudent.batchName ? ` · ${chosenStudent.batchName}` : ''} — will be reassigned</div>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top min-w-[150px]">
                            <select value={r.mode} onChange={(e) => update(r.rowNo, { mode: e.target.value })} className="w-full text-[11px] border border-slate-300 rounded-md px-1.5 py-1">
                              <option value="Online">Online</option>
                              <option value="Classroom">Offline (Classroom)</option>
                            </select>
                            {r.mode === 'Classroom' && (
                              <select value={r.branch} onChange={(e) => update(r.rowNo, { branch: e.target.value })} className={`mt-1 w-full text-[11px] border rounded-md px-1.5 py-1 ${r.branch ? 'border-slate-300' : 'border-rose-400'}`}>
                                <option value="">Branch…</option>
                                {ALL_BRANCH_OPTIONS.filter((b) => b.value !== 'Not Mentioned').map((b) => <option key={b.value} value={b.value}>{b.short}</option>)}
                              </select>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top">
                            <select value={r.days} onChange={(e) => update(r.rowNo, { days: e.target.value })} className="text-[11px] border border-slate-300 rounded-md px-1.5 py-1">
                              <option value="Weekdays">Weekdays</option>
                              <option value="Weekends">Weekends</option>
                            </select>
                          </td>
                          <td className="px-2 py-2 align-top">
                            <input
                              value={r.timing}
                              onChange={(e) => update(r.rowNo, { timing: e.target.value })}
                              onBlur={(e) => { const t = parseClassTiming(e.target.value); if (t) update(r.rowNo, { timing: t.text }); }}
                              placeholder="9:30AM-11:30AM"
                              className={`w-[120px] text-[11px] font-mono border rounded-md px-1.5 py-1 ${timingOk ? 'border-slate-300' : 'border-rose-400 bg-rose-50'}`}
                            />
                          </td>
                          <td className="px-2 py-2 align-top min-w-[190px]">
                            {r.trainerName && <div className="text-slate-500 mb-1">Sheet: <b>{r.trainerName}</b>{r.trainerFuzzy && r.trainerSel ? ' (closest match)' : ''}</div>}
                            {r.trainerCandidates.length > 1 && <div className="text-amber-700 mb-1">Similar names: {r.trainerCandidates.map((t) => `${t.name}${t.branch ? ` (${t.branch})` : ''}`).join(', ')} — check the pick</div>}
                            <select value={r.trainerSel} onChange={(e) => update(r.rowNo, { trainerSel: e.target.value })} className={`w-full text-[11px] border rounded-md px-1.5 py-1 ${r.trainerSel ? 'border-slate-300' : 'border-amber-400 bg-amber-50'}`}>
                              <option value="">Choose trainer…</option>
                              {r.trainerCandidates.length > 1 && (
                                <optgroup label="Matches for the sheet name">
                                  {r.trainerCandidates.map((t) => <option key={`c-${trainerKey(t)}`} value={trainerKey(t)}>{t.name}{t.branch ? ` · ${t.branch}` : ''}</option>)}
                                </optgroup>
                              )}
                              <optgroup label="All trainers">
                                {trainers.map((t) => <option key={trainerKey(t)} value={trainerKey(t)}>{t.name}{t.branch ? ` · ${t.branch}` : ''}</option>)}
                              </optgroup>
                            </select>
                          </td>
                          <td className="px-2 py-2 align-top min-w-[170px]">
                            {r.state === 'ready' && <Pill tone="green"><CheckCircle2 className="w-3 h-3" /> Ready</Pill>}
                            {r.state === 'action' && <Pill tone="amber">Needs action</Pill>}
                            {r.state === 'missing' && <Pill tone="red">Skipped</Pill>}
                            {r.issues.filter((i) => r.state !== 'missing' || !/HR admitted/.test(i)).map((i) => <div key={i} className="text-amber-800 mt-1">• {i}</div>)}
                            {r.warnings.map((w) => <div key={w} className="text-slate-500 mt-1">ⓘ {w}</div>)}
                            {r.note && <div className="text-slate-400 mt-1 italic">{r.note}</div>}
                          </td>
                        </tr>
                      );
                    })}
                    {!visible.length && (
                      <tr><td colSpan={9} className="px-3 py-6 text-center text-slate-500">No rows here.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {results && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Allocated</div>
                  <div className="text-3xl font-black text-emerald-800">{okCount}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Failed</div>
                  <div className="text-3xl font-black text-rose-800">{failCount}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Not sent (not admitted / needs action)</div>
                  <div className="text-3xl font-black text-slate-800">{counts.all - okCount - failCount}</div>
                </div>
              </div>
              {results.batches.length > 0 && (
                <div className="border border-sky-100 rounded-xl overflow-hidden">
                  <div className="bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900 flex items-center gap-1.5"><Users className="w-4 h-4" /> Trainer batches</div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {results.batches.map((b, i) => (
                        <tr key={`${b.batchName}-${i}`}>
                          <td className="px-3 py-2 font-bold text-slate-800">{b.trainerName}</td>
                          <td className="px-3 py-2 text-slate-600">{b.batchName}</td>
                          <td className="px-3 py-2">{b.created ? <Pill tone="blue">New batch</Pill> : <Pill tone="slate">Existing batch</Pill>}</td>
                          <td className="px-3 py-2 text-right font-bold">{b.added} student{b.added === 1 ? '' : 's'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {failCount > 0 && (
                <div className="border border-rose-200 rounded-xl p-3 text-xs text-rose-800 space-y-1">
                  {results.results.filter((r) => !r.ok).map((r) => <div key={r.rowNo}>Row {r.rowNo} · {r.name}: {r.error}</div>)}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
          <div className="flex gap-2">
            {(rows || results) && (
              <button onClick={reset} disabled={Boolean(busy)} className="text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 hover:bg-white disabled:opacity-40">Upload another sheet</button>
            )}
            {rows && (
              <button onClick={downloadReport} className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 hover:bg-white">
                <Download className="w-4 h-4" /> Download report
              </button>
            )}
          </div>
          {rows && !results && (
            <button onClick={commit} disabled={!readyRows.length || Boolean(busy)} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold px-4 py-2 rounded-xl">
              <UserCheck className="w-4 h-4" /> Allocate {readyRows.length} student{readyRows.length === 1 ? '' : 's'} to trainers
            </button>
          )}
          {results && (
            <button onClick={onClose} className="bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold px-4 py-2 rounded-xl">Done</button>
          )}
        </div>
      </div>
    </div>
  );
}
