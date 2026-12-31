import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { getBatchAttendance, onDataUpdate } from '../../services/api';
import { Card, Empty, Pill, Reload, Stat, errOf, todayYmd, inputCls } from './ui';

// Batch-wise student attendance: every batch of the month, and inside a batch each student × each class.
// Trainer → own batches · Team Lead / Manager → their team's · Head → all (limited on the server).

const MARK = {
  P: ['Present', 'bg-emerald-100 text-emerald-800'],
  L: ['Late', 'bg-amber-100 text-amber-800'],
  A: ['Absent', 'bg-rose-100 text-rose-700']
};
const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const moveMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7); };
const dayOf = (ymd) => { const d = new Date(`${ymd}T00:00:00`); return [d.getDate(), d.toLocaleDateString('en-IN', { weekday: 'short' })]; };
const shortDate = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const Pct = ({ v, low }) => (v === null || v === undefined ? <span className="text-slate-400">—</span> : <Pill tone={v < low ? 'red' : 'green'}>{v}%</Pill>);
const th = 'py-2.5 px-3 font-bold text-slate-600 whitespace-nowrap';
const td = 'py-2.5 px-3 whitespace-nowrap';

export default function BatchAttendance({ showTrainer = false }) {
  const thisMonth = todayYmd().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [batch, setBatch] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getBatchAttendance({ month, ...(batch ? { batch } : {}) })); } catch (e) { setError(errOf(e)); } finally { setLoading(false); }
  }, [month, batch]);
  useEffect(() => {
    let live = true; // a slow answer for the previous month / batch must not replace the new one
    setLoading(true); setError('');
    getBatchAttendance({ month, ...(batch ? { batch } : {}) })
      .then((r) => { if (live) setData(r); }).catch((e) => { if (live) { setData(null); setError(errOf(e)); } }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [month, batch]);
  useEffect(() => onDataUpdate((e) => { if (e === 'trainer_attendance' || e === 'batches') load(); }), [load]);

  const monthBar = (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label="Previous month" onClick={() => setMonth((m) => moveMonth(m, -1))} className="p-2 rounded-xl border border-sky-200 text-sky-800 hover:bg-sky-50 cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
      <span className="min-w-[124px] text-center text-xs font-bold text-slate-900">{monthLabel(month)}</span>
      <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth((m) => moveMonth(m, 1))} className="p-2 rounded-xl border border-sky-200 text-sky-800 hover:bg-sky-50 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"><ChevronRight className="w-4 h-4" /></button>
      <Reload onClick={load} loading={loading} />
    </div>
  );
  const problem = error ? <div role="alert" className="mb-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div> : null;
  const open = batch && data?.students ? data : null;
  if (batch) return <OneBatch data={open} loading={loading} problem={problem} monthBar={monthBar} name={batch} month={month} onBack={() => { setData(null); setBatch(''); }} />;
  return <BatchList data={data?.batches ? data : null} loading={loading} problem={problem} monthBar={monthBar} month={month} q={q} setQ={setQ} showTrainer={showTrainer} onOpen={(b) => { setData(null); setBatch(b); }} />;
}

