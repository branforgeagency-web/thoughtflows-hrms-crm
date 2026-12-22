import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowRightLeft, CheckCircle2, Clock, Plus, Trash2, Undo2, Users } from 'lucide-react';
import { getBatchStages, getMyBatchStages, saveBatchStages, handOverBatchStage, undoBatchStage, onDataUpdate } from '../services/api';

// Batch stages: one batch, trainers one after another (Anatomy → CPT …).
// The leader plans the stages; when a stage's modules are done its trainer hands
// the whole batch over and the next trainer becomes the batch trainer.

const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const low = (s) => String(s || '').trim().toLowerCase();
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 outline-none focus:border-teal-600';
const ANATOMY_RX = /anatom|physiolog|terminolog|body system/i;
const idOf = (t) => t?.trainerId || t?.id || '';
const nameOf = (t) => t?.trainerName || t?.name || '';

export const suggestAnatomyModules = (names = []) => names.filter((n) => ANATOMY_RX.test(n));
export const newStagePlan = (names = []) => [
  { name: 'Anatomy', trainerId: '', modules: suggestAnatomyModules(names) },
  { name: 'CPT', trainerId: '', modules: [] }
];

// Edit the open stages. The first one always belongs to the batch's current trainer.
export function StagePlanEditor({ stages, onChange, trainers = [], moduleNames = [], currentTrainerName = '', completedModules = [] }) {
  const gone = new Set(completedModules.map(low));
  const free = moduleNames.filter((n) => !gone.has(low(n)));
  const patch = (i, p) => onChange(stages.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const toggle = (i, name) => onChange(stages.map((s, k) => {
    const has = (s.modules || []).some((m) => low(m) === low(name));
    if (k === i) return { ...s, modules: has ? s.modules.filter((m) => low(m) !== low(name)) : [...(s.modules || []), name] };
    return { ...s, modules: (s.modules || []).filter((m) => low(m) !== low(name)) }; // a module sits in one stage only
  }));
  const options = [...trainers].filter((t) => idOf(t) && t.active !== false).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

  return (
    <div className="space-y-3">
      {stages.map((s, i) => {
        const last = i === stages.length - 1;
        return (
          <div key={s._id || i} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-600 mb-1">{i === 0 ? 'First' : 'Then'}: what is taught</span>
                <input value={s.name} maxLength={80} onChange={(e) => patch(i, { name: e.target.value })} placeholder="e.g. Anatomy" className={inputCls} />
              </label>
              <div>
                <span className="block text-[11px] font-bold text-slate-600 mb-1">Trainer</span>
                {i === 0 ? (
                  <div className={`${inputCls} bg-slate-50 text-slate-600`}>{currentTrainerName || 'Assigned trainer of this batch'}</div>
                ) : (
                  <div className="flex gap-2">
                    <select aria-label={`Trainer for ${s.name || 'this stage'}`} value={s.trainerId} onChange={(e) => patch(i, { trainerId: e.target.value })} className={inputCls}>
                      <option value="">Select trainer…</option>
                      {s.trainerId && !options.some((t) => String(idOf(t)) === String(s.trainerId)) && <option value={s.trainerId}>{s.trainerName || s.trainerId}</option>}
                      {options.map((t) => <option key={idOf(t)} value={idOf(t)}>{nameOf(t)}{t.branchName ? ` (${t.branchName})` : ''}</option>)}
                    </select>
                    {stages.length > 2 && (
                      <button type="button" aria-label={`Remove ${s.name || 'stage'}`} onClick={() => onChange(stages.filter((_, k) => k !== i))} className="px-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                )}
              </div>
            </div>
            {last ? (
              <p className="text-[11px] text-slate-500">Takes every module not ticked in an earlier stage.</p>
            ) : free.length ? (
              <div>
                <span className="block text-[11px] font-bold text-slate-600 mb-1">Modules to finish before the handover ({(s.modules || []).length} ticked)</span>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-100 divide-y divide-slate-50">
                  {free.map((n) => (
                    <label key={n} className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-slate-700 cursor-pointer hover:bg-slate-50">
                      <input type="checkbox" className="accent-teal-600" checked={(s.modules || []).some((m) => low(m) === low(n))} onChange={() => toggle(i, n)} />
                      {n}
                    </label>
                  ))}
                </div>
                {!(s.modules || []).length && <p className="text-[11px] text-amber-700 mt-1">Nothing ticked: the trainer will confirm by hand that {s.name || 'this stage'} is finished.</p>}
              </div>
            ) : (
              <p className="text-[11px] text-amber-700">This course has no published syllabus yet, so the trainer will confirm by hand that {s.name || 'this stage'} is finished.</p>
            )}
          </div>
        );
      })}
      {stages.length < 6 && (
        <button type="button" onClick={() => onChange([...stages, { name: '', trainerId: '', modules: [] }])} className="text-[11px] font-bold text-teal-700 flex items-center gap-1 cursor-pointer">
          <Plus className="w-3.5 h-3.5" /> Add another trainer after this
        </button>
      )}
    </div>
  );
}

// One batch: the trainers in order, progress, hand over / plan / undo
export function BatchStagePanel({ batch, trainers = [], onChanged, reloadKey }) {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [handing, setHanding] = useState(false);
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(async () => {
    if (!batch) return;
    try { setData(await getBatchStages(batch)); } catch (_) { setData(null); }
  }, [batch]);
  useEffect(() => { setData(null); setDraft(null); setHanding(false); setNote(''); setConfirmed(false); setError(''); setOk(''); }, [batch]);
  useEffect(() => { load(); }, [load, reloadKey]);

  if (!data?.batchId) return null;
  const { stages, viewer, modules } = data;
  if (!stages.length && !viewer.canPlan) return null;
  const active = stages.find((s) => s._id === data.activeStageId);
  const next = stages.find((s) => s._id === data.nextStageId);
  const early = Boolean(active?.pendingModules?.length);
  const mustConfirm = Boolean(active && (!active.tracked || early));

  const run = async (fn, message) => {
    setBusy(true); setError(''); setOk('');
    try {
      const res = await fn();
      setData(res); setDraft(null); setHanding(false); setNote(''); setConfirmed(false);
      setOk(message(res));
      onChanged?.(res);
    } catch (e) {
      setError(errOf(e, 'Could not save'));
      if (e?.response?.status === 409) load();
    } finally { setBusy(false); }
  };
  const startPlan = () => {
    const open = stages.filter((s) => s.status !== 'completed').map((s) => ({ _id: s._id, name: s.name, trainerId: s.trainerId, trainerName: s.trainerName, modules: s.pickedModules }));
    // A finished plan can be extended: keep the running stage and add one after it
    setDraft(!open.length ? newStagePlan(modules.map((m) => m.name)) : open);
    setHanding(false); setError(''); setOk('');
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 text-xs text-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><ArrowRightLeft className="w-4 h-4 text-teal-700" /> Trainers for this batch, in order</h3>
        {viewer.canPlan && !draft && (
          <button type="button" onClick={startPlan} className="px-3 py-1.5 rounded-xl border border-slate-200 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">{stages.length ? 'Edit plan' : 'Plan Anatomy → CPT trainers'}</button>
        )}
      </div>

      {error && <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
      {ok && <div role="status" className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">{ok}</div>}

      {!stages.length && !draft && <p className="text-slate-500">{data.trainerName} takes the whole batch. Add a plan if another trainer continues after Anatomy.</p>}

      {!draft && stages.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-stretch gap-2">
          {stages.map((s, i) => (
            <React.Fragment key={s._id}>
              {i > 0 && <ArrowRight className="w-4 h-4 text-slate-300 self-center shrink-0 rotate-90 md:rotate-0" />}
              <div className={`flex-1 min-w-0 rounded-xl border p-3 ${s.status === 'active' ? 'border-teal-500 bg-teal-50/50' : 'border-slate-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <b className="text-slate-900 truncate">{s.name}</b>
                  <span className={`text-[10px] font-bold flex items-center gap-1 shrink-0 ${s.status === 'completed' ? 'text-emerald-700' : s.status === 'active' ? 'text-teal-700' : 'text-slate-500'}`}>
                    {s.status === 'completed' ? <><CheckCircle2 className="w-3 h-3" /> Handed over</> : s.status === 'active' ? 'Teaching now' : <><Clock className="w-3 h-3" /> Next</>}
                  </span>
                </div>
                <div className="mt-0.5 font-semibold text-slate-700 truncate">{s.trainerName}{s.branch ? ` · ${s.branch}` : ''}</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {s.tracked ? `${s.done} of ${s.total} modules done` : 'No modules linked'}
                  {s.completedAt ? ` · ${fmtDate(s.completedAt)}` : ''}
                </div>
                {s.note && <div className="mt-1 text-[11px] text-slate-600">Note: {s.note}</div>}
              </div>
            </React.Fragment>
          ))}
        </div>
      )}

      {!draft && viewer.canHandOver && next && !handing && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={early && !viewer.canPlan} onClick={() => { setHanding(true); setError(''); setOk(''); }} className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
            Hand over to {next.trainerName}
          </button>
          {early && <span className="text-amber-800">Finish {active.name} first. Pending: {active.pendingModules.join(', ')}</span>}
        </div>
      )}

      {handing && next && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3 space-y-2.5">
          <p className="text-slate-700">
            <b>{next.trainerName}</b> becomes the trainer of this batch for <b>{next.name}</b>. All its students move to {next.trainerName}'s dashboard, and it leaves {active.trainerName}'s. Save today's attendance and class remarks before handing over.
          </p>
          {data.nextTrainerClash && <p className="text-amber-800 font-semibold">{next.trainerName} already has "{data.nextTrainerClash}" at this time. Change one of the timings.</p>}
          <input aria-label="Note for the next trainer" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={`Note for ${next.trainerName} (optional), e.g. weak students, topics to revise`} className={inputCls} />
          {mustConfirm && (
            <label className="flex items-start gap-2 font-semibold text-slate-800 cursor-pointer">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-teal-600" />
              {early ? `Hand over now even though ${active.pendingModules.length} ${active.name} module(s) are pending` : `${active.name} is completed for this batch`}
            </label>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy || (mustConfirm && !confirmed)} onClick={() => run(() => handOverBatchStage(data.batchId, { stageId: active._id, note, confirmComplete: confirmed, force: early && confirmed }), (r) => `Handed over to ${r.handedOverTo}. ${r.studentsMoved} student${r.studentsMoved === 1 ? '' : 's'} moved.`)} className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold disabled:opacity-40 cursor-pointer">{busy ? 'Handing over…' : 'Confirm handover'}</button>
            <button type="button" onClick={() => setHanding(false)} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold cursor-pointer">Cancel</button>
          </div>
        </div>
      )}

      {draft && (
        <div className="space-y-3">
          <StagePlanEditor stages={draft} onChange={setDraft} trainers={trainers} moduleNames={modules.map((m) => m.name)} currentTrainerName={data.trainerName} completedModules={stages.filter((s) => s.status === 'completed').flatMap((s) => s.pickedModules)} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => run(() => saveBatchStages(data.batchId, draft), () => 'Plan saved. The next trainer has been told.')} className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold disabled:opacity-40 cursor-pointer">{busy ? 'Saving…' : 'Save plan'}</button>
            <button type="button" onClick={() => { setDraft(null); setError(''); }} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold cursor-pointer">Cancel</button>
            {stages.length > 0 && !stages.some((s) => s.status === 'completed') && (
              <button type="button" disabled={busy} onClick={() => run(() => saveBatchStages(data.batchId, []), () => `Plan removed. ${data.trainerName} takes the whole batch.`)} className="px-3 py-2 rounded-xl font-bold text-rose-700 hover:bg-rose-50 cursor-pointer">Remove plan</button>
            )}
          </div>
        </div>
      )}

      {!draft && !handing && viewer.canUndo && (
        <button type="button" disabled={busy} onClick={() => {
          const prev = stages[stages.findIndex((s) => s._id === active._id) - 1];
          if (window.confirm(`Take the handover back? ${prev.trainerName} becomes the batch trainer again for ${prev.name}.`)) run(() => undoBatchStage(data.batchId, { stageId: active._id }), (r) => `Batch returned to ${r.trainerName}.`);
        }} className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"><Undo2 className="w-3.5 h-3.5" /> Undo last handover</button>
      )}
    </div>
  );
}

// Trainer: batches that will come to me, and batches I have handed over
export function MyStageBatches() {
  const [rows, setRows] = useState({ incoming: [], handedOver: [] });
  const load = useCallback(() => { getMyBatchStages().then((r) => setRows({ incoming: r?.incoming || [], handedOver: r?.handedOver || [] })).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate((t) => { if (['batches', 'syllabus'].includes(t)) load(); }), [load]);
  const lists = useMemo(() => [
    { key: 'incoming', title: 'Coming to you next', items: rows.incoming, line: (r) => `${r.currentTrainer} is teaching ${r.currentStage}${r.total ? `: ${r.done} of ${r.total} modules done` : ''}. You take ${r.myStage}.${r.ready ? ' Ready for handover.' : ''}` },
    { key: 'handed', title: 'Batches you handed over', items: rows.handedOver, line: (r) => `You finished ${r.myStage} on ${fmtDate(r.completedAt)}. Now with ${r.currentTrainer}${r.currentStage ? ` for ${r.currentStage}` : ''}.` }
  ].filter((l) => l.items.length), [rows]);
  if (!lists.length) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {lists.map((l) => (
        <div key={l.key} className="rounded-2xl border border-slate-200 bg-white p-4 text-xs">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-2"><Users className="w-4 h-4 text-teal-700" /> {l.title}</h3>
          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {l.items.map((r) => (
              <div key={`${r.batchId}-${r.myStage}`} className="py-2">
                <div className="font-bold text-slate-800">{r.batch}</div>
                <div className="text-[11px] text-slate-500">{[r.course, r.timing, r.days, r.mode].filter(Boolean).join(' · ')}</div>
                <div className="text-[11px] text-slate-700 mt-0.5">{l.line(r)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
