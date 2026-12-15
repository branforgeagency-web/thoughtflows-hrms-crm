import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Layers, Users, XCircle } from 'lucide-react';
import { getTopicPlanner, createTopicClassPlan, cancelTopicClass } from '../../services/api';
import { Card, Pill, Empty, Reload, Stat, useFlash, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';

// Topic-based allocation planner (Head of Trainer · Managers · TLs).
// Finds batches on the same course + level + next topic, starting within 1 hour,
// sharing a teaching language, up to 50 students — and combines them under one trainer.

const STATUS_TONE = { planned: 'blue', live: 'red', completed: 'green', cancelled: 'gray' };
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

function ModelCompare({ g, picked }) {
  const n = picked.length;
  const existing = picked.reduce((s, b) => s + (b.endMin - b.startMin) / 60, 0);
  const opt = Math.max(...picked.map((b) => b.endMin - b.startMin)) / 60;
  const saved = existing - opt;
  const dot = (cls) => <span className={`w-2.5 h-2.5 rounded-full ${cls}`} />;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-2xl border border-sky-100 bg-sky-50/30 p-3">
      <div>
        <div className="text-[10.5px] font-bold uppercase text-slate-500">Existing model</div>
        <div className="text-xl font-black text-slate-900">{Math.round(existing * 10) / 10} hours</div>
        <div className="text-[11px] text-slate-500">{n} trainer{n === 1 ? '' : 's'} × {Math.round(opt * 10) / 10} hours</div>
        <div className="flex gap-2 mt-2 flex-wrap">
          {picked.map((b) => (
            <div key={b.batchKey} className="flex flex-col items-center gap-1">
              <span className="px-2 py-1 rounded-lg bg-slate-500 text-white text-[10px] font-bold max-w-[80px] truncate" title={b.trainerName}>{b.trainerName || '—'}</span>
              <span className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 text-[11px] font-black flex items-center justify-center">{b.students}</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="text-[10.5px] font-bold uppercase text-slate-500">Optimised model</div>
        <div className="text-xl font-black text-[#00897b]">{Math.round(opt * 10) / 10} hours</div>
        <div className="text-[11px] text-slate-500">1 trainer × {Math.round(opt * 10) / 10} hours · {picked.reduce((s, b) => s + b.students, 0)} students</div>
        <div className="flex flex-wrap gap-1 mt-2 max-w-[220px]">{Array.from({ length: Math.min(50, picked.reduce((s, b) => s + b.students, 0)) }).map((_, i) => <React.Fragment key={i}>{dot('bg-[#00897b]')}</React.Fragment>)}</div>
        <div className="mt-2 text-[11px] text-slate-600">Trainer capacity released: <b className="text-[#00897b]">{Math.round(saved * 10) / 10} hours — {existing ? Math.round((saved / existing) * 100) : 0}%</b></div>
      </div>
    </div>
  );
}

function GroupCard({ g, date, maxStudents, onCreated, flash }) {
  const [sel, setSel] = useState(() => new Set(g.batches.map((b) => b.batchKey)));
  const [trainerId, setTrainerId] = useState(g.candidates[0]?.trainerId || '');
  const [language, setLanguage] = useState(g.languages[0] || '');
  const [busy, setBusy] = useState(false);
  const picked = g.batches.filter((b) => sel.has(b.batchKey));
  const students = picked.reduce((s, b) => s + b.students, 0);
  const cands = g.candidates.filter((c) => !language || c.languages.includes(language));
  const cand = cands.find((c) => c.trainerId === trainerId);
  const tooMany = students > maxStudents;

  const create = async () => {
    setBusy(true);
    try {
      await createTopicClassPlan({ date, topic: g.topic, batches: picked.map((b) => b.batch), trainerId, language, startMin: Math.min(...picked.map((b) => b.startMin)) });
      flash(`✓ Combined class created — ${cand?.trainerName} teaches "${g.topic}" to ${students} students`);
      onCreated();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };

  return (
    <Card
      title={<span className="flex items-center gap-2"><Layers className="w-4 h-4 text-[#00897b]" />{g.topic}</span>}
      sub={`${g.course}${g.level ? ` · ${g.level}` : ''} · ${g.time} · ${g.batches.length} batches across ${new Set(g.batches.map((b) => b.branch)).size} branch(es)`}
      right={<Pill tone="green">Save {g.hoursSaved} h ({g.savedPct}%)</Pill>}
    >
      <div className="space-y-3">
        <div className="overflow-x-auto rounded-xl border border-sky-100">
          <table className="w-full">
            <thead className="bg-sky-50"><tr>{['', 'Branch', 'Batch', 'Topic', 'Time', 'Trainer now', 'Online students'].map((h) => <th key={h} className="px-2.5 py-2 text-left text-[10.5px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {g.batches.map((b) => (
                <tr key={b.batchKey} className="border-t border-sky-50">
                  <td className="px-2.5 py-2"><input type="checkbox" className="cursor-pointer" checked={sel.has(b.batchKey)} onChange={() => setSel((s) => { const n = new Set(s); n.has(b.batchKey) ? n.delete(b.batchKey) : n.add(b.batchKey); return n; })} /></td>
                  <td className="px-2.5 py-2 text-xs font-bold text-slate-900">{b.branch || '—'}</td>
                  <td className="px-2.5 py-2 text-xs text-slate-700">{b.batch}</td>
                  <td className="px-2.5 py-2 text-xs text-slate-700">{b.topic}</td>
                  <td className="px-2.5 py-2 text-xs text-slate-700 whitespace-nowrap">{b.time}</td>
                  <td className="px-2.5 py-2 text-xs text-slate-700">{b.trainerName || '—'}</td>
                  <td className="px-2.5 py-2 text-xs font-black text-slate-900 text-right">{b.students}</td>
                </tr>
              ))}
              <tr className="border-t border-sky-100 bg-sky-50/50"><td colSpan={6} className="px-2.5 py-2 text-xs font-extrabold text-slate-900">Total selected</td><td className={`px-2.5 py-2 text-xs font-black text-right ${tooMany ? 'text-rose-600' : 'text-slate-900'}`}>{students}</td></tr>
            </tbody>
          </table>
        </div>
        {picked.length >= 2 && <ModelCompare g={g} picked={picked} />}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
          <div>
            <label className={labelCls}>Teaching language</label>
            <select className={inputCls} value={language} onChange={(e) => { setLanguage(e.target.value); setTrainerId(''); }}>
              {g.languages.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className={labelCls}>Trainer (free at this time, speaks the language, not on leave)</label>
            <select className={inputCls} value={trainerId} onChange={(e) => setTrainerId(e.target.value)}>
              <option value="">— Pick a trainer —</option>
              {cands.map((c) => <option key={c.trainerId} value={c.trainerId}>{c.trainerName}{c.branch ? ` (${c.branch})` : ''} — {c.why}</option>)}
            </select>
          </div>
        </div>
        {!cands.length && <div className="text-[11px] font-semibold text-amber-700">No trainer is free at this time in {language}. Try another language or untick a batch.</div>}
        {tooMany && <div className="text-[11px] font-semibold text-rose-700">A combined class can have at most {maxStudents} students — untick a batch.</div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">Each batch's own trainer and students are notified. Only combine batches whose students are at the same learning level.</span>
          <button type="button" disabled={busy || picked.length < 2 || !trainerId || tooMany} onClick={create}
            className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
            {busy ? 'Creating…' : `Combine ${picked.length} batches under ${cand?.trainerName || 'one trainer'}`}
          </button>
        </div>
      </div>
    </Card>
  );
}

export default function TopicAllocationPanel() {
  const [date, setDate] = useState(todayYmd());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showSingles, setShowSingles] = useState(false);
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getTopicPlanner({ date })); } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, [date]);
  useEffect(() => { load(); }, [load]);

  const cancel = async (p) => {
    const reason = window.prompt(`Cancel the combined class "${p.topic}" on ${p.date}? Each batch goes back to its own trainer.\n\nReason (optional):`, '');
    if (reason === null) return;
    try { await cancelTopicClass(p.id, reason); flash('Topic class cancelled — trainers and students notified'); load(); } catch (e) { flash(errOf(e), 'err'); }
  };

  const t = data?.totals;
  const activePlans = useMemo(() => (data?.plans || []).filter((p) => p.status !== 'cancelled'), [data]);

  return (
    <div className="space-y-4">
      {flashNode}
      <Card title="Topic-based allocation" sub="Allocate trainers by subject, topic, language, students and availability — not by batch. Batches on the same next topic, starting within 1 hour, up to 50 students, can share one trainer." right={<Reload onClick={load} loading={loading} />}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={labelCls}>Class date</label><input type="date" className={inputCls} value={date} min={todayYmd()} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setDate(todayYmd())} className="px-2.5 py-2 rounded-xl border border-sky-200 text-[11px] font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">Today</button>
            <button type="button" onClick={() => setDate(tomorrow())} className="px-2.5 py-2 rounded-xl border border-sky-200 text-[11px] font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">Tomorrow</button>
          </div>
          {data && <div className="ml-auto text-[11px] text-slate-500">{fmtDate(data.date)} · online batches only</div>}
        </div>
        {error && <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4" />{error}</div>}
      </Card>

      {t && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Online classes that day" value={t.classes} />
          <Stat label="Can be combined" value={t.combinable} tone="text-amber-600" hint="groups found" />
          <Stat label="Hours that can be freed" value={`${t.hoursSavable} h`} tone="text-[#00897b]" />
          <Stat label="Hours already freed" value={`${t.hoursSaved} h`} tone="text-emerald-700" hint={`${activePlans.length} combined class${activePlans.length === 1 ? '' : 'es'}`} />
        </div>
      )}

      {data && (data.groups.length ? (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">Classes that can be combined</h3>
          {data.groups.map((g) => <GroupCard key={`${data.date}|${g.id}`} g={g} date={data.date} maxStudents={data.rules.maxStudents} onCreated={load} flash={flash} />)}
        </div>
      ) : <Card><Empty>No batches share the same next topic within 1 hour on this date.</Empty></Card>)}

      {data && data.plans.length > 0 && (
        <Card title="Combined classes on this date" sub="Created from the planner · the assigned trainer starts them from Topic Classes">
          <div className="space-y-2">
            {data.plans.map((p) => (
              <div key={p.id} className="rounded-xl border border-sky-100 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap"><Pill tone={STATUS_TONE[p.status]}>{p.status}</Pill><span className="text-xs font-extrabold text-slate-900">{p.topic}</span><span className="text-[11px] text-slate-500">{p.time} · {p.language}</span></div>
                  <div className="text-[11px] text-slate-600 mt-1"><Users className="w-3 h-3 inline mr-1" />{p.trainerName} · {p.students} students · {p.batches.map((b) => `${b.batch} (${b.branch || '—'})`).join(', ')}</div>
                  <div className="text-[10.5px] text-slate-400 mt-0.5">Created by {p.createdBy} · saves {p.hoursSaved} h{p.cancelReason ? ` · cancelled: ${p.cancelReason}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  {p.status === 'completed' && (p.batches.every((b) => b.attendanceSaved) ? <Pill tone="green"><CheckCircle2 className="w-3 h-3" />Attendance saved</Pill> : <Pill tone="amber">Attendance pending</Pill>)}
                  {p.status === 'planned' && <button type="button" onClick={() => cancel(p)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 bg-white hover:bg-rose-50 text-xs font-bold cursor-pointer"><XCircle className="w-3.5 h-3.5" />Cancel</button>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {data && data.singles.length > 0 && (
        <Card title={`Batches taught separately (${data.singles.length})`} sub="No other batch on the same topic within 1 hour, or no syllabus set"
          right={<button type="button" onClick={() => setShowSingles((v) => !v)} className="px-3 py-1.5 rounded-xl border border-sky-200 text-xs font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">{showSingles ? 'Hide' : 'Show'}</button>}>
          {showSingles && (
            <div className="overflow-x-auto rounded-xl border border-sky-100">
              <table className="w-full">
                <thead className="bg-sky-50"><tr>{['Time', 'Batch', 'Branch', 'Next topic', 'Trainer', 'Students', 'Why'].map((h) => <th key={h} className="px-2.5 py-2 text-left text-[10.5px] font-bold uppercase tracking-wide text-slate-500">{h}</th>)}</tr></thead>
                <tbody>{data.singles.map((s) => (
                  <tr key={s.batchKey} className="border-t border-sky-50 text-xs text-slate-700">
                    <td className="px-2.5 py-2 whitespace-nowrap">{s.time}</td><td className="px-2.5 py-2 font-bold text-slate-900">{s.batch}</td><td className="px-2.5 py-2">{s.branch || '—'}</td>
                    <td className="px-2.5 py-2">{s.topic || '—'}</td><td className="px-2.5 py-2">{s.trainerName || '—'}</td><td className="px-2.5 py-2">{s.students}</td><td className="px-2.5 py-2 text-slate-500">{s.reason}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