function BatchList({ data, loading, problem, monthBar, month, q, setQ, showTrainer, onOpen }) {
  const [shown, setShown] = useState(25);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.batches || []).filter((b) => !s || [b.batch, b.code, b.course, b.trainerName, b.branch].join(' ').toLowerCase().includes(s));
  }, [data, q]);
  useEffect(() => setShown(25), [q, month]);
  return (
    <Card title="Batch-wise student attendance" sub="Choose a batch to see each student's attendance, class by class. Late counts as attended." right={monthBar}>
      {problem}
      <label className="relative block max-w-sm mb-3">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input className={`${inputCls} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={showTrainer ? 'Search batch, course, trainer or branch' : 'Search batch or course'} />
      </label>
      {!data ? <Empty>{loading ? 'Loading batches…' : 'No data'}</Empty> : !rows.length ? <Empty>{q ? 'No batch matches your search.' : `No batches with students or classes in ${monthLabel(month)}.`}</Empty> : (
        <>
          <div className="overflow-x-auto rounded-xl border border-sky-100">
            <table className="w-full text-left text-xs">
              <thead className="bg-sky-50/70">
                <tr>
                  <th className={th}>Batch</th>{showTrainer && <th className={th}>Trainer</th>}
                  <th className={`${th} text-right`}>Students</th><th className={`${th} text-right`}>Classes</th><th className={th}>Today</th>
                  <th className={`${th} text-right`}>Present</th><th className={`${th} text-right`}>Late</th><th className={`${th} text-right`}>Absent</th>
                  <th className={th}>Attendance</th><th className={`${th} text-right`}>Below {data.low}%</th><th className={th}><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {rows.slice(0, shown).map((b) => (
                  <tr key={b.batch} onClick={() => onOpen(b.batch)} className="hover:bg-sky-50/50 cursor-pointer">
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <div className="font-bold text-slate-900">{b.batch}</div>
                      <div className="text-[10.5px] text-slate-500">{[b.course, b.time, b.mode].filter(Boolean).join(' · ')}</div>
                    </td>
                    {showTrainer && <td className={td}>{b.trainerName || '—'}</td>}
                    <td className={`${td} text-right`}>{b.students}</td>
                    <td className={`${td} text-right`}>{b.classes}</td>
                    <td className={td}>{month !== data.today.slice(0, 7) ? '—' : b.today ? <Pill tone="blue">{b.today.attended} of {b.today.marked}</Pill> : <span className="text-slate-400">Not marked</span>}</td>
                    <td className={`${td} text-right`}>{b.present}</td><td className={`${td} text-right`}>{b.late}</td><td className={`${td} text-right`}>{b.absent}</td>
                    <td className={td}><Pct v={b.pct} low={data.low} /></td>
                    <td className={`${td} text-right ${b.low ? 'font-bold text-rose-700' : ''}`}>{b.low}</td>
                    <td className={`${td} text-right`}><button type="button" onClick={(e) => { e.stopPropagation(); onOpen(b.batch); }} className="px-2.5 py-1 rounded-lg border border-sky-200 text-sky-800 font-bold hover:bg-sky-50 cursor-pointer">View students</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > shown && <button type="button" onClick={() => setShown((n) => n + 25)} className="mt-3 px-3 py-1.5 rounded-xl border border-sky-200 text-xs font-bold text-sky-800 hover:bg-sky-50 cursor-pointer">Show more ({rows.length - shown} left)</button>}
        </>
      )}
    </Card>
  );
}

function OneBatch({ data, loading, problem, monthBar, name, month, onBack }) {
  const [lowOnly, setLowOnly] = useState(false);
  const all = data?.students || [];
  const low = data?.low || 75;
  const lowCount = all.filter((s) => s.pct !== null && s.pct < low).length;
  const list = lowOnly ? all.filter((s) => s.pct !== null && s.pct < low) : all;
  const sum = (k) => all.reduce((n, s) => n + s[k], 0);
  const marked = sum('present') + sum('late') + sum('absent');
  const b = data?.batch;
  return (
    <div className="space-y-4">
      <Card title={b?.batch || name} sub={b ? [b.course, b.time, b.mode, b.trainerName, b.branch].filter(Boolean).join(' · ') : ''} right={monthBar}>
        {problem}
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800 hover:underline cursor-pointer"><ArrowLeft className="w-4 h-4" /> All batches</button>
      </Card>
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Students" value={all.filter((s) => !s.moved).length} />
          <Stat label="Classes" value={data.classes.length} />
          <Stat label="Attendance" value={marked ? `${Math.round(((sum('present') + sum('late')) / marked) * 100)}%` : '—'} hint={marked ? `${sum('present')} present · ${sum('late')} late · ${sum('absent')} absent` : ''} />
          <Stat label={`Below ${low}%`} value={lowCount} tone={lowCount ? 'text-rose-600' : 'text-sky-800'} />
        </div>
      )}
      <Card title="Student attendance, class by class" sub={data?.classes.length ? 'Hold the pointer on a date to see the topic taught.' : ''}
        right={lowCount ? <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer"><input type="checkbox" className="accent-sky-700 w-4 h-4" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Only below {low}%</label> : null}>
        {!data ? <Empty>{loading ? 'Loading students…' : 'No data'}</Empty> : !all.length ? <Empty>No students in this batch.</Empty> : (
          <>
            {!data.classes.length && <p className="mb-3 text-xs font-semibold text-slate-600">No attendance was marked in {monthLabel(month)}.</p>}
            <div className="overflow-x-auto rounded-xl border border-sky-100">
              <table className="text-left text-xs w-full">
                <thead className="bg-sky-50">
                  <tr>
                    <th className={`${th} sticky left-0 z-10 bg-sky-50 min-w-[170px]`}>Student</th>
                    <th className={th}>This month</th><th className={`${th} text-right`}>Present</th><th className={`${th} text-right`}>Late</th><th className={`${th} text-right`}>Absent</th><th className={th}>Overall</th>
                    {data.classes.map((c, i) => { const [d, w] = dayOf(c.date); return <th key={i} title={[shortDate(c.date), c.topic, c.trainerName, `${c.attended} of ${c.marked} attended`].filter(Boolean).join(' · ')} className="py-2 px-1.5 text-center font-bold text-slate-600 min-w-[34px]"><div>{d}</div><div className="text-[10px] font-semibold text-slate-500">{w}</div></th>; })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {list.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 px-3 sticky left-0 z-10 bg-white min-w-[170px]"><div className="font-bold text-slate-900">{s.name}</div><div className="text-[10.5px] text-slate-500">{s.id}{s.moved ? ' · not in this batch now' : ''}</div></td>
                      <td className={td}><Pct v={s.pct} low={low} /></td>
                      <td className={`${td} text-right`}>{s.present}</td><td className={`${td} text-right`}>{s.late}</td><td className={`${td} text-right`}>{s.absent}</td>
                      <td className={td}>{s.overall === null ? '—' : `${s.overall}%`}</td>
                      {s.days.map((m, i) => (
                        <td key={i} className="py-2 px-1.5 text-center">{m
                          ? <span title={`${shortDate(data.classes[i].date)}: ${MARK[m][0]}`} className={`inline-flex w-6 h-6 items-center justify-center rounded-md font-bold ${MARK[m][1]}`}>{m}</span>
                          : <span title="Not marked" className="text-slate-300">–</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-3 mt-3 text-[11px] text-slate-600">
              {Object.entries(MARK).map(([k, [l, c]]) => <span key={k} className="inline-flex items-center gap-1.5"><span className={`inline-flex w-5 h-5 items-center justify-center rounded font-bold ${c}`}>{k}</span>{l}</span>)}
              <span>– Not marked</span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
