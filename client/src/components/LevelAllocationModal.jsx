import React, { useEffect, useMemo, useState } from 'react';
import { X, Search, Lock, CheckCircle2, AlertCircle, Users, Loader2, Unlock, MinusCircle } from 'lucide-react';
import { getLevelAllocation, allocateLevelTest } from '../services/api';

// Allocate a levelled Test Series test to students — one by one, or a whole batch.
// Level 1 Class Practice → Level 2 Exam 1 → Level 3 Exam 2: Level 2 / 3 can be given only
// to students who passed the level before (the server checks it too).
export const LEVELS = [
  { value: 1, label: 'Level 1 · Class Practice', short: 'L1', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 2, label: 'Level 2 · Exam 1', short: 'L2', tone: 'bg-sky-50 text-sky-700 border-sky-200' },
  { value: 3, label: 'Level 3 · Exam 2', short: 'L3', tone: 'bg-violet-50 text-violet-700 border-violet-200' }
];
export const levelInfo = (n) => LEVELS.find((l) => l.value === Number(n)) || null;
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';

export default function LevelAllocationModal({ testId, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState('');
  const [show, setShow] = useState('all'); // all | eligible | allocated | not_allocated
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);

  const load = async () => {
    try { setData(await getLevelAllocation(testId)); setError(''); } catch (e) { setError(errOf(e)); }
  };
  useEffect(() => { load(); }, [testId]); // eslint-disable-line react-hooks/exhaustive-deps

  const students = data?.students || [];
  const batches = useMemo(() => [...new Set(students.map((s) => s.batch).filter(Boolean))].sort(), [students]);
  const rows = students.filter((s) => (!batch || s.batch === batch)
    && (!q.trim() || `${s.name} ${s.studentId} ${s.phone}`.toLowerCase().includes(q.trim().toLowerCase()))
    && (show === 'all' || (show === 'eligible' && s.eligible && !s.allocated) || (show === 'allocated' && s.allocated) || (show === 'not_allocated' && !s.allocated)));
  const pickable = rows.filter((s) => s.eligible && !s.allocated).map((s) => s.studentId);
  const allPicked = pickable.length > 0 && pickable.every((id) => picked.includes(id));
  const lvl = levelInfo(data?.test?.level);
  const prev = data?.previous;
  const counts = {
    allocated: students.filter((s) => s.allocated).length,
    eligible: students.filter((s) => s.eligible && !s.allocated).length,
    blocked: students.filter((s) => !s.eligible && !s.allocated).length
  };

  const act = async (ids, action) => {
    if (!ids.length) return;
    if (action === 'remove' && !window.confirm(`Remove this test from ${ids.length} student(s)? They will no longer be able to start it.`)) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const r = await allocateLevelTest(testId, ids, action);
      setResult({ action, ...r });
      setPicked([]);
      await load();
      onChanged?.();
    } catch (e) { setError(errOf(e)); } finally { setBusy(false); }
  };

  const prevChip = (s) => {
    if (!s.previous) return null;
    const p = s.previous;
    if (p.status === 'passed') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700"><CheckCircle2 className="w-3 h-3" />L{prev.level} passed · {p.score}/{p.totalMarks || '?'}</span>;
    if (p.status === 'failed') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700"><AlertCircle className="w-3 h-3" />L{prev.level} not passed · {p.score} (pass {p.passMark})</span>;
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500"><Lock className="w-3 h-3" />L{prev.level} not taken</span>;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto" onClick={busy ? undefined : onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl my-8 text-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {lvl && <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${lvl.tone}`}>{lvl.label}</span>}
              <h3 className="text-base font-extrabold truncate">Allocate: {data?.test?.name || '…'}</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {data?.test?.seriesName}
              {prev ? ` · Only students who passed Level ${prev.level} (${prev.levelName}) can be allocated.` : ' · Level 1 can be allocated to any student.'}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="p-1.5 rounded-lg hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-3">
          {error && <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
          {!data && !error && <div className="py-12 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-sky-600" />Loading students…</div>}

          {data && (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-sky-50 border border-sky-100 py-2"><div className="text-xl font-extrabold text-sky-800">{counts.allocated}</div><div className="text-[11px] font-semibold text-sky-700">Allocated</div></div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-100 py-2"><div className="text-xl font-extrabold text-emerald-800">{counts.eligible}</div><div className="text-[11px] font-semibold text-emerald-700">Ready to allocate</div></div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 py-2"><div className="text-xl font-extrabold text-slate-700">{counts.blocked}</div><div className="text-[11px] font-semibold text-slate-500">{prev ? `Not passed Level ${prev.level} yet` : '—'}</div></div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, student ID or phone" className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm" />
                </div>
                <select value={batch} onChange={(e) => { setBatch(e.target.value); setPicked([]); }} className="px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white">
                  <option value="">All batches</option>
                  {batches.map((b) => <option key={b}>{b}</option>)}
                </select>
                <select value={show} onChange={(e) => setShow(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white">
                  <option value="all">All students</option>
                  <option value="eligible">Ready to allocate</option>
                  <option value="allocated">Already allocated</option>
                  <option value="not_allocated">Not allocated</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-sky-600" checked={allPicked} disabled={!pickable.length}
                    onChange={(e) => setPicked((list) => (e.target.checked ? [...new Set([...list, ...pickable])] : list.filter((id) => !pickable.includes(id))))} />
                  {batch ? `Select whole batch (${pickable.length} ready)` : `Select all ready (${pickable.length})`}
                </label>
                <span className="text-xs text-slate-500">{picked.length} selected</span>
                <button type="button" disabled={busy || !picked.length} onClick={() => act(picked, 'allocate')}
                  className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-50">
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}Allocate {picked.length || ''} student{picked.length === 1 ? '' : 's'}
                </button>
              </div>

              {result && (
                <div className={`p-3 rounded-xl text-xs border ${result.skipped?.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
                  <div className="font-bold">
                    {result.action === 'remove' ? `Removed from ${result.removed} student(s).` : `✓ Allocated to ${result.allocated} student(s)${result.alreadyAllocated ? ` · ${result.alreadyAllocated} already had it` : ''}.`}
                    {result.skipped?.length ? ` ${result.skipped.length} not allocated:` : ''}
                  </div>
                  {result.skipped?.length > 0 && (
                    <ul className="mt-1 space-y-0.5 max-h-28 overflow-y-auto">
                      {result.skipped.map((x) => <li key={x.studentId}>{x.name || x.studentId} — {x.reason}</li>)}
                    </ul>
                  )}
                </div>
              )}

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-[50vh] overflow-y-auto divide-y divide-slate-100">
                  {!rows.length && <div className="py-10 text-center text-xs text-slate-500"><Users className="w-6 h-6 mx-auto mb-1.5 text-slate-300" />No students match. Students appear here when their course matches this test's course.</div>}
                  {rows.map((s) => {
                    const canPick = s.eligible && !s.allocated;
                    return (
                      <div key={s.studentId} className={`flex items-center gap-3 px-3 py-2.5 ${s.allocated ? 'bg-sky-50/40' : ''}`}>
                        <input type="checkbox" className="w-4 h-4 accent-sky-600" disabled={!canPick} checked={picked.includes(s.studentId)}
                          title={s.allocated ? 'Already allocated' : !s.eligible ? `Needs to pass Level ${prev?.level} first` : ''}
                          onChange={(e) => setPicked((list) => (e.target.checked ? [...list, s.studentId] : list.filter((x) => x !== s.studentId)))} />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-bold truncate">{s.name} <span className="font-mono text-[11px] font-semibold text-slate-400">{s.studentId}</span></div>
                          <div className="text-[11px] text-slate-500 truncate">{[s.batch, s.branch, s.trainer && `Trainer: ${s.trainer}`].filter(Boolean).join(' · ')}</div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {prevChip(s)}
                          {s.result && <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${s.result.passed ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-800'}`}>This level: {s.result.score}{s.result.passed ? ' · passed' : ''}</span>}
                          {s.allocated ? (
                            <>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-600 text-white" title={s.allocatedBy ? `By ${s.allocatedBy}` : ''}>Allocated</span>
                              <button type="button" disabled={busy} onClick={() => act([s.studentId], 'remove')} title="Remove allocation" className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"><MinusCircle className="w-4 h-4" /></button>
                            </>
                          ) : canPick ? (
                            <button type="button" disabled={busy} onClick={() => act([s.studentId], 'allocate')} className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold">Allocate</button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500"><Lock className="w-3 h-3" />Locked</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
