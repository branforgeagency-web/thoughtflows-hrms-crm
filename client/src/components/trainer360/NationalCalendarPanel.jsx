import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, AlertTriangle, ChevronLeft, ChevronRight, UserPlus, X } from 'lucide-react';
import { getNationalCalendar, getNationalCoverOptions, allocateNationalCover } from '../../services/api';
import { Card, Pill, Empty, Reload, useFlash, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';

// National Academic Calendar — three levels of allocation
//   1. National: every class across India (everyone can see)
//   2. Region:   Tamil Nadu & Kerala · Telugu & West — each region allocates its own classes
//   3. Type:     Offline classes · Online classes · Guided practice

const TYPE_TABS = [['all', 'All'], ['offline', 'Offline Classes'], ['online', 'Online Classes'], ['practice', 'Guided Practice']];
const TYPE_TONE = { offline: 'violet', online: 'blue', practice: 'amber' };
const TYPE_LABEL = { offline: 'Offline', online: 'Online', practice: 'Practice' };
const STATUS = {
  live: ['red', 'LIVE'], done: ['green', 'Done'], scheduled: ['gray', 'Scheduled'],
  needs_trainer: ['red', 'Needs trainer'], not_held: ['amber', 'Not held']
};
const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00`); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const dayName = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

function AllocateModal({ item, onClose, onDone, flash }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    getNationalCoverOptions({ date: item.date, batch: item.batch, trainerId: item.originalTrainerId }).then(setData).catch((e) => setError(errOf(e)));
  }, [item]);
  const pick = async (o) => {
    setBusy(o.trainerId);
    try { await allocateNationalCover({ date: item.date, batch: item.batch, coverTrainerId: o.trainerId }); flash(`✓ ${item.batch} on ${fmtDate(item.date)} allocated to ${o.trainerName}`); onDone(); } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(''); }
  };
  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[80vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div><h3 className="text-sm font-extrabold text-slate-900">Allocate a trainer — {item.batch}</h3><p className="text-[11px] text-slate-500">{dayName(item.date)} · {item.time} · {item.branch}{item.originalTrainerName ? ` · ${item.originalTrainerName} is away` : ''}</p></div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        {error && <div className="text-xs font-semibold text-rose-700 mb-2">{error}</div>}
        {!data && !error && <Empty>Finding free trainers in this region…</Empty>}
        {data && (data.options.length ? (
          <div className="space-y-1.5">
            <p className="text-[11px] text-slate-500 mb-1">Free at this time, not on leave, same region — course experts and same-branch trainers first.</p>
            {data.options.map((o) => (
              <div key={o.trainerId} className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 px-3 py-2">
                <div>
                  <div className="text-xs font-bold text-slate-900">{o.trainerName}</div>
                  <div className="text-[10.5px] text-slate-500">{o.branch} · {o.load} other class{o.load === 1 ? '' : 'es'} {o.courseMatch && <Pill tone="green" className="ml-1">Course expert</Pill>}{o.sameBranch && <Pill tone="blue" className="ml-1">Same branch</Pill>}</div>
                </div>
                <button type="button" disabled={Boolean(busy)} onClick={() => pick(o)} className="px-3 py-1.5 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer">{busy === o.trainerId ? 'Allocating…' : 'Allocate'}</button>
              </div>
            ))}
          </div>
        ) : <Empty>No trainer in this region is free at that time.</Empty>)}
      </div>
    </div>
  );
}

export default function NationalCalendarPanel() {
  const [from, setFrom] = useState(todayYmd());
  const [span, setSpan] = useState(1); // 1 = day, 7 = week
  const [region, setRegion] = useState('all');
  const [type, setType] = useState('all');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [alloc, setAlloc] = useState(null);
  const [flash, flashNode] = useFlash();
  const to = addDays(from, span - 1);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getNationalCalendar({ from, to })); } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const regionRow = data?.regions.find((r) => r.key === region);
  const items = useMemo(() => (data?.items || []).filter((i) => (region === 'all' || i.region === region) && (type === 'all' || i.type === type)
    && (!onlyIssues || i.status === 'needs_trainer' || i.status === 'not_held')
    && (!q || `${i.title} ${i.batch} ${i.branch} ${i.trainerName} ${i.course}`.toLowerCase().includes(q.toLowerCase()))), [data, region, type, onlyIssues, q]);
  const byDate = useMemo(() => { const m = new Map(); items.forEach((i) => m.set(i.date, [...(m.get(i.date) || []), i])); return [...m.entries()]; }, [items]);
  const scopeCounts = region === 'all' ? data?.national : regionRow;
  const regionLabel = (k) => data?.regions.find((r) => r.key === k)?.label || k;

  return (
    <div className="space-y-3">
      {flashNode}
      {/* Controls */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-end gap-1">
          <button type="button" onClick={() => setFrom(addDays(from, -span))} className="p-2 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
          <div><label className={labelCls}>{span === 1 ? 'Date' : 'Week from'}</label><input type="date" className={inputCls} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
          <button type="button" onClick={() => setFrom(addDays(from, span))} className="p-2 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 cursor-pointer"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <div className="flex gap-1">{[[1, 'Day'], [7, 'Week']].map(([n, l]) => <button key={n} type="button" onClick={() => setSpan(n)} className={`px-3 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${span === n ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-sky-800 border-sky-200'}`}>{l}</button>)}</div>
        <button type="button" onClick={() => setFrom(todayYmd())} className="px-3 py-2 rounded-xl border border-sky-200 text-[11px] font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">Today</button>
        <div className="ml-auto"><Reload onClick={load} loading={loading} /></div>
      </div>
      {error && <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4" />{error}</div>}

      {/* Level 1 — National */}
      <button type="button" onClick={() => setRegion('all')}
        className={`w-full text-center rounded-2xl px-5 py-4 cursor-pointer transition-all ${region === 'all' ? 'bg-[#0b5b66] text-white shadow-lg ring-2 ring-[#0b5b66]/30' : 'bg-[#0b5b66]/90 text-white hover:bg-[#0b5b66]'}`}>
        <div className="text-base font-extrabold">National Academic Calendar</div>
        <div className="text-[12px] text-teal-100">Visibility of every class across India · {span === 1 ? dayName(from) : `${dayName(from)} – ${dayName(to)}`}</div>
        {data && <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11.5px] text-teal-50">
          <span><b className="text-white">{data.national.total}</b> sessions</span><span><b className="text-white">{data.national.offline}</b> offline</span><span><b className="text-white">{data.national.online}</b> online</span>
          <span><b className="text-white">{data.national.practice}</b> guided practice</span><span><b className="text-white">{data.national.trainers}</b> trainers</span>
          {data.national.live > 0 && <span className="font-bold text-rose-200">{data.national.live} live now</span>}
          {data.national.needsTrainer > 0 && <span className="font-bold text-amber-200">{data.national.needsTrainer} need a trainer</span>}
        </div>}
      </button>
      <div className="flex justify-center"><ArrowDown className="w-4 h-4 text-[#00897b]" /></div>

      {/* Level 2 — Regions */}
      <div className={`grid grid-cols-1 ${(data?.regions.length || 2) > 2 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3`}>
        {(data?.regions || []).map((r) => (
          <button key={r.key} type="button" onClick={() => setRegion(region === r.key ? 'all' : r.key)}
            className={`text-center rounded-2xl border p-4 cursor-pointer transition-all bg-white ${region === r.key ? 'border-[#00897b] ring-2 ring-[#00897b]/20' : 'border-slate-200 hover:border-sky-300'}`}>
            <div className="text-sm font-extrabold text-slate-900">{r.label}</div>
            <div className="text-[11.5px] text-slate-500">{r.key === 'unmapped' ? 'Set the branch state in Branches' : r.canAllocate ? 'Regional allocation · you can allocate here' : 'Regional allocation · view only'}</div>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              <Pill tone="violet">{r.offline} offline</Pill><Pill tone="blue">{r.online} online</Pill><Pill tone="amber">{r.practice} practice</Pill>
              {r.needsTrainer > 0 && <Pill tone="red">{r.needsTrainer} need trainer</Pill>}
            </div>
            {r.branches.length > 0 && <div className="mt-1.5 text-[10.5px] text-slate-400 truncate" title={r.branches.join(', ')}>{r.branches.join(' · ')}</div>}
          </button>
        ))}
      </div>
      <div className="flex justify-center"><ArrowDown className="w-4 h-4 text-[#00897b]" /></div>

      {/* Level 3 — Class type */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {TYPE_TABS.map(([k, l]) => {
          const n = k === 'all' ? scopeCounts?.total : scopeCounts?.[k];
          return (
            <button key={k} type="button" onClick={() => setType(k)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-bold cursor-pointer transition-all ${type === k ? 'bg-[#00897b] text-white border-[#00897b]' : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-white'}`}>
              {l}{data && <span className={`ml-1.5 text-[11px] ${type === k ? 'text-teal-100' : 'text-slate-500'}`}>({n ?? 0})</span>}
            </button>
          );
        })}
      </div>

      {/* Sessions */}
      <Card title={`${region === 'all' ? 'All regions' : regionLabel(region)} · ${TYPE_TABS.find(([k]) => k === type)[1]}`} sub={`${items.length} session${items.length === 1 ? '' : 's'}`}
        right={<div className="flex items-center gap-2">
          <input className={`${inputCls} w-48`} placeholder="Search batch, trainer, branch" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 whitespace-nowrap cursor-pointer"><input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} />Needs attention</label>
        </div>}>
        {data ? (byDate.length ? (
          <div className="space-y-4">
            {byDate.map(([date, list]) => (
              <div key={date}>
                {span > 1 && <div className="text-xs font-extrabold text-slate-900 mb-1.5">{dayName(date)}{date === data.today && <Pill tone="blue" className="ml-1.5">Today</Pill>} <span className="text-[11px] font-semibold text-slate-500">· {list.length}</span></div>}
                <div className="overflow-x-auto rounded-xl border border-sky-100">
                  <table className="w-full">
                    <thead className="bg-sky-50"><tr>{['Time', 'Type', 'Class', 'Branch · Region', 'Trainer', 'Students', 'Status', ''].map((h) => <th key={h} className="px-2.5 py-2 text-left text-[10.5px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap">{h}</th>)}</tr></thead>
                    <tbody>
                      {list.map((i) => {
                        const [tone, label] = STATUS[i.status] || ['gray', i.status];
                        const canAlloc = i.kind === 'batch' && i.date >= data.today && data.regions.find((r) => r.key === i.region)?.canAllocate && (i.status === 'needs_trainer' || i.status === 'scheduled');
                        return (
                          <tr key={i.id} className={`border-t border-sky-50 text-xs ${i.status === 'needs_trainer' ? 'bg-rose-50/40' : ''}`}>
                            <td className="px-2.5 py-2 font-bold text-slate-900 whitespace-nowrap">{i.time}</td>
                            <td className="px-2.5 py-2"><Pill tone={TYPE_TONE[i.type]}>{i.subtype || TYPE_LABEL[i.type]}</Pill></td>
                            <td className="px-2.5 py-2"><b className="text-slate-900">{i.title}</b>{i.kind === 'topic' && <div className="text-[10.5px] text-slate-500">{i.batch}</div>}{i.course && <div className="text-[10.5px] text-slate-500">{i.course}{i.language ? ` · ${i.language}` : ''}</div>}</td>
                            <td className="px-2.5 py-2">{i.branch || '—'}<div className="text-[10.5px] text-slate-500">{regionLabel(i.region)}</div></td>
                            <td className="px-2.5 py-2">{i.trainerName || <span className="text-rose-600 font-bold">Unassigned</span>}{i.covered && <div className="text-[10.5px] text-emerald-700">covering for {i.originalTrainerName}</div>}</td>
                            <td className="px-2.5 py-2">{i.students || '—'}</td>
                            <td className="px-2.5 py-2"><Pill tone={tone}>{label}</Pill></td>
                            <td className="px-2.5 py-2 text-right">{canAlloc && (
                              <button type="button" onClick={() => setAlloc(i)} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${i.status === 'needs_trainer' ? 'bg-[#00897b] text-white hover:bg-[#00796b]' : 'border border-sky-200 text-sky-800 bg-white hover:bg-sky-50'}`}>
                                <UserPlus className="w-3.5 h-3.5" />{i.status === 'needs_trainer' ? 'Allocate' : 'Change'}
                              </button>
                            )}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>No sessions match.</Empty>) : <Empty>{loading ? 'Loading the national calendar…' : 'No data'}</Empty>}
      </Card>
      {alloc && <AllocateModal item={alloc} flash={flash} onClose={() => setAlloc(null)} onDone={() => { setAlloc(null); load(); }} />}
    </div>
  );
}
