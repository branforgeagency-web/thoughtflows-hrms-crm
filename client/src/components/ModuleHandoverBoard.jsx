import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, RefreshCw, Search, Undo2, CheckCircle2, Clock, UserCheck } from 'lucide-react';
import { BatchStagePanel } from './BatchStages';
import { getBatchSyllabus, assignSyllabusModules, getSyllabusHandoverOverview, onDataUpdate } from '../services/api';

// Module handover
//   A batch's syllabus is normally taught by its own trainer. When they finish, say,
//   8 of 10 modules, the Head of Trainer / Trainer Manager can hand the remaining
//   modules to a trainer from another branch. Every module then records who it is
//   assigned to, who completed it, from which branch, and the sessions taken.

const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';
const card = 'bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm';
const BranchTag = ({ children }) => (children ? <span className="px-1.5 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-bold whitespace-nowrap">📍 {children}</span> : null);

// ---------------------------------------------------------------------------
// One batch: module status, who handled what (trainer + branch), handover form
// ---------------------------------------------------------------------------
export function ModuleHandoverPanel({ batch, course, trainers = [], branches = [], onChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState([]);
  const [toTrainerId, setToTrainerId] = useState('');
  const [branch, setBranch] = useState('');
  const [note, setNote] = useState('');
  const [trainerQuery, setTrainerQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 5000); };

  const load = useCallback(async () => {
    if (!batch) return;
    setLoading(true);
    try {
      setData(await getBatchSyllabus(batch, course));
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not load the syllabus')}`);
    } finally {
      setLoading(false);
    }
  }, [batch, course]);
  useEffect(() => { setPicked([]); setToTrainerId(''); setBranch(''); setNote(''); load(); }, [load]);

  const modules = data?.modules || [];
  const owner = data?.owner || {};
  const canHandOver = Boolean(data?.viewer?.canHandOver);
  const done = modules.filter((m) => m.done).length;
  const pct = modules.length ? Math.round((done / modules.length) * 100) : 0;
  const pending = modules.filter((m) => !m.done);

  const trainerOptions = useMemo(() => {
    const q = trainerQuery.trim().toLowerCase();
    const seen = new Set();
    return trainers
      .filter((t) => (t.trainerId || t.id) && t.active !== false)
      .filter((t) => { const id = t.trainerId || t.id; if (seen.has(id)) return false; seen.add(id); return true; })
      .filter((t) => !q || `${t.trainerName || t.name} ${t.branchName || t.branch || ''}`.toLowerCase().includes(q))
      .sort((a, b) => String(a.branchName || a.branch || '').localeCompare(String(b.branchName || b.branch || '')) || String(a.trainerName || a.name).localeCompare(String(b.trainerName || b.name)));
  }, [trainers, trainerQuery]);
  const chosenTrainer = trainers.find((t) => (t.trainerId || t.id) === toTrainerId);
  const branchOptions = useMemo(() => {
    const set = new Set(branches.map((b) => b.name || b.branchName || b.branch || b).filter((x) => typeof x === 'string' && x));
    trainers.forEach((t) => { if (t.branchName || t.branch) set.add(t.branchName || t.branch); });
    return [...set].sort();
  }, [branches, trainers]);

  const togglePick = (name) => setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));
  const pickTrainer = (id) => {
    setToTrainerId(id);
    const t = trainers.find((x) => (x.trainerId || x.id) === id);
    setBranch(t?.branchName || t?.branch || '');
  };

  const submit = async (returning = false, names = picked) => {
    if (!names.length) return;
    if (!returning && !toTrainerId) { flash('Pick the trainer who will take these modules'); return; }
    setSaving(true);
    try {
      const res = await assignSyllabusModules({ batch, course: data?.course || course, modules: names, toTrainerId: returning ? '' : toTrainerId, branch: returning ? '' : branch, note: returning ? '' : note });
      setData(res);
      setPicked([]);
      setNote('');
      flash(returning
        ? `✓ ${res.changed.length} module(s) returned to ${owner.trainerName || 'the batch trainer'}`
        : `✓ ${res.changed.length} module(s) assigned to ${chosenTrainer?.trainerName || chosenTrainer?.name}${branch ? ` · ${branch}` : ''}${res.skipped?.length ? ` · skipped: ${res.skipped.join(', ')}` : ''}`);
      onChanged?.();
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not hand over the modules')}`);
    } finally {
      setSaving(false);
    }
  };

  if (!batch) return null;
  return (
    <div className="space-y-4">
      {msg && <div className="p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold">{msg}</div>}

      {/* Batch header */}
      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0">
          <h3 className="text-sm font-black text-slate-900 truncate">{batch}</h3>
          <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
            {data?.course || course}
            {owner.trainerName && <> · Batch trainer <b className="text-slate-700">{owner.trainerName}</b> <BranchTag>{owner.branch}</BranchTag></>}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-lg font-black text-teal-700 leading-none">{pct}%</div>
            <div className="text-[10px] text-slate-500 font-semibold">{done}/{modules.length} modules</div>
          </div>
          <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>

      {/* Whole-batch handover: Anatomy trainer → CPT trainer */}
      <BatchStagePanel batch={batch} trainers={trainers} reloadKey={done} onChanged={() => { load(); onChanged?.(); }} />

      {/* Trainer contribution */}
      {(data?.contributions || []).length > 0 && (
        <div className={card}>
          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide mb-3 flex items-center gap-1.5"><UserCheck className="w-4 h-4 text-teal-700" /> Trainers who handled this batch</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.contributions.map((c) => (
              <div key={`${c.trainerId}-${c.branch}`} className={`rounded-xl border p-3 text-xs ${c.isPrimary ? 'border-teal-200 bg-teal-50/40' : 'border-amber-200 bg-amber-50/40'}`}>
                <div className="flex items-center justify-between gap-2">
                  <b className="text-slate-900 truncate">{c.trainerName}</b>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${c.isPrimary ? 'bg-teal-600 text-white' : 'bg-amber-500 text-white'}`}>{c.isPrimary ? 'Batch trainer' : 'Handover trainer'}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  <BranchTag>{c.branch}</BranchTag>
                  <span>✓ {c.completed.length} completed</span>
                  {c.pending.length > 0 && <span>· ⏳ {c.pending.length} pending</span>}
                  {c.sessions > 0 && <span>· {c.sessions} session{c.sessions > 1 ? 's' : ''}</span>}
                </div>
                {c.completed.length > 0 && <div className="text-[10px] text-slate-500 mt-1 line-clamp-2">{c.completed.join(', ')}</div>}
                {c.pending.length > 0 && <div className="text-[10px] text-amber-700 mt-1 line-clamp-2">Pending: {c.pending.join(', ')}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Module list */}
        <div className={`${card} ${canHandOver ? 'xl:col-span-7' : 'xl:col-span-12'} space-y-2`}>
          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide">Modules</h4>
          {modules.length === 0 && <p className="text-xs text-slate-400 py-4 text-center">{loading ? 'Loading…' : 'No syllabus for this course yet.'}</p>}
          <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
            {modules.map((m, i) => {
              const canPick = canHandOver && !m.done;
              return (
                <label key={m.name} className={`flex items-start gap-3 px-3 py-2.5 text-xs ${canPick ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
                  {canHandOver && (
                    <input type="checkbox" disabled={!canPick} checked={picked.includes(m.name)} onChange={() => togglePick(m.name)} className="mt-0.5 w-4 h-4 accent-teal-600 disabled:opacity-30" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`font-bold ${m.done ? 'text-slate-500' : 'text-slate-900'}`}>{i + 1}. {m.name}</span>
                      {m.done
                        ? <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700"><CheckCircle2 className="w-3 h-3" /> Completed</span>
                        : <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-400"><Clock className="w-3 h-3" /> Pending</span>}
                    </div>
                    {m.done && (
                      <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                        by <b className="text-slate-700">{m.doneBy || '—'}</b> <BranchTag>{m.doneBranch}</BranchTag>
                        {m.doneAt && <span>· {fmtDate(m.doneAt)}</span>}
                        {m.sessionCount > 0 && <span>· {m.sessionCount} session{m.sessionCount > 1 ? 's' : ''}</span>}
                      </div>
                    )}
                    {m.assignedTrainerId && (
                      <div className="text-[10px] mt-0.5 flex flex-wrap items-center gap-1.5 text-amber-800">
                        <ArrowRightLeft className="w-3 h-3" /> Assigned to <b>{m.assignedTrainerName}</b> <BranchTag>{m.assignedBranch}</BranchTag>
                        <span className="text-slate-400">· {m.assignedBy} · {fmtDate(m.assignedAt)}</span>
                        {m.assignmentNote && <span className="text-slate-500">· “{m.assignmentNote}”</span>}
                      </div>
                    )}
                  </div>
                  {canHandOver && m.assignedTrainerId && !m.done && (
                    <button type="button" disabled={saving} onClick={(e) => { e.preventDefault(); submit(true, [m.name]); }} className="shrink-0 px-2 py-1 rounded-lg border border-slate-200 text-[10px] font-bold text-slate-600 hover:bg-slate-50" title={`Return to ${owner.trainerName || 'batch trainer'}`}>
                      <Undo2 className="w-3 h-3 inline" /> Return
                    </button>
                  )}
                </label>
              );
            })}
          </div>
          {canHandOver && pending.length > 0 && (
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setPicked(pending.map((m) => m.name))} className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50">Select all pending ({pending.length})</button>
              {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-50">Clear</button>}
            </div>
          )}
        </div>

        {/* Handover form */}
        {canHandOver && (
          <div className={`${card} xl:col-span-5 space-y-3`}>
            <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide flex items-center gap-1.5"><ArrowRightLeft className="w-4 h-4 text-amber-600" /> Hand over modules</h4>
            <p className="text-[11px] text-slate-500">Tick the pending modules on the left, then pick the trainer who will take them. They get this batch on their dashboard for those modules only.</p>
            <div className="text-[11px] font-bold text-slate-700">{picked.length ? `${picked.length} module${picked.length > 1 ? 's' : ''} selected` : 'No modules selected'}</div>
            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Trainer</span>
              <div className="relative mb-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input value={trainerQuery} onChange={(e) => setTrainerQuery(e.target.value)} placeholder="Search trainer or branch" className={`${inputCls} pl-8`} />
              </div>
              <select value={toTrainerId} onChange={(e) => pickTrainer(e.target.value)} className={inputCls}>
                <option value="">Select trainer…</option>
                {trainerOptions.map((t) => {
                  const id = t.trainerId || t.id;
                  return <option key={id} value={id} disabled={id === owner.trainerId}>{t.trainerName || t.name} — {t.branchName || t.branch || 'No branch'}{id === owner.trainerId ? ' (batch trainer)' : ''}</option>;
                })}
              </select>
            </div>
            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Branch the sessions are conducted from</span>
              <input list="mh-branches" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. Kochi" className={inputCls} />
              <datalist id="mh-branches">{branchOptions.map((b) => <option key={b} value={b} />)}</datalist>
              <p className="text-[10px] text-slate-400 mt-1">Defaults to the trainer's home branch — change it if they will teach from another centre.</p>
            </div>
            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Note (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Original trainer on leave from 15 Dec" className={inputCls} />
            </div>
            <button type="button" onClick={() => submit(false)} disabled={saving || !picked.length || !toTrainerId} className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-40">
              {saving ? 'Saving…' : `Assign ${picked.length || ''} module${picked.length === 1 ? '' : 's'}${chosenTrainer ? ` to ${chosenTrainer.trainerName || chosenTrainer.name}` : ''}`}
            </button>
            {picked.some((n) => modules.find((m) => m.name === n)?.assignedTrainerId) && (
              <button type="button" onClick={() => submit(true)} disabled={saving} className="w-full py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50">
                Return selected to {owner.trainerName || 'batch trainer'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Handover history */}
      {(data?.assignmentLog || []).length > 0 && (
        <div className={card}>
          <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide mb-2">Handover history</h4>
          <div className="divide-y divide-slate-100">
            {data.assignmentLog.map((l, i) => (
              <div key={i} className="py-2 text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                <span className="text-slate-400 w-28 shrink-0">{fmtDateTime(l.at)}</span>
                <b className="text-slate-800">{l.by}</b>
                {l.action === 'returned' ? 'returned' : l.action === 'batch_handover' ? 'handed over the whole batch' : l.action === 'batch_handover_undo' ? 'took back the batch' : 'assigned'}
                <span className="font-semibold text-slate-800">{(l.modules || []).join(', ')}</span>
                {l.fromTrainerName && <>from {l.fromTrainerName} <BranchTag>{l.fromBranch}</BranchTag></>}
                → <b className="text-slate-800">{l.toTrainerName}</b> <BranchTag>{l.toBranch}</BranchTag>
                {l.note && <span className="text-slate-400">· “{l.note}”</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Leaders: all batches — completion and which trainers / branches handled them
// ---------------------------------------------------------------------------
export default function ModuleHandoverBoard({ batches = [], trainers = [], branches = [] }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [onlyHandover, setOnlyHandover] = useState(false);
  const [selected, setSelected] = useState(null); // { batch, course }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getSyllabusHandoverOverview();
      setRows(Array.isArray(list) ? list : []);
    } catch (_) {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (t === 'syllabus') load(); }), [load]);

  // Batches that exist but have no syllabus record yet still need to be pickable
  const allRows = useMemo(() => {
    const key = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const map = new Map(rows.map((r) => [key(r.batch), r]));
    batches.forEach((b) => {
      const name = b.batchName || b.name;
      if (!name || map.has(key(name))) return;
      map.set(key(name), { batch: name, course: b.course || '', trainerName: b.trainerName || b.trainer || '', trainerBranch: b.branch || '', total: 0, done: 0, handedOver: 0, trainers: [] });
    });
    return [...map.values()];
  }, [rows, batches]);

  const filtered = allRows.filter((r) => {
    if (onlyHandover && !r.handedOver && !(r.trainers || []).some((t) => t.trainerId && t.trainerId !== r.trainerId)) return false;
    const hay = `${r.batch} ${r.course} ${r.trainerName} ${r.trainerBranch} ${(r.trainers || []).map((t) => `${t.trainerName} ${t.branch}`).join(' ')}`.toLowerCase();
    return !q.trim() || hay.includes(q.trim().toLowerCase());
  });
  const handoverCount = allRows.filter((r) => r.handedOver > 0).length;

  if (selected) {
    return (
      <div className="space-y-4">
        <button onClick={() => { setSelected(null); load(); }} className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50">← All batches</button>
        <ModuleHandoverPanel batch={selected.batch} course={selected.course} trainers={trainers} branches={branches} onChanged={load} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2"><ArrowRightLeft className="w-4 h-4 text-amber-600" /> Module handover & trainer records</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Batch-wise syllabus completion — which trainer completed each module and from which branch. Open a batch to hand its remaining modules to another trainer.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg">{handoverCount} batch{handoverCount === 1 ? '' : 'es'} with handovers</span>
          <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search batch, course, trainer or branch" className={`${inputCls} pl-8`} />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
          <input type="checkbox" checked={onlyHandover} onChange={(e) => setOnlyHandover(e.target.checked)} className="accent-teal-600" /> Only batches with handovers
        </label>
      </div>

      <div className={`${card} !p-0 overflow-x-auto`}>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="text-left px-4 py-2.5">Batch</th>
              <th className="text-left px-4 py-2.5">Batch trainer</th>
              <th className="text-left px-4 py-2.5">Completion</th>
              <th className="text-left px-4 py-2.5">Trainers & branches (modules)</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 && (
              <tr><td colSpan={5} className="text-center text-slate-400 py-8">{loading ? 'Loading…' : 'No batches match.'}</td></tr>
            )}
            {filtered.map((r) => {
              const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
              return (
                <tr key={r.batch} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{r.batch}</div>
                    <div className="text-[10px] text-slate-400">{r.course}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800">{r.trainerName || '—'}</div>
                    <BranchTag>{r.trainerBranch}</BranchTag>
                  </td>
                  <td className="px-4 py-3 min-w-[140px]">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-teal-600" style={{ width: `${pct}%` }} /></div>
                      <span className="font-bold text-slate-700 whitespace-nowrap">{r.done}/{r.total || '—'}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(r.trainers || []).length === 0 && <span className="text-slate-400">—</span>}
                      {(r.trainers || []).map((t) => {
                        const guest = t.trainerId && r.trainerId && t.trainerId !== r.trainerId;
                        return (
                          <span key={`${t.trainerId}-${t.branch}-${t.trainerName}`} className={`px-2 py-1 rounded-lg border text-[10px] font-semibold ${guest ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
                            {t.trainerName || 'Trainer'}{t.branch ? ` · ${t.branch}` : ''} · ✓{t.completed}{t.pending ? ` ⏳${t.pending}` : ''}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => setSelected({ batch: r.batch, course: r.course })} className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold whitespace-nowrap">Open / Hand over</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
