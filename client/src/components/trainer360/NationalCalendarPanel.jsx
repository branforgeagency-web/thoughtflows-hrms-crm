import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, UserPlus, X, Search, CalendarDays, Radio, MapPin, Users, Building2, Monitor, Dumbbell, LayoutGrid } from 'lucide-react';
import { getNationalCalendar, getNationalCoverOptions, allocateNationalCover } from '../../services/api';
import { Pill, Empty, Reload, useFlash, errOf, fmtDate, todayYmd } from './ui';

// National Academic Calendar — three levels of allocation
//   1. National: every class across India (everyone can see)
//   2. Region:   Tamil Nadu & Kerala · Telugu & West — each region allocates its own classes
//   3. Type:     Offline classes · Online classes · Guided practice

const TYPE_TABS = [['all', 'All'], ['offline', 'Offline Classes'], ['online', 'Online Classes'], ['practice', 'Guided Practice']];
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

// Visual tokens per class type (left accent, chip, icon)
const TYPE_STYLE = {
  offline: { bar: 'bg-violet-500', chip: 'bg-violet-50 text-violet-700 border-violet-200', icon: Building2 },
  online: { bar: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700 border-sky-200', icon: Monitor },
  practice: { bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 border-amber-200', icon: Dumbbell }
};
const STATUS_STYLE = {
  live: 'bg-rose-600 text-white border-rose-600',
  done: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  scheduled: 'bg-slate-50 text-slate-600 border-slate-200',
  needs_trainer: 'bg-rose-50 text-rose-700 border-rose-200',
  not_held: 'bg-amber-50 text-amber-800 border-amber-200'
};
const AVATAR_TONES = ['bg-teal-100 text-teal-800', 'bg-sky-100 text-sky-800', 'bg-violet-100 text-violet-800', 'bg-amber-100 text-amber-800', 'bg-rose-100 text-rose-800', 'bg-emerald-100 text-emerald-800', 'bg-indigo-100 text-indigo-800'];
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const toneOf = (n) => AVATAR_TONES[[...String(n || '')].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR_TONES.length];
// "11:30 AM – 1:30 PM" → ["11:30 AM", "1:30 PM"]
const splitTime = (t) => { const [a, b] = String(t || '').split(/\s*[–-]\s*/); return [a || t || '', b || '']; };

function StatTile({ icon: Icon, label, value, tone, active, onClick, pulse }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`group flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all ${onClick ? 'cursor-pointer' : 'cursor-default'} ${active ? 'border-[#00897b] bg-teal-50/70 ring-2 ring-[#00897b]/15' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
      <span className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${tone}`}><Icon className={`w-[18px] h-[18px] ${pulse ? 'animate-pulse' : ''}`} /></span>
      <span className="min-w-0">
        <span className="block text-xl font-black text-slate-900 leading-none">{value ?? '—'}</span>
        <span className="block text-[11px] font-semibold text-slate-500 mt-1 truncate">{label}</span>
      </span>
    </button>
  );
}

