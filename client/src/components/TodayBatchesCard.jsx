import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, RefreshCw, Search, Monitor, Building2, Users, AlertTriangle } from 'lucide-react';
import { getNationalCalendar, onDataUpdate } from '../services/api';

// Today's Batches — every batch class running today, for the Home page of the
// Trainer, Trainer Head / Manager / TL and HR dashboards. Built from the All India
// class calendar (same data as "All India Classes"), refreshed every minute.
//   scope 'mine'   → the trainer's own classes first (toggle to All India)
//   scope 'branch' → one branch first (toggle to All branches)
//   scope 'all'    → every class today
const nowMinIST = () => {
  const d = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000);
  return d.getHours() * 60 + d.getMinutes();
};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const STATUS = {
  live: { label: 'Live now', cls: 'bg-rose-600 text-white' },
  running: { label: 'Class time — not started', cls: 'bg-amber-100 text-amber-800 border border-amber-200' },
  upcoming: { label: 'Upcoming', cls: 'bg-sky-50 text-sky-800 border border-sky-200' },
  done: { label: 'Done', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  not_held: { label: 'Not held', cls: 'bg-slate-200 text-slate-700' },
  needs_trainer: { label: 'Needs trainer', cls: 'bg-rose-50 text-rose-700 border border-rose-200' }
};

export default function TodayBatchesCard({ scope = 'all', trainerId = '', trainerName = '', branch = '', title = "Today's Batches", onOpenClass, onlyBranch = '' }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [wide, setWide] = useState(scope === 'all'); // false = mine / my branch
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [now, setNow] = useState(nowMinIST());

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await getNationalCalendar({})); setError(''); } catch (e) { setError(e?.response?.data?.error || e?.message || 'Could not load today\'s batches'); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { setNow(nowMinIST()); if (!document.hidden) load(); }, 60000);
    const unsub = onDataUpdate?.((entity) => { if (['batches', 'live_class', 'national_calendar', 'attendance'].includes(entity)) load(); });
    return () => { clearInterval(t); if (typeof unsub === 'function') unsub(); };
  }, [load]);

  const all = useMemo(() => (data?.items || [])
    .filter((i) => i.kind === 'batch' || i.kind === 'topic')
    .map((i) => {
      let st = i.status;
      if (st === 'scheduled') st = now >= i.startMin && now < i.endMin ? 'running' : 'upcoming';
      return { ...i, st };
    })
    .sort((a, b) => a.startMin - b.startMin || String(a.batch).localeCompare(String(b.batch))), [data, now]);

  const isMine = (i) => (trainerId && (i.trainerId === trainerId || i.originalTrainerId === trainerId))
    || (!trainerId && trainerName && norm(i.trainerName) === norm(trainerName));
  const inBranch = (i) => branch && String(i.branch || '').split(',').some((b) => norm(b) && (norm(b).includes(norm(branch)) || norm(branch).includes(norm(b))));
  const narrowOk = scope === 'mine' ? (trainerId || trainerName) : scope === 'branch' ? Boolean(branch) : false;
  // onlyBranch (franchise partner): the server sent this branch's classes only, so there is nothing to switch to
  const base = !wide && narrowOk && !onlyBranch ? all.filter(scope === 'mine' ? isMine : inBranch) : all;
  const needle = q.trim().toLowerCase();
  const rows = base.filter((i) => !needle || `${i.batch} ${i.course} ${i.trainerName} ${i.branch}`.toLowerCase().includes(needle));
  const shown = showAll ? rows : rows.slice(0, 8);
  const count = (k) => base.filter((i) => i.st === k).length;
  const narrowLabel = scope === 'mine' ? 'My batches' : `${branch} branch`;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs text-slate-900">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2 mr-auto">
          <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center"><CalendarDays className="w-4 h-4" /></div>
          <div>
            <div className="text-sm font-extrabold">{title}</div>
            <div className="text-[11px] text-slate-500">
              {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'short' })} · {onlyBranch ? `${onlyBranch} branch` : narrowOk && !wide ? narrowLabel : scope === 'branch' || scope === 'mine' ? 'All India' : 'All branches'}
            </div>
          </div>
        </div>
        {narrowOk && !onlyBranch && (
          <div className="flex bg-slate-100 rounded-lg p-0.5 text-[11px] font-bold">
            <button type="button" onClick={() => setWide(false)} className={`px-2.5 py-1 rounded-md ${!wide ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>{scope === 'mine' ? 'Mine' : 'My branch'}</button>
            <button type="button" onClick={() => setWide(true)} className={`px-2.5 py-1 rounded-md ${wide ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>{scope === 'mine' ? 'All India' : 'All branches'}</button>
          </div>
        )}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Batch, course, trainer" className="pl-8 pr-2 py-1.5 rounded-lg border border-slate-200 text-xs w-44 focus:outline-none focus:border-teal-500" />
        </div>
        <button type="button" onClick={load} title="Refresh" className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>

      <div className="flex flex-wrap gap-2 px-4 pt-3 text-[11px] font-bold">
        <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">Total {base.length}</span>
        <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700">● Live {count('live')}</span>
        <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800">Upcoming {count('upcoming')}</span>
        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">Done {count('done')}</span>
        {count('running') > 0 && <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800">Not started yet {count('running')}</span>}
        {count('not_held') > 0 && <span className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700">Not held {count('not_held')}</span>}
        {count('needs_trainer') > 0 && <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" />Needs trainer {count('needs_trainer')}</span>}
      </div>

      <div className="p-4 pt-3">
        {error && <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        {!data && !error && <div className="py-8 text-center text-xs text-slate-500"><RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1.5 text-teal-600" />Loading today's batches…</div>}
        {data && !rows.length && (
          <div className="py-8 text-center text-xs text-slate-500">
            {q ? `No batch matches "${q}".` : narrowOk && !wide ? `No ${scope === 'mine' ? 'classes for you' : 'batches in this branch'} today.` : 'No batches scheduled today.'}
            {narrowOk && !wide && all.length > 0 && <button type="button" onClick={() => setWide(true)} className="ml-1 font-bold text-teal-700 underline">See all {all.length}</button>}
          </div>
        )}
        {rows.length > 0 && (
          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs min-w-[720px]">
              <thead>
                <tr className="bg-slate-50 text-left text-[10.5px] font-bold text-slate-500 uppercase tracking-wide">
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Batch</th>
                  <th className="px-3 py-2">Trainer</th>
                  <th className="px-3 py-2">Branch</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2 text-center">Students</th>
                  <th className="px-3 py-2">Status</th>
                  {onOpenClass && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => {
                  const st = STATUS[i.st] || STATUS.upcoming;
                  const mine = isMine(i);
                  return (
                    <tr key={i.id} className={`border-t border-slate-100 ${i.st === 'live' ? 'bg-rose-50/40' : mine && scope === 'mine' && wide ? 'bg-teal-50/40' : ''}`}>
                      <td className="px-3 py-2.5 font-semibold whitespace-nowrap">{i.time}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{i.kind === 'topic' ? i.title : i.batch}</div>
                        <div className="text-[10.5px] text-slate-500">{i.course}{i.kind === 'topic' ? ` · ${i.batch}` : ''}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {i.trainerName || <span className="text-rose-600 font-semibold">Not assigned</span>}
                        {i.covered && <div className="text-[10px] text-amber-700">Covering for {i.originalTrainerName}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{i.branch || '—'}</td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 text-slate-700">{i.type === 'offline' ? <><Building2 className="w-3 h-3" />Classroom</> : <><Monitor className="w-3 h-3" />Online</>}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center"><span className="inline-flex items-center gap-1 font-semibold"><Users className="w-3 h-3 text-slate-400" />{i.students || 0}</span></td>
                      <td className="px-3 py-2.5"><span className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap ${st.cls}`}>{i.st === 'live' ? '● ' : ''}{st.label}</span></td>
                      {onOpenClass && (
                        <td className="px-3 py-2.5 text-right">
                          {mine && ['live', 'running', 'upcoming'].includes(i.st) && (
                            <button type="button" onClick={() => onOpenClass(i)} className="px-2.5 py-1 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white text-[11px] font-bold whitespace-nowrap">
                              {i.st === 'live' ? 'Join' : 'Open class'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 8 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-bold text-teal-700 hover:underline">
            {showAll ? 'Show less' : `Show all ${rows.length} batches`}
          </button>
        )}
      </div>
    </div>
  );
}
