import React, { useCallback, useEffect, useState } from 'react';
import { Video, Users, Presentation, UserRound, RefreshCw } from 'lucide-react';
import { getSchedulingCalendar, getTrainerClassRequests, getTrainerPerformanceRanking, getTrainerHoursScorecard, onDataUpdate } from '../../services/api';
import { localDateKey } from '../../utils/dateUtils';

// Trainer Home → "Today at a glance": 9 tiles + Today's Schedule, all from live data.
//   Counts the dashboard already has are passed in (students, doubts, weak students,
//   pending assessments); the rest is fetched here: today's calendar (classes, demos,
//   1:1s), pending class-join requests, my performance score and this month's hours.
// Every tile opens its section.

const fmtMin = (m) => {
  if (!Number.isFinite(m)) return '';
  const h = Math.floor(m / 60) % 24; const mm = m % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${String(((h + 11) % 12) + 1).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ampm}`;
};
const KIND = {
  class: { label: 'Regular class', icon: Video, nav: 'session_room' },
  demo: { label: 'HR allocated demo', icon: Presentation, nav: 'demos' },
  one_on_one: { label: '1:1 session', icon: UserRound, nav: 'student_desk' }
};
const STATUS = {
  live: ['LIVE', 'bg-rose-100 text-rose-700'],
  done: ['Done', 'bg-emerald-100 text-emerald-700'],
  missed: ['Missed', 'bg-amber-100 text-amber-800'],
  leave: ['On leave', 'bg-slate-100 text-slate-600'],
  cancelled: ['Cancelled', 'bg-slate-100 text-slate-500']
};

function Tile({ label, value, onClick, tone = 'text-[#0f8a8a]', sub }) {
  return (
    <button type="button" onClick={onClick}
      className="text-left bg-white rounded-xl border border-slate-200 hover:border-teal-400 hover:shadow-sm transition p-4 cursor-pointer">
      <div className="text-xs font-semibold text-slate-600">{label}</div>
      <div className={`text-2xl font-black mt-1.5 ${tone}`}>{value}</div>
      {sub && <div className="text-[10.5px] text-slate-400 mt-0.5">{sub}</div>}
    </button>
  );
}

export default function TrainerHomeGlance({ trainerId, students = 0, pendingDoubts = 0, weakStudents = 0, pendingAssessments = 0, onOpen }) {
  const [events, setEvents] = useState(null);
  const [requests, setRequests] = useState(null);
  const [score, setScore] = useState(null);
  const [hours, setHours] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!trainerId) return;
    setLoading(true);
    const today = localDateKey();
    const [cal, reqs, rank, hrs] = await Promise.allSettled([
      getSchedulingCalendar({ trainerId, from: today, to: today }),
      getTrainerClassRequests({ status: 'pending' }),
      getTrainerPerformanceRanking(),
      getTrainerHoursScorecard({})
    ]);
    if (cal.status === 'fulfilled') setEvents((cal.value?.events || []).filter((e) => e.date === today && (!e.trainerId || e.trainerId === trainerId)));
    if (reqs.status === 'fulfilled') setRequests((Array.isArray(reqs.value) ? reqs.value : []).filter((r) => r.status === 'pending').length);
    if (rank.status === 'fulfilled') setScore(rank.value?.me ? rank.value.me.score : null);
    if (hrs.status === 'fulfilled') setHours(hrs.value?.me ? { hours: hrs.value.me.hours, target: hrs.value.policy?.targetHours } : { hours: 0, target: hrs.value?.policy?.targetHours });
    setLoading(false);
  }, [trainerId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) load(); }, 120000);
    const unsub = onDataUpdate((e) => { if (['live_class', 'demos', 'class_requests'].includes(e)) load(); });
    return () => { clearInterval(t); unsub && unsub(); };
  }, [load]);

  const classes = (events || []).filter((e) => e.type === 'class');
  const demos = (events || []).filter((e) => e.type === 'demo');
  const dash = (v) => (v === null || v === undefined ? '—' : v);
  const open = (nav) => onOpen?.(nav);

  return (
    <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-extrabold text-slate-900">Today at a glance</h3>
        <button type="button" onClick={load} title="Refresh" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Tile label="My students" value={students} onClick={() => open('students')} />
        <Tile label="Today's classes" value={events ? classes.length : '—'} onClick={() => open('session_room')} />
        <Tile label="Today's demos" value={events ? demos.length : '—'} onClick={() => open('demos')} />
        <Tile label="Pending doubts" value={pendingDoubts} tone={pendingDoubts ? 'text-amber-600' : 'text-[#0f8a8a]'} onClick={() => open('doubts')} />
        <Tile label="Class requests" value={dash(requests)} tone={requests ? 'text-amber-600' : 'text-[#0f8a8a]'} onClick={() => open('session_room')} />
        <Tile label="My scorecard" value={score === null ? '—' : `${Math.round(score)}%`} onClick={() => open('scorecard')} />
        <Tile label="Teaching hours" value={hours ? Math.round(hours.hours * 10) / 10 : '—'} sub={hours?.target ? `this month · target ${hours.target} h` : 'this month'} onClick={() => open('scorecard')} />
        <Tile label="Weak students" value={weakStudents} tone={weakStudents ? 'text-rose-600' : 'text-[#0f8a8a]'} onClick={() => open('revision')} />
        <Tile label="Pending assessments" value={pendingAssessments} tone={pendingAssessments ? 'text-amber-600' : 'text-[#0f8a8a]'} onClick={() => open('assessments')} />
      </div>

      <div>
        <h3 className="text-sm font-extrabold text-slate-900 mb-2">Today's Schedule</h3>
        {events === null ? (
          <p className="text-xs text-slate-400 py-4">Loading today's schedule…</p>
        ) : events.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">Nothing scheduled for today.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {events.map((e) => {
              const k = KIND[e.type] || KIND.class;
              const Icon = k.icon;
              const st = STATUS[e.status];
              const sub = e.type === 'class'
                ? [e.coverFor ? `Substitute for ${e.coverFor}` : (e.unscheduled ? 'Extra class' : 'Regular class'), e.topic || e.course].filter(Boolean).join(' · ')
                : [k.label, e.course].filter(Boolean).join(' · ');
              const [time, ampm] = fmtMin(e.startMin).split(' ');
              return (
                <button key={e.id} type="button" onClick={() => open(k.nav)} className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-slate-50 rounded-xl px-1 cursor-pointer">
                  <span className="w-[60px] shrink-0 rounded-lg bg-teal-50 text-[#0f8a8a] text-xs font-bold px-2 py-1.5 leading-tight">{time}<br />{ampm}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-slate-900 truncate">{e.title}</span>
                    <span className="block text-[11px] text-slate-500 truncate">{sub}</span>
                  </span>
                  {st && <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${st[1]}`}>{st[0]}</span>}
                  <Icon className="w-4 h-4 text-[#0f8a8a] shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