function SessionRow({ i, regionLabel, canAlloc, onAlloc }) {
  const ts = TYPE_STYLE[i.type] || TYPE_STYLE.online;
  const TypeIcon = ts.icon;
  const [start, end] = splitTime(i.time);
  const [, statusLabel] = STATUS[i.status] || ['gray', i.status];
  const live = i.status === 'live';
  const needs = i.status === 'needs_trainer';
  return (
    <div className={`relative flex flex-col md:flex-row md:items-center gap-3 rounded-2xl border bg-white pl-4 pr-3 py-3 transition-all hover:shadow-sm ${live ? 'border-rose-200 bg-rose-50/30' : needs ? 'border-rose-200' : 'border-slate-200'}`}>
      <span className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${ts.bar}`} />
      {/* time */}
      <div className="md:w-24 shrink-0 flex md:block items-baseline gap-2">
        <div className="text-sm font-black text-slate-900 whitespace-nowrap">{start}</div>
        {end && <div className="text-[11px] font-semibold text-slate-400 whitespace-nowrap">to {end}</div>}
      </div>
      {/* class */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${ts.chip}`}><TypeIcon className="w-3 h-3" />{i.subtype || TYPE_LABEL[i.type]}</span>
          <span className="text-[13px] font-extrabold text-slate-900 truncate">{i.title}</span>
        </div>
        <div className="mt-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[11px] text-slate-500">
          {(i.course || i.kind === 'topic') && <span className="truncate">{i.kind === 'topic' ? `${i.batch} · ` : ''}{i.course}{i.language ? ` · ${i.language}` : ''}</span>}
          <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{i.branch || '—'}<span className="text-slate-400">· {regionLabel(i.region)}</span></span>
        </div>
      </div>
      {/* trainer */}
      <div className="md:w-52 shrink-0 flex items-center gap-2 min-w-0">
        {i.trainerName ? (
          <>
            <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[11px] font-black ${toneOf(i.trainerName)}`}>{initials(i.trainerName)}</span>
            <span className="min-w-0">
              <span className="block text-xs font-bold text-slate-900 truncate">{i.trainerName}</span>
              <span className="block text-[10.5px] truncate">{i.covered ? <span className="text-emerald-700 font-semibold">Covering for {i.originalTrainerName}</span> : <span className="text-slate-400">Trainer</span>}</span>
            </span>
          </>
        ) : (
          <>
            <span className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center bg-rose-100 text-rose-600"><AlertTriangle className="w-4 h-4" /></span>
            <span className="text-xs font-bold text-rose-600">No trainer</span>
          </>
        )}
      </div>
      {/* students + status + action */}
      <div className="flex items-center gap-2 md:justify-end md:w-[260px] shrink-0">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 w-12" title="Students"><Users className="w-3.5 h-3.5 text-slate-400" />{i.students || '—'}</span>
        <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-black whitespace-nowrap ${STATUS_STYLE[i.status] || STATUS_STYLE.scheduled}`}>
          {live && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}{statusLabel}
        </span>
        <span className="ml-auto md:ml-0 w-[92px] flex justify-end">
          {canAlloc && (
            <button type="button" onClick={onAlloc} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${needs ? 'bg-[#00897b] text-white hover:bg-[#00796b]' : 'border border-slate-200 text-slate-700 bg-white hover:bg-slate-50'}`}>
              <UserPlus className="w-3.5 h-3.5" />{needs ? 'Allocate' : 'Change'}
            </button>
          )}
        </span>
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
  const [byTrainer, setByTrainer] = useState(false); // trainer-wise view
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
  const isToday = from === todayYmd() && span === 1;
  const issues = (data?.items || []).filter((i) => (region === 'all' || i.region === region) && (i.status === 'needs_trainer' || i.status === 'not_held')).length;
  const nat = data?.national || {};
  const trainerCount = useMemo(() => new Set((data?.items || []).filter((i) => (region === 'all' || i.region === region) && i.trainerName).map((i) => i.trainerName)).size, [data, region]);
  // Tiles are exclusive: one view at a time
  const showType = (k) => { setType(k); setOnlyIssues(false); setByTrainer(false); };
  const toggleTrainers = () => { const on = !byTrainer; setByTrainer(on); setOnlyIssues(false); setType('all'); };
  const toggleIssues = () => { const on = !onlyIssues; setOnlyIssues(on); setByTrainer(false); setType('all'); };
  const plainType = !onlyIssues && !byTrainer;
  const groupByTrainer = (list) => {
    const m = new Map();
    list.forEach((i) => { const k = i.trainerName || ''; m.set(k, [...(m.get(k) || []), i]); });
    return [...m.entries()].sort((a, b) => (!a[0]) - (!b[0]) || a[0].localeCompare(b[0]));
  };

  return (
    <div className="space-y-4">
      {flashNode}

      {/* Header + controls */}
      <div className="rounded-3xl overflow-hidden border border-[#0b5b66]/20 bg-white shadow-sm">
        <div className="bg-gradient-to-r from-[#0b4f59] via-[#0b5b66] to-[#0e7480] px-5 py-4 text-white flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3 min-w-0 mr-auto">
            <span className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0"><CalendarDays className="w-5 h-5" /></span>
            <div className="min-w-0">
              <div className="text-lg font-black leading-tight">National Academic Calendar</div>
              <div className="text-[12px] text-teal-100">Every class across India · <b className="text-white">{span === 1 ? dayName(from) : `${dayName(from)} – ${dayName(to)}`}</b></div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl bg-white/10 p-1">
              <button type="button" onClick={() => setFrom(addDays(from, -span))} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer" title="Previous"><ChevronLeft className="w-4 h-4" /></button>
              <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="bg-transparent text-white text-xs font-bold px-1.5 py-1 outline-none [color-scheme:dark] cursor-pointer" />
              <button type="button" onClick={() => setFrom(addDays(from, span))} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer" title="Next"><ChevronRight className="w-4 h-4" /></button>
            </div>
            <div className="flex items-center rounded-xl bg-white/10 p-1">
              {[[1, 'Day'], [7, 'Week']].map(([n, l]) => (
                <button key={n} type="button" onClick={() => setSpan(n)} className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${span === n ? 'bg-white text-[#0b5b66]' : 'text-white hover:bg-white/15'}`}>{l}</button>
              ))}
            </div>
            <button type="button" onClick={() => setFrom(todayYmd())} disabled={isToday} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-default">Today</button>
            <Reload onClick={load} loading={loading} />
          </div>
        </div>

        {/* Stat tiles (click to filter) */}
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 bg-slate-50/60">
          <StatTile icon={LayoutGrid} label="All sessions" value={scopeCounts?.total} tone="bg-teal-100 text-teal-800" active={plainType && type === 'all'} onClick={() => showType('all')} />
          <StatTile icon={Building2} label="Offline classes" value={scopeCounts?.offline} tone="bg-violet-100 text-violet-700" active={plainType && type === 'offline'} onClick={() => showType('offline')} />
          <StatTile icon={Monitor} label="Online classes" value={scopeCounts?.online} tone="bg-sky-100 text-sky-700" active={plainType && type === 'online'} onClick={() => showType('online')} />
          <StatTile icon={Dumbbell} label="Guided practice" value={scopeCounts?.practice} tone="bg-amber-100 text-amber-700" active={plainType && type === 'practice'} onClick={() => showType('practice')} />
          <StatTile icon={Users} label="Trainers teaching" value={data ? trainerCount : undefined} tone="bg-indigo-100 text-indigo-700" active={byTrainer} onClick={toggleTrainers} />
          {nat.live > 0
            ? <StatTile icon={Radio} label="Live now" value={nat.live} tone="bg-rose-100 text-rose-600" pulse />
            : <StatTile icon={AlertTriangle} label="Need attention" value={issues} tone={issues ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-700'} active={onlyIssues} onClick={toggleIssues} />}
        </div>
      </div>

      {error && <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4" />{error}</div>}

      {/* Region selector */}
      <div className="flex gap-2.5 overflow-x-auto pb-1">
        <button type="button" onClick={() => setRegion('all')}
          className={`shrink-0 rounded-2xl border px-4 py-2.5 text-left cursor-pointer transition-all ${region === 'all' ? 'bg-[#0b5b66] border-[#0b5b66] text-white shadow-sm' : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'}`}>
          <div className="text-xs font-extrabold">All India</div>
          <div className={`text-[10.5px] ${region === 'all' ? 'text-teal-100' : 'text-slate-500'}`}>{nat.total ?? 0} sessions · {(data?.regions || []).length} regions</div>
        </button>
        {(data?.regions || []).map((r) => {
          const on = region === r.key;
          return (
            <button key={r.key} type="button" onClick={() => setRegion(on ? 'all' : r.key)} title={r.branches.join(', ')}
              className={`shrink-0 min-w-[220px] rounded-2xl border px-4 py-2.5 text-left cursor-pointer transition-all ${on ? 'bg-[#0b5b66] border-[#0b5b66] text-white shadow-sm' : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold">{r.label}</span>
                <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md ${on ? 'bg-white/15 text-white' : r.canAllocate ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>{r.key === 'unmapped' ? 'Set branch state' : r.canAllocate ? 'You allocate' : 'View only'}</span>
              </div>
              <div className={`mt-1 flex items-center gap-2 text-[10.5px] font-semibold ${on ? 'text-teal-100' : 'text-slate-500'}`}>
                <span><b className={on ? 'text-white' : 'text-violet-700'}>{r.offline}</b> offline</span>
                <span><b className={on ? 'text-white' : 'text-sky-700'}>{r.online}</b> online</span>
                <span><b className={on ? 'text-white' : 'text-amber-700'}>{r.practice}</b> practice</span>
                {r.needsTrainer > 0 && <span className={on ? 'text-rose-200 font-bold' : 'text-rose-600 font-bold'}>{r.needsTrainer} need trainer</span>}
              </div>
              {r.branches.length > 0 && <div className={`mt-0.5 text-[10px] truncate max-w-[280px] ${on ? 'text-teal-200' : 'text-slate-400'}`}>{r.branches.join(' · ')}</div>}
            </button>
          );
        })}
      </div>

      {/* Sessions */}
      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
          <div className="mr-auto">
            <div className="text-sm font-extrabold text-slate-900">{region === 'all' ? 'All regions' : regionLabel(region)} · {byTrainer ? 'Trainer-wise' : TYPE_TABS.find(([k]) => k === type)[1]}</div>
            <div className="text-[11px] text-slate-500">{items.length} session{items.length === 1 ? '' : 's'}{byTrainer ? ` · ${new Set(items.map((i) => i.trainerName || '')).size} trainers` : ''}{onlyIssues ? ' needing attention' : ''}</div>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="w-56 pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#00897b]" placeholder="Search batch, trainer, branch" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button type="button" onClick={toggleTrainers}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${byTrainer ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            <Users className="w-3.5 h-3.5" />By trainer
          </button>
          <button type="button" onClick={toggleIssues}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${onlyIssues ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            <AlertTriangle className="w-3.5 h-3.5" />Needs attention
          </button>
        </div>
        <div className="p-4">
          {data ? (byDate.length ? (
            <div className="space-y-5">
              {byDate.map(([date, list]) => (
                <div key={date}>
                  {span > 1 && (
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-xs font-extrabold text-slate-900">{dayName(date)}</span>
                      {date === data.today && <Pill tone="blue">Today</Pill>}
                      <span className="text-[11px] font-semibold text-slate-400">{list.length} session{list.length === 1 ? '' : 's'}</span>
                      <span className="flex-1 h-px bg-slate-100" />
                    </div>
                  )}
                  {(byTrainer ? groupByTrainer(list) : [[null, list]]).map(([tname, rows]) => (
                    <div key={tname ?? 'all'} className={byTrainer ? 'mb-4 last:mb-0' : ''}>
                      {byTrainer && (
                        <div className="flex items-center gap-2.5 mb-2">
                          {tname
                            ? <span className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-black ${toneOf(tname)}`}>{initials(tname)}</span>
                            : <span className="w-8 h-8 rounded-full flex items-center justify-center bg-rose-100 text-rose-600"><AlertTriangle className="w-4 h-4" /></span>}
                          <span className={`text-sm font-extrabold ${tname ? 'text-slate-900' : 'text-rose-600'}`}>{tname || 'No trainer assigned'}</span>
                          <span className="text-[11px] font-semibold text-slate-500">{rows.length} class{rows.length === 1 ? '' : 'es'} · {rows.reduce((t, r) => t + (Number(r.students) || 0), 0)} students</span>
                          <span className="flex-1 h-px bg-slate-100" />
                        </div>
                      )}
                      <div className={`space-y-2 ${byTrainer ? 'pl-3 border-l-2 border-slate-100 ml-4' : ''}`}>
                        {rows.map((i) => {
                          const canAlloc = i.kind === 'batch' && i.date >= data.today && data.regions.find((r) => r.key === i.region)?.canAllocate && (i.status === 'needs_trainer' || i.status === 'scheduled');
                          return <SessionRow key={i.id} i={i} regionLabel={regionLabel} canAlloc={canAlloc} onAlloc={() => setAlloc(i)} />;
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : <Empty>No sessions match.</Empty>) : <Empty>{loading ? 'Loading the national calendar…' : 'No data'}</Empty>}
        </div>
      </div>
      {alloc && <AllocateModal item={alloc} flash={flash} onClose={() => setAlloc(null)} onDone={() => { setAlloc(null); load(); }} />}
    </div>
  );
}
