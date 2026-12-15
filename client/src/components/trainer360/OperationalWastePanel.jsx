import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Hourglass, Users, RotateCcw, ClipboardList, CalendarX, Award, AlertTriangle } from 'lucide-react';
import { getOperationalWaste } from '../../services/api';
import { Card, Pill, Empty, Reload, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';

// Operational Waste (Lean Six Sigma) — the 7 wastes of the academic model,
// detected live from classes, batches, syllabus and allocations.
//   Head of Trainer → all trainers · Manager / TL → their team · trainer → own data

const WASTES = [
  { key: 'duplication', label: 'Duplication', example: 'Multiple trainers teaching the same topic simultaneously', icon: Copy },
  { key: 'waiting', label: 'Waiting', example: 'Students waiting for pending syllabus topics', icon: Hourglass },
  { key: 'underutilisation', label: 'Underutilisation', example: 'Online classes for very small batches (fewer than 3 students)', icon: Users },
  { key: 'rework', label: 'Rework', example: 'Repeating classes because of missed sessions', icon: RotateCcw },
  { key: 'excessProcessing', label: 'Excess processing', example: 'Manual allocation, reporting and repeated follow-ups', icon: ClipboardList },
  { key: 'schedulingConflicts', label: 'Scheduling conflicts', example: 'Offline classes switching to online without coordinated allocation', icon: CalendarX },
  { key: 'unusedTalent', label: 'Unused talent', example: 'Experienced trainers spending most of their time on repetitive teaching', icon: Award }
];

export const shiftYmd = (ymd, days) => { const d = new Date(`${ymd}T00:00:00`); d.setDate(d.getDate() + days); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const PRESETS = [['7 days', 6], ['30 days', 29], ['90 days', 89]];
const th = 'px-2.5 py-2 text-left text-[10.5px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap';
const td = 'px-2.5 py-2 text-xs text-slate-800 align-top';

export function Table({ head, rows, empty }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto rounded-xl border border-sky-100">
      <table className="w-full">
        <thead className="bg-sky-50"><tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((cells, i) => (
          <tr key={i} className="border-t border-sky-50 hover:bg-sky-50/40">{cells.map((c, j) => <td key={j} className={td}>{c}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function WasteBoard({ data, loading }) {
  const [open, setOpen] = useState('duplication');
  const [excessTab, setExcessTab] = useState('attendance');
  const summary = useMemo(() => new Map((data?.summary || []).map((s) => [s.key, s])), [data]);
  const w = data?.wastes;
  const active = WASTES.find((x) => x.key === open);

  const detail = () => {
    if (!w) return null;
    switch (open) {
      case 'duplication':
        return <Table empty="No overlapping classes on the same topic in this period."
          head={['Date', 'Mode', 'Course · Topic', 'Time', 'Trainers', 'Batches', 'Students']}
          rows={w.duplication.map((d) => [fmtDate(d.date), <Pill tone={d.mode === 'Online' ? 'blue' : 'violet'}>{d.mode}</Pill>,
            <span><b>{d.topic}</b>{d.course && <span className="text-slate-500"> · {d.course}</span>}{d.branch && <span className="text-slate-500"> · {d.branch}</span>}</span>,
            d.time, d.trainers.join(', '), d.batches.join(', '), d.students])} />;
      case 'waiting':
        return <Table empty={`No active batch has gone ${data.rules?.waitDays || 7}+ days without syllabus progress.`}
          head={['Batch', 'Trainer', 'Students', 'Pending', 'Next module', 'Last progress', 'Why']}
          rows={w.waiting.map((r) => [<span><b>{r.batch}</b><div className="text-[10.5px] text-slate-500">{[r.course, r.branch].filter(Boolean).join(' · ')}</div></span>,
            r.trainerName, r.students, `${r.pendingModules} of ${r.totalModules}`, r.nextModule || '—',
            r.lastProgress ? `${fmtDate(r.lastProgress)} (${r.idleDays} days ago)` : 'Never', <span className="text-rose-700 font-semibold">{r.reason}</span>])} />;
      case 'underutilisation':
        return <Table empty="No online class ran with fewer than 3 students."
          head={['Batch', 'Trainer', 'Enrolled', 'Small classes', 'Class hours', 'Avg joined']}
          rows={w.underutilisation.map((r) => [<span><b>{r.batch}</b><div className="text-[10.5px] text-slate-500">{r.course}</div></span>,
            r.trainerName, <Pill tone={r.enrolled < 3 ? 'red' : 'gray'}>{r.enrolled}</Pill>, r.classes || 'Not started', r.hours, r.avgJoined ?? '—'])} />;
      case 'rework':
        return <Table empty="No module was taught twice for the same batch."
          head={['Batch', 'Module / topic', 'Times taught', 'Dates', 'Trainers']}
          rows={w.rework.map((r) => [<span><b>{r.batch}</b><div className="text-[10.5px] text-slate-500">{r.course}</div></span>,
            <span>{r.module}{r.note && <div className="text-[10.5px] text-amber-700">{r.note}</div>}</span>,
            <Pill tone="amber">{r.timesTaught}× ({r.extraClasses} extra)</Pill>, r.dates.map(fmtDate).join(', '), r.trainers.join(', ') || '—'])} />;
      case 'excessProcessing': {
        const x = w.excessProcessing;
        const tabs = { attendance: x.pendingAttendance, reminders: x.reminders, manual_syllabus: x.manualSyllabus, manual_covers: x.covers };
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
              {x.items.map((it) => (
                <button key={it.key} type="button" onClick={() => setExcessTab(it.key)}
                  className={`text-left rounded-xl border p-3 cursor-pointer transition-colors ${excessTab === it.key ? 'border-sky-500 bg-sky-50' : 'border-sky-100 bg-white hover:bg-sky-50/50'}`}>
                  <div className="text-xl font-black text-sky-800">{it.count}</div>
                  <div className="text-[11px] text-slate-600 font-semibold">{it.label}</div>
                </button>
              ))}
            </div>
            {excessTab === 'attendance' && <Table empty="Every ended class has its attendance saved." head={['Date', 'Batch', 'Trainer', 'Topic']} rows={tabs.attendance.map((r) => [fmtDate(r.date), r.batch, r.trainerName, r.topic || '—'])} />}
            {excessTab === 'reminders' && <Table empty="No late-start reminders were needed." head={['Date', 'Trainer', 'Sent by', 'Reminder']} rows={tabs.reminders.map((r) => [fmtDate(r.date), r.trainerName, r.by || '—', r.title])} />}
            {excessTab === 'manual_syllabus' && <Table empty="No modules were ticked by hand." head={['Date', 'Batch', 'Module', 'Trainer']} rows={tabs.manual_syllabus.map((r) => [fmtDate(r.date), r.batch, r.module, r.trainerName])} />}
            {excessTab === 'manual_covers' && <Table empty="No classes were re-allocated by hand." head={['Date', 'Batch', 'From', 'To', 'Allocated by']} rows={tabs.manual_covers.map((r) => [fmtDate(r.date), r.batch, r.from, r.to, r.by || '—'])} />}
          </div>
        );
      }
      case 'schedulingConflicts':
        return <Table empty="No offline class was switched online and no trainer was double-booked."
          head={['Date', 'Time', 'Batch', 'Scheduled trainer', 'Ran by', 'Status']}
          rows={w.schedulingConflicts.map((r) => [fmtDate(r.date), r.time, <span><b>{r.batch}</b>{r.branch && <div className="text-[10.5px] text-slate-500">{r.branch}</div>}</span>,
            r.scheduledTrainer, r.ranBy,
            <span><Pill tone={r.coordinated ? 'green' : 'red'}>{r.type === 'double_booked' ? 'Double-booked' : r.coordinated ? 'Coordinated' : 'Not coordinated'}</Pill><div className="text-[10.5px] text-slate-500 mt-0.5">{r.detail}</div></span>])} />;
      case 'unusedTalent':
        return <Table empty="No experienced trainer spent 85%+ of their time on regular classes (trainers marked Experienced / Senior in their profile are checked)."
          head={['Trainer', 'Experience', 'Class hours', 'Demo hours', 'Mock interview hours', 'Time on regular classes']}
          rows={w.unusedTalent.map((r) => [<span><b>{r.trainerName}</b>{r.branch && <div className="text-[10.5px] text-slate-500">{r.branch}</div>}</span>,
            r.experience || '—', r.classHours, r.demoHours, r.mockHours, <Pill tone="amber">{r.repetitiveShare}%</Pill>])} />;
      default: return null;
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {WASTES.map(({ key, label, example, icon: Icon }) => {
          const s = summary.get(key);
          const n = s?.count ?? 0;
          const on = open === key;
          return (
            <button key={key} type="button" onClick={() => setOpen(key)}
              className={`text-left rounded-2xl border p-4 shadow-sm transition-all cursor-pointer ${on ? 'border-sky-500 ring-2 ring-sky-500/20 bg-sky-50/60' : 'border-sky-100 bg-white hover:border-sky-300'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${n ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}><Icon className="w-4 h-4" /></span>
                <span className={`text-2xl font-black ${n ? 'text-rose-600' : 'text-emerald-600'}`}>{data ? n : '…'}</span>
              </div>
              <div className="mt-2 text-sm font-extrabold text-slate-900">{label}</div>
              <div className="text-[11px] text-slate-500 leading-snug">{example}</div>
              {s?.impact && <div className={`mt-2 text-[11px] font-semibold ${n ? 'text-rose-700' : 'text-emerald-700'}`}>{n ? s.impact : 'No waste found'}</div>}
            </button>
          );
        })}
      </div>
      {active && (
        <Card title={active.label} sub={active.example}>
          {data ? detail() : <Empty>{loading ? 'Checking classes, batches and syllabus…' : 'No data'}</Empty>}
        </Card>
      )}
    </div>
  );
}

export default function OperationalWastePanel({ isLeader = false }) {
  const [to, setTo] = useState(todayYmd());
  const [from, setFrom] = useState(shiftYmd(todayYmd(), -29));
  const [trainerId, setTrainerId] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getOperationalWaste({ from, to, ...(trainerId !== 'all' ? { trainerId } : {}) })); } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, [from, to, trainerId]);
  useEffect(() => { load(); }, [load]);

  const showTrainerPick = isLeader && (data?.trainers || []).length > 1;
  const totalFlags = (data?.summary || []).reduce((n, s) => n + (s.count || 0), 0);

  return (
    <div className="space-y-4">
      <Card
        title="Operational Waste · Lean Six Sigma"
        sub={isLeader ? 'Seven areas of waste in the academic model, found automatically from real classes, batches, syllabus and allocations' : 'Seven areas of waste found automatically in your own classes and batches'}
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
          {data && <div className="ml-auto text-[11px] text-slate-500">{totalFlags} item{totalFlags === 1 ? '' : 's'} flagged · {fmtDate(data.from)} – {fmtDate(data.to)}</div>}
        </div>
        {error && <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4" />{error}</div>}
      </Card>

      <WasteBoard data={data} loading={loading} />
    </div>
  );
}
