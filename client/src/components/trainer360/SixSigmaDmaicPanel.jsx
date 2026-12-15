import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus, Plus, Save, X } from 'lucide-react';
import { getDmaic, saveDmaicObjectives } from '../../services/api';
import { Card, Pill, Empty, Reload, Stat, useFlash, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';
import { WasteBoard, Table, PRESETS, shiftYmd } from './OperationalWastePanel';

// Six Sigma DMAIC — Define · Measure · Analyse · Improve · Control, live from
// classes, batches, syllabus and allocations.
//   Head of Trainer → all trainers · Manager / TL → their team · trainer → own data
//   Objectives (Define) are set by the Head of Trainer and Trainer Managers.

const STEPS = [
  { id: 'D', key: 'define', label: 'Define', sub: 'Identify scheduling problems and establish academic objectives' },
  { id: 'M', key: 'measure', label: 'Measure', sub: 'Actual trainer, student, batch and utilisation data' },
  { id: 'A', key: 'analyse', label: 'Analyse', sub: 'Duplicate classes, capacity gaps and root causes' },
  { id: 'I', key: 'improve', label: 'Improve', sub: 'Intelligent allocation and coordinated learning schedules' },
  { id: 'C', key: 'control', label: 'Control', sub: 'Monitor performance continuously against the objectives' }
];

const NUM_OBJECTIVES = [
  ['minStudentsPerClass', 'Minimum students per online class', ''],
  ['maxWaitingDays', 'Max days without syllabus progress', 'days'],
  ['attendanceSavedPct', 'Attendance saved after class', '%'],
  ['utilisationPct', 'Trainer utilisation target', '%'],
  ['utilisationLowPct', 'Under-loaded below', '%'],
  ['utilisationHighPct', 'Over-loaded above', '%'],
  ['maxDuplicatePerWeek', 'Max duplicate classes / week', ''],
  ['maxUncoordinatedPerWeek', 'Max uncoordinated switches / week', ''],
  ['maxReworkPerWeek', 'Max repeated classes / week', ''],
  ['syllabusOnTrackPct', 'Batches with syllabus on track', '%'],
  ['repetitiveSharePct', 'Experienced trainer — max time on regular classes', '%']
];

const PRIORITY_TONE = { high: 'red', medium: 'amber', low: 'blue' };
const SEV_TONE = { high: 'red', medium: 'amber', low: 'blue' };
const LOAD_TONE = { under: 'amber', over: 'red', ok: 'green' };
const LOAD_LABEL = { under: 'Under-loaded', over: 'Over-loaded', ok: 'Balanced' };
const show = (v, unit = '') => (v === null || v === undefined ? '—' : `${v}${unit}`);

function Spark({ values, objective, better }) {
  const vals = values.map((v) => (v === null || v === undefined ? null : Number(v)));
  const nums = vals.filter((v) => v !== null);
  const max = Math.max(1, objective || 0, ...nums);
  const W = 160, H = 40, step = W / Math.max(1, vals.length - 1);
  const y = (v) => H - 4 - (v / max) * (H - 8);
  const pts = vals.map((v, i) => (v === null ? null : [i * step, y(v)])).filter(Boolean);
  const ok = (v) => (better === 'lower' ? v <= objective : v >= objective);
  return (
    <svg width={W} height={H} className="overflow-visible">
      <line x1="0" x2={W} y1={y(objective || 0)} y2={y(objective || 0)} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1" />
      {pts.length > 1 && <polyline fill="none" stroke="#0369a1" strokeWidth="1.8" points={pts.map((p) => p.join(',')).join(' ')} />}
      {vals.map((v, i) => (v === null ? null : <circle key={i} cx={i * step} cy={y(v)} r="2.8" fill={ok(v) ? '#059669' : '#e11d48'} />))}
    </svg>
  );
}

export default function SixSigmaDmaicPanel({ isLeader = false }) {
  const [step, setStep] = useState('define');
  const [to, setTo] = useState(todayYmd());
  const [from, setFrom] = useState(shiftYmd(todayYmd(), -29));
  const [trainerId, setTrainerId] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [improveFilter, setImproveFilter] = useState('all');
  const [flash, flashNode] = useFlash();

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getDmaic({ from, to, ...(trainerId !== 'all' ? { trainerId } : {}) })); } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, [from, to, trainerId]);
  useEffect(() => { load(); }, [load]);

  const obj = data?.define?.objectives;
  const wasteData = useMemo(() => (data ? { summary: data.analyse.summary, wastes: data.analyse.wastes, rules: { waitDays: obj?.maxWaitingDays } } : null), [data, obj]);
  const showTrainerPick = isLeader && (data?.trainers || []).length > 1;
  const stepInfo = STEPS.find((s) => s.key === step);

  const saveObjectives = async () => {
    setSaving(true);
    try {
      await saveDmaicObjectives({ ...edit, academicObjectives: (edit.academicObjectives || []).filter((x) => String(x).trim()) });
      setEdit(null); flash('✓ Objectives saved — every dashboard now measures against them'); load();
    } catch (e) { flash(errOf(e), 'err'); } finally { setSaving(false); }
  };

  // ---------------------------------------------------------------- Define
  const renderDefine = () => {
    const problems = data.define.problems;
    return (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title="Scheduling & academic problems found" sub="Detected automatically for the selected period — open Analyse for the full list">
          {problems.length ? (
            <ul className="space-y-2">
              {problems.map((p) => (
                <li key={p.key} className="flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50/40 px-3 py-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
                  <div><div className="text-xs font-extrabold text-slate-900">{p.waste}</div><div className="text-[11.5px] text-slate-600">{p.statement}</div></div>
                </li>
              ))}
            </ul>
          ) : <Empty>No scheduling or academic problems found in this period.</Empty>}
        </Card>
        <Card
          title="Academic objectives"
          sub={obj?._updatedBy ? `Set by ${obj._updatedBy}${obj._updatedAt ? ` · ${fmtDate(String(obj._updatedAt).slice(0, 10))}` : ''}` : 'Default objectives — the Head of Trainer or a Manager can change them'}
          right={data.canEditObjectives && !edit && (
            <button type="button" onClick={() => setEdit({ ...obj, academicObjectives: [...(obj.academicObjectives || [])] })}
              className="px-3 py-1.5 rounded-xl border border-sky-200 text-xs font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">Edit objectives</button>
          )}
        >
          {!edit ? (
            <div className="space-y-3">
              <ul className="space-y-1.5">
                {(obj.academicObjectives || []).map((o, i) => (
                  <li key={i} className="flex gap-2 text-xs text-slate-800"><span className="w-5 h-5 rounded-md bg-[#00897b] text-white text-[10px] font-black flex items-center justify-center shrink-0">{i + 1}</span>{o}</li>
                ))}
              </ul>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {NUM_OBJECTIVES.map(([k, label, unit]) => (
                  <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-sky-50/60 border border-sky-100 px-2.5 py-1.5">
                    <span className="text-[11px] text-slate-600">{label}</span><span className="text-xs font-black text-sky-800">{obj[k]}{unit === '%' ? '%' : unit ? ` ${unit}` : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className={labelCls}>Academic objectives</label>
                {edit.academicObjectives.map((o, i) => (
                  <div key={i} className="flex gap-1.5">
                    <input className={inputCls} value={o} maxLength={200} onChange={(e) => setEdit((p) => ({ ...p, academicObjectives: p.academicObjectives.map((x, j) => (j === i ? e.target.value : x)) }))} />
                    <button type="button" onClick={() => setEdit((p) => ({ ...p, academicObjectives: p.academicObjectives.filter((_, j) => j !== i) }))} className="px-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                {edit.academicObjectives.length < 15 && (
                  <button type="button" onClick={() => setEdit((p) => ({ ...p, academicObjectives: [...p.academicObjectives, ''] }))} className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 cursor-pointer"><Plus className="w-3.5 h-3.5" />Add objective</button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {NUM_OBJECTIVES.map(([k, label, unit]) => (
                  <div key={k}>
                    <label className={labelCls}>{label}{unit ? ` (${unit})` : ''}</label>
                    <input type="number" className={inputCls} value={edit[k]} onChange={(e) => setEdit((p) => ({ ...p, [k]: e.target.value }))} />
                  </div>
                ))}
              </div>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setEdit(null)} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 bg-white hover:bg-slate-50 cursor-pointer">Cancel</button>
                <button type="button" disabled={saving} onClick={saveObjectives} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"><Save className="w-3.5 h-3.5" />{saving ? 'Saving…' : 'Save objectives'}</button>
              </div>
            </div>
          )}
        </Card>
      </div>
    );
  };

  // ---------------------------------------------------------------- Measure
  const renderMeasure = () => {
    const k = data.measure.kpis;
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Trainers" value={k.trainers} hint={`${k.activeBatches} active batches`} />
          <Stat label="Students" value={k.students} tone="text-[#00897b]" hint={`${k.onlineBatches} online · ${k.classroomBatches} classroom batches`} />
          <Stat label="Classes" value={k.liveClasses + k.classroomSessions} tone="text-violet-700" hint={`${k.liveClasses} online · ${k.classroomSessions} classroom · ${k.classHours} h`} />
          <Stat label="Utilisation" value={show(k.utilisationPct, '%')} tone={k.utilisationPct >= obj.utilisationPct ? 'text-emerald-700' : 'text-amber-600'} hint={`vs ${k.hoursTarget} h / month target (${k.targetForRange} h for ${k.days} days)`} />
          <Stat label="Avg students / online class" value={show(k.avgStudentsPerOnlineClass)} tone={k.avgStudentsPerOnlineClass >= obj.minStudentsPerClass ? 'text-emerald-700' : 'text-rose-600'} hint={`objective ≥ ${obj.minStudentsPerClass}`} />
          <Stat label="Attendance saved" value={show(k.attendanceSavedPct, '%')} tone={k.attendanceSavedPct >= obj.attendanceSavedPct ? 'text-emerald-700' : 'text-rose-600'} hint={`objective ≥ ${obj.attendanceSavedPct}%`} />
          <Stat label="Batch fill" value={show(k.avgBatchFillPct, '%')} tone="text-sky-800" hint="students vs batch capacity" />
          <Stat label="Syllabus on track" value={show(k.syllabusOnTrackPct, '%')} tone={k.syllabusOnTrackPct >= obj.syllabusOnTrackPct ? 'text-emerald-700' : 'text-rose-600'} hint={`objective ≥ ${obj.syllabusOnTrackPct}%`} />
        </div>
        <Card title="Trainer utilisation" sub={`Class hours vs the ${k.hoursTarget} h monthly target, pro-rated to ${k.days} days · demos and mock interviews shown separately`}>
          <Table empty="No trainers in this view."
            head={['Trainer', 'Batches', 'Students', 'Online h', 'Classroom', 'Class h', 'Demo h', 'Mock h', 'Utilisation', 'Load']}
            rows={data.measure.trainers.map((t) => [<span><b>{t.trainerName}</b>{t.branch && <div className="text-[10.5px] text-slate-500">{t.branch}{t.course ? ` · ${t.course}` : ''}</div>}</span>,
              t.activeBatches, t.students, t.onlineHours, t.classroomSessions, t.classHours, t.demoHours, t.mockHours,
              <div className="min-w-[90px]"><div className="text-xs font-bold">{show(t.utilisationPct, '%')}</div><div className="h-1.5 rounded-full bg-slate-100 mt-1"><div className={`h-1.5 rounded-full ${t.loadBand === 'over' ? 'bg-rose-500' : t.loadBand === 'under' ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, t.utilisationPct || 0)}%` }} /></div></div>,
              t.loadBand ? <Pill tone={LOAD_TONE[t.loadBand]}>{LOAD_LABEL[t.loadBand]}</Pill> : '—'])} />
        </Card>
        <Card title="Batch fill" sub="Active students per batch vs its capacity (30 when no maximum is set) — least filled first">
          <Table empty="No active batches."
            head={['Batch', 'Mode', 'Time', 'Trainer', 'Students', 'Fill']}
            rows={data.measure.batchFill.map((b) => [<span><b>{b.batch}</b><div className="text-[10.5px] text-slate-500">{[b.course, b.branch].filter(Boolean).join(' · ')}</div></span>,
              b.mode, b.scheduledTime || '—', b.trainerName, `${b.students} / ${b.capacity}`,
              <Pill tone={b.students < obj.minStudentsPerClass ? 'red' : b.fillPct < 40 ? 'amber' : 'green'}>{show(b.fillPct, '%')}</Pill>])} />
        </Card>
      </div>
    );
  };

  // ---------------------------------------------------------------- Analyse
  const renderAnalyse = () => (
    <div className="space-y-4">
      <Card title="Root causes" sub="Why the waste is happening — worked out from the patterns in the data">
        {data.analyse.rootCauses.length ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {data.analyse.rootCauses.map((c, i) => (
              <div key={i} className="rounded-xl border border-sky-100 p-3 bg-white">
                <div className="flex items-center gap-2 mb-1"><Pill tone={SEV_TONE[c.severity]}>{c.severity}</Pill><span className="text-xs font-extrabold text-slate-900">{c.waste}</span></div>
                <div className="text-xs text-slate-800 font-semibold">{c.cause}</div>
                <div className="text-[11px] text-slate-500 mt-1">{c.evidence}</div>
              </div>
            ))}
          </div>
        ) : <Empty>No root causes — no waste found in this period.</Empty>}
      </Card>
      <Card title="Capacity gaps" sub="Batches of the same course in the same time slot (online) or branch + slot (classroom)">
        <Table empty="No active batches."
          head={['Course', 'Mode', 'Slot', 'Batches', 'Needed', 'Students', 'Fill', 'Trainers', 'Status']}
          rows={data.analyse.capacity.map((c) => [<b>{c.course}</b>, c.mode, c.slot, c.batchCount, c.batchesNeeded, `${c.students} / ${c.capacity}`, show(c.fillPct, '%'),
            c.trainers.join(', '), <Pill tone={c.status === 'surplus' ? 'amber' : c.status === 'shortage' ? 'red' : 'green'}>{c.status === 'surplus' ? 'Too many batches' : c.status === 'shortage' ? 'Over capacity' : 'OK'}</Pill>])} />
      </Card>
      <div>
        <h3 className="text-sm font-extrabold text-slate-900 mb-2">Operational waste — click a card for the full list</h3>
        <WasteBoard data={wasteData} loading={loading} />
      </div>
    </div>
  );

  // ---------------------------------------------------------------- Improve
  const renderImprove = () => {
    const all = data.improve.suggestions;
    const list = improveFilter === 'all' ? all : all.filter((s) => s.priority === improveFilter);
    return (
      <Card title="Intelligent allocation & coordinated schedules" sub="Suggested changes, worked out from load, course expertise, free slots and batch size — review and apply them from Batches, Module Handover or Allocation"
        right={<div className="flex gap-1">{['all', 'high', 'medium', 'low'].map((p) => (
          <button key={p} type="button" onClick={() => setImproveFilter(p)} className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold capitalize cursor-pointer ${improveFilter === p ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-sky-800 border-sky-200 hover:bg-sky-50'}`}>{p}{p === 'all' ? ` (${all.length})` : ` (${all.filter((s) => s.priority === p).length})`}</button>
        ))}</div>}>
        {list.length ? (
          <div className="space-y-2">
            {list.map((s, i) => (
              <div key={i} className="rounded-xl border border-sky-100 p-3 bg-white hover:bg-sky-50/40">
                <div className="flex flex-wrap items-center gap-2"><Pill tone={PRIORITY_TONE[s.priority]}>{s.priority}</Pill><Pill tone="violet">{s.waste}</Pill><span className="text-xs font-extrabold text-slate-900">{s.title}</span></div>
                <div className="text-xs text-slate-700 mt-1">{s.detail}</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px]">
                  <span className="font-bold text-emerald-700">{s.impact}</span>
                  {s.batches?.length > 0 && <span className="text-slate-500">Batches: {s.batches.join(', ')}</span>}
                  {s.trainers?.length > 0 && <span className="text-slate-500">Trainers: {s.trainers.join(', ')}</span>}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>No improvements needed{improveFilter !== 'all' ? ` at ${improveFilter} priority` : ''} — allocation and schedules look coordinated.</Empty>}
      </Card>
    );
  };

  // ---------------------------------------------------------------- Control
  const renderControl = () => {
    const { metrics, weeks } = data.control;
    const met = metrics.filter((m) => m.meets === true).length;
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Objectives met this week" value={`${met}/${metrics.length}`} tone={met === metrics.length ? 'text-emerald-700' : 'text-amber-600'} hint={`week ending ${fmtDate(weeks[weeks.length - 1]?.to)}`} />
          <Stat label="Improving" value={metrics.filter((m) => m.trend === 'better').length} tone="text-emerald-700" hint="vs the previous week" />
          <Stat label="Getting worse" value={metrics.filter((m) => m.trend === 'worse').length} tone="text-rose-600" hint="vs the previous week" />
          <Stat label="Classes this week" value={weeks[weeks.length - 1]?.classes ?? 0} hint={`${weeks.length}-week trend below`} />
        </div>
        <Card title="Control chart — last 8 weeks" sub="Each dot is one week · green meets the objective, red misses it · dashed line = objective">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-sky-50"><tr>{['Metric', 'Objective', 'This week', 'Last week', 'Trend', '8-week chart', 'Weeks met'].map((h) => <th key={h} className="px-2.5 py-2 text-left text-[10.5px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>
                {metrics.map((m) => (
                  <tr key={m.key} className="border-t border-sky-50">
                    <td className="px-2.5 py-2 text-xs font-bold text-slate-900">{m.label}</td>
                    <td className="px-2.5 py-2 text-xs text-slate-600">{m.better === 'lower' ? '≤' : '≥'} {m.objective}{m.unit || ''}</td>
                    <td className="px-2.5 py-2"><Pill tone={m.meets === null ? 'gray' : m.meets ? 'green' : 'red'}>{show(m.current, m.unit || '')}</Pill></td>
                    <td className="px-2.5 py-2 text-xs text-slate-600">{show(m.previous, m.unit || '')}</td>
                    <td className="px-2.5 py-2">{m.trend === 'better' ? <ArrowUpRight className="w-4 h-4 text-emerald-600" /> : m.trend === 'worse' ? <ArrowDownRight className="w-4 h-4 text-rose-600" /> : <Minus className="w-4 h-4 text-slate-400" />}</td>
                    <td className="px-2.5 py-2"><Spark values={m.values} objective={m.objective} better={m.better} /></td>
                    <td className="px-2.5 py-2 text-xs font-bold text-slate-700">{m.weeksMet}/{m.values.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Weekly figures">
          <Table empty="No data."
            head={['Week', 'Classes', 'Duplicates', 'Uncoordinated', 'Repeats', 'Attendance saved', 'Avg students', 'Utilisation', 'Small-class h']}
            rows={[...weeks].reverse().map((w) => [`${fmtDate(w.from)} – ${fmtDate(w.to)}`, w.classes, w.duplication, w.uncoordinated, w.rework, show(w.attendanceSavedPct, '%'), show(w.avgStudentsPerClass), show(w.utilisationPct, '%'), w.smallClassHours])} />
        </Card>
      </div>
    );
  };

  const RENDER = { define: renderDefine, measure: renderMeasure, analyse: renderAnalyse, improve: renderImprove, control: renderControl };

  return (
    <div className="space-y-4">
      {flashNode}
      <Card
        title="Six Sigma · DMAIC"
        sub={isLeader ? 'Define, measure, analyse, improve and control the academic schedule — live from real classes, batches, syllabus and allocations' : 'DMAIC view of your own classes and batches'}
        right={<Reload onClick={load} loading={loading} />}
      >
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={labelCls}>From</label><input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label className={labelCls}>To</label><input type="date" className={inputCls} value={to} min={from} max={todayYmd()} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="flex gap-1.5">
            {PRESETS.map(([l, d]) => (
              <button key={l} type="button" onClick={() => { const t = todayYmd(); setTo(t); setFrom(shiftYmd(t, -d)); }}
                className="px-2.5 py-2 rounded-xl border border-sky-200 text-[11px] font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">{l}</button>
            ))}
          </div>
          {showTrainerPick && (
            <div className="min-w-[200px]">
              <label className={labelCls}>Trainer</label>
              <select className={inputCls} value={trainerId} onChange={(e) => setTrainerId(e.target.value)}>
                <option value="all">All trainers ({data.trainers.length})</option>
                {data.trainers.map((t) => <option key={t.trainerId} value={t.trainerId}>{t.trainerName}{t.branch ? ` · ${t.branch}` : ''}</option>)}
              </select>
            </div>
          )}
        </div>
        {error && <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4" />{error}</div>}
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {STEPS.map((s) => {
          const on = step === s.key;
          return (
            <button key={s.key} type="button" onClick={() => setStep(s.key)}
              className={`flex items-start gap-2.5 text-left rounded-2xl border p-3 cursor-pointer transition-all ${on ? 'border-[#00897b] bg-teal-50/60 ring-2 ring-[#00897b]/15' : 'border-sky-100 bg-white hover:border-sky-300'}`}>
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-base font-black shrink-0 ${on ? 'bg-[#00897b] text-white' : 'bg-teal-50 text-[#00897b]'}`}>{s.id}</span>
              <span><span className="block text-sm font-extrabold text-slate-900">{s.label}</span><span className="block text-[10.5px] text-slate-500 leading-snug">{s.sub}</span></span>
            </button>
          );
        })}
      </div>

      <div>
        <div className="mb-2"><h2 className="text-base font-extrabold text-slate-900">{stepInfo.label}</h2><p className="text-[11px] text-slate-500">{stepInfo.sub}</p></div>
        {data && obj ? RENDER[step]() : <Card><Empty>{loading ? 'Collecting trainer, student, batch and utilisation data…' : 'No data'}</Empty></Card>}
      </div>
    </div>
  );
}
