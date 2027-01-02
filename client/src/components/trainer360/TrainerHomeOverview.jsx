import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw, PlayCircle, CalendarDays, Layers, GraduationCap, Award, Clock, AlertTriangle,
  ChevronRight, Target, Star, Presentation, CheckCircle2, Video
} from 'lucide-react';
import { getTrainerHomeSummary, getTrainerPerformanceRanking, getSchedulingCalendar, onDataUpdate } from '../../services/api';
import { localDateKey } from '../../utils/dateUtils';
import { UpcomingEventsCard } from '../events/EventsWidgets';

// Trainer Home — every number is the trainer's own live data (GET /trainer/home-summary,
// performance ranking for the scorecard, the scheduling calendar for today's classes).
// Light blue / white medical theme. Every card opens its section (onOpen(nav)).

const PERIODS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'],
  ['last_month', 'Last month'], ['quarter', 'Quarter'], ['fy', 'Financial year'], ['lifetime', 'Lifetime'], ['custom', 'Custom']
];
const DEADLINE = [
  ['on_track', 'On track', '#10b981'], ['approaching', 'Deadline soon', '#f59e0b'], ['behind', 'Falling behind', '#f97316'],
  ['overdue', 'Overdue', '#e11d48'], ['completed', 'Completed', '#0284c7'], ['on_break', 'On break / not started', '#94a3b8']
];
const LEVEL = { critical: ['Critical', 'bg-rose-50 text-rose-700 border-rose-200'], high: ['High', 'bg-amber-50 text-amber-800 border-amber-200'], medium: ['Medium', 'bg-sky-50 text-sky-700 border-sky-200'] };
const fmtMin = (m) => { if (!Number.isFinite(m)) return ''; const h = Math.floor(m / 60) % 24; return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const dash = (v) => (v === null || v === undefined ? '—' : v);
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const shortDate = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function Card({ title, icon: Icon, action, children, className = '' }) {
  return (
    <section className={`bg-white rounded-2xl border border-sky-100 shadow-[0_1px_3px_rgba(14,116,144,0.06)] ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-2">
          <h3 className="text-[13px] font-extrabold text-slate-800 flex items-center gap-2">
            {Icon && <span className="w-7 h-7 rounded-lg bg-sky-50 text-sky-700 grid place-items-center"><Icon className="w-3.5 h-3.5" /></span>}{title}
          </h3>
          {action}
        </div>
      )}
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}
const LinkBtn = ({ onClick, children }) => (
  <button type="button" onClick={onClick} className="text-[11px] font-bold text-sky-700 hover:text-sky-900 inline-flex items-center gap-0.5 cursor-pointer">{children}<ChevronRight className="w-3.5 h-3.5" /></button>
);

// A metric row inside a group card
function Metric({ label, value, hint, tone = 'text-slate-900', onClick }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-baseline justify-between gap-3 py-2 border-b border-slate-100 last:border-0 text-left hover:bg-sky-50/50 -mx-2 px-2 rounded-lg cursor-pointer">
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-slate-600">{label}</span>
        {hint && <span className="block text-[10.5px] text-slate-400">{hint}</span>}
      </span>
      <span className={`text-lg font-black tabular-nums ${tone}`}>{value}</span>
    </button>
  );
}

export default function TrainerHomeOverview({ trainerId: ownTrainerId, trainerName, onOpen, topSlot, team = false }) {
  // team: Head / Manager / TL without a personal trainer record → whole department's totals
  const trainerId = team ? 'ALL' : ownTrainerId;
  const [period, setPeriod] = useState('today');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [data, setData] = useState(null);
  const [score, setScore] = useState(null);
  const [classes, setClasses] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAllActions, setShowAllActions] = useState(false);
  const open = (nav) => onOpen?.(nav);

  const load = useCallback(async () => {
    if (period === 'custom' && !(custom.from && custom.to)) return;
    setLoading(true);
    setError('');
    try {
      setData(await getTrainerHomeSummary({ period, ...(period === 'custom' ? custom : {}), ...(trainerId ? { trainerId } : {}) }));
    } catch (e) { setError(e?.response?.data?.error || e.message); } finally { setLoading(false); }
  }, [period, custom, trainerId]);
  const loadToday = useCallback(async () => {
    if (!trainerId) return;
    const today = localDateKey();
    const [cal, rank] = await Promise.allSettled([getSchedulingCalendar({ ...(team ? {} : { trainerId }), from: today, to: today }), team ? Promise.resolve(null) : getTrainerPerformanceRanking()]);
    if (cal.status === 'fulfilled') setClasses((cal.value?.events || []).filter((e) => e.date === today && (team || !e.trainerId || e.trainerId === trainerId)));
    if (rank.status === 'fulfilled') setScore(rank.value?.me ? rank.value.me.score : null);
  }, [trainerId, team]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadToday(); }, [loadToday]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) { load(); loadToday(); } }, 180000);
    const unsub = onDataUpdate((e) => { if (['live_class', 'demos', 'students', 'batches'].includes(e)) { load(); loadToday(); } });
    return () => { clearInterval(t); unsub && unsub(); };
  }, [load, loadToday]);

  const k = data?.kpis || {};
  const t = data?.targets || {};
  const todayClasses = (classes || []).filter((e) => e.type === 'class');
  const todayDemos = (classes || []).filter((e) => e.type === 'demo');
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const nextClass = todayClasses.find((e) => e.status === 'live') || todayClasses.find((e) => e.status === 'scheduled' && e.endMin > nowMin) || null;
  const statusTotal = useMemo(() => Object.values(data?.statusCounts || {}).reduce((a, b) => a + b, 0), [data]);
  const maxWeek = Math.max(1, ...(data?.weekly || []).map((w) => w.hours), Number(t.teachingHours || 90) / 4);
  const actions = data?.actions || [];

  return (
    <div className="space-y-5">
      {/* Greeting + next class */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-gradient-to-br from-sky-50 via-white to-cyan-50 border border-sky-100 p-5 sm:p-6">
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-700">{team ? `Training department${data?.trainerCount ? ` · ${data.trainerCount} trainers` : ''}` : 'Trainer workspace'}</div>
          <h2 className="text-2xl font-black text-slate-900 mt-1">{greet()}, {String(trainerName || 'Trainer').split(' ')[0]}</h2>
          <div className="flex flex-wrap gap-2 mt-3 text-[11.5px] font-semibold">
            <span className="px-2.5 py-1 rounded-full bg-white border border-sky-100 text-slate-700">{classes ? todayClasses.length : '—'} classes today</span>
            <span className="px-2.5 py-1 rounded-full bg-white border border-sky-100 text-slate-700">{classes ? todayDemos.length : '—'} demo{todayDemos.length === 1 ? '' : 's'}</span>
            <span className={`px-2.5 py-1 rounded-full border ${data?.actionsTotal ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-white border-sky-100 text-slate-700'}`}>{dash(data?.actionsTotal)} priority actions</span>
            {!team && <span className="px-2.5 py-1 rounded-full bg-white border border-sky-100 text-slate-700">Scorecard {score === null ? '—' : `${Math.round(score)}/100`}</span>}
          </div>
        </div>
        <div className="rounded-2xl bg-[#0c4a6e] text-white p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-widest text-sky-200">{nextClass?.status === 'live' ? 'Live now' : 'Next class'}</div>
            {nextClass ? (
              <>
                <div className="text-base font-extrabold mt-1 leading-snug">{nextClass.title}</div>
                <div className="text-xs text-sky-100 mt-0.5">{fmtMin(nextClass.startMin)} – {fmtMin(nextClass.endMin)}{nextClass.topic ? ` · ${nextClass.topic}` : ''}</div>
              </>
            ) : <div className="text-sm font-semibold mt-1 text-sky-100">{classes ? 'No more classes today' : 'Loading…'}</div>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => open('session_room')} className="flex-1 px-3 py-2 rounded-xl bg-white text-sky-900 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-sky-50"><PlayCircle className="w-4 h-4" />{nextClass?.status === 'live' ? 'Open class' : 'Start next class'}</button>
            <button type="button" onClick={() => document.getElementById('tf-today-classes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer">Today's plan</button>
          </div>
        </div>
      </div>

      {topSlot}

      {/* Upcoming events & placement drives (hidden when there are none) */}
      <UpcomingEventsCard compact title="Upcoming events & placement drives" />

      {/* Period */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-extrabold text-slate-800 mr-1">Performance</span>
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-sky-50 border border-sky-100">
          {PERIODS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setPeriod(id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${period === id ? 'bg-white text-sky-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{label}</button>
          ))}
        </div>
        {period === 'custom' && (
          <span className="flex items-center gap-1.5 text-xs">
            <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs" />
            <span className="text-slate-400">to</span>
            <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs" />
          </span>
        )}
        <button type="button" onClick={() => { load(); loadToday(); }} title="Refresh" className="ml-auto p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">⚠ {error}</div>}

      {/* Four metric groups */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card title="Batches" icon={Layers}>
          <Metric label="New batches" hint={t.newBatches ? `Monthly target ${t.newBatches}` : ''} value={dash(k.newBatches)} onClick={() => open('batches')} />
          <Metric label="Upcoming batches" hint="Scheduled to start" value={dash(k.upcomingBatches)} onClick={() => open('batches')} />
          <Metric label="Active batches" hint="In delivery" value={dash(k.activeBatches)} onClick={() => open('batches')} />
          <Metric label="Completed batches" value={dash(k.completedBatches)} onClick={() => open('batches')} />
        </Card>
        <Card title="Students" icon={GraduationCap}>
          <Metric label="New students" hint="Allocated to you" value={dash(k.newStudents)} onClick={() => open('students')} />
          <Metric label="Active students" hint="In training, not on break" value={dash(k.activeStudents)} onClick={() => open('students')} />
          <Metric label="Training completed" value={dash(k.trainingCompleted)} onClick={() => open('students')} />
          <Metric label="Due to complete this month" hint="Agreed deadline this month" value={dash(k.dueThisMonth)} onClick={() => open('students')} />
          <Metric label="Near completion" hint="85%+ syllabus" value={dash(k.nearCompletion)} onClick={() => open('syllabus_map')} />
          <Metric label="Overdue students" hint="Past agreed deadline" value={dash(k.overdueStudents)} tone={k.overdueStudents ? 'text-rose-600' : 'text-slate-900'} onClick={() => open('students')} />
          <Metric label="Need support" hint="Attendance, scores or mock" value={dash(k.needSupport)} tone={k.needSupport ? 'text-amber-600' : 'text-slate-900'} onClick={() => open('revision')} />
        </Card>
        <Card title="Certification & placement" icon={Award}>
          <Metric label="Appeared for CPC / exam" value={dash(k.appeared)} onClick={() => open('placement')} />
          <Metric label="Certified" value={dash(k.certified)} tone="text-emerald-600" onClick={() => open('placement')} />
          <Metric label="Pass rate" hint="Certified ÷ appeared" value={k.passRate === null || k.passRate === undefined ? '—' : `${k.passRate}%`} onClick={() => open('placement')} />
          <Metric label="Placed" hint="All time" value={dash(k.placed)} onClick={() => open('placement')} />
        </Card>
        <Card title="My work" icon={Clock}>
          <Metric label="Teaching hours" hint={t.teachingHours ? `Monthly target ${t.teachingHours} h` : ''} value={dash(k.teachingHours)} onClick={() => open('incentives')} />
          <Metric label="Demos conducted" hint={k.demoCandidates ? `${k.demoCandidates} candidates` : ''} value={dash(k.demosConducted)} onClick={() => open('demos')} />
          <Metric label="Demo admissions" value={dash(k.demoAdmissions)} onClick={() => open('demos')} />
          <Metric label="Mock interviews" value={dash(k.mockInterviews)} onClick={() => open('mock_interviews')} />
          <Metric label="Student rating" hint={k.ratingCount ? `${k.ratingCount} session ratings` : 'No ratings yet'} value={k.rating ? `${k.rating}/5` : '—'} onClick={() => open('scorecard')} />
          <Metric label="Scorecard" hint="Weighted performance score" value={score === null ? '—' : `${Math.round(score)}/100`} tone="text-sky-700" onClick={() => open('scorecard')} />
        </Card>
      </div>

      {/* Hours + deadline status */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card title="Teaching hours · last 6 weeks" icon={Clock} className="lg:col-span-3" action={<LinkBtn onClick={() => open('incentives')}>Details</LinkBtn>}>
          <div className="flex items-end gap-3 h-44 pt-4">
            {(data?.weekly || []).map((w) => (
              <div key={w.week} className="flex-1 flex flex-col items-center justify-end h-full gap-1.5">
                <span className="text-[11px] font-bold text-slate-700">{w.hours}</span>
                <div className="w-full max-w-[44px] rounded-t-lg bg-gradient-to-t from-sky-600 to-cyan-400" style={{ height: `${Math.max(2, (w.hours / maxWeek) * 100)}%` }} />
                <span className="text-[10px] text-slate-400 whitespace-nowrap">{shortDate(w.week)}</span>
              </div>
            ))}
          </div>
          <p className="text-[10.5px] text-slate-400 mt-2">Week starting Monday · from your class start and end times · monthly target {t.teachingHours || 90} h.</p>
        </Card>
        <Card title="My students by deadline" icon={Target} className="lg:col-span-2" action={<LinkBtn onClick={() => open('students')}>Students</LinkBtn>}>
          <div className="text-3xl font-black text-slate-900">{dash(data?.totalStudents)}<span className="text-xs font-semibold text-slate-400 ml-1.5">students</span></div>
          <div className="flex h-3 rounded-full overflow-hidden bg-slate-100 mt-3">
            {DEADLINE.map(([key, , color]) => {
              const n = data?.statusCounts?.[key] || 0;
              return n ? <div key={key} title={`${n}`} style={{ width: `${(n / Math.max(1, statusTotal)) * 100}%`, background: color }} /> : null;
            })}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-4">
            {DEADLINE.map(([key, label, color]) => (
              <div key={key} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-slate-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />{label}</span>
                <b className="text-slate-900">{data?.statusCounts?.[key] ?? 0}</b>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Priority actions + targets */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card title="Priority actions" icon={AlertTriangle} className="lg:col-span-3"
          action={actions.length > 6 ? <LinkBtn onClick={() => setShowAllActions((v) => !v)}>{showAllActions ? 'Show less' : `All ${data?.actionsTotal}`}</LinkBtn> : null}>
          {!data ? <p className="text-xs text-slate-400 py-3">Loading…</p> : actions.length === 0 ? (
            <p className="text-xs text-emerald-700 font-semibold py-3 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />Nothing needs your attention right now.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {(showAllActions ? actions : actions.slice(0, 6)).map((a, i) => (
                <button key={i} type="button" onClick={() => open(a.nav)} className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-sky-50/60 rounded-lg px-1 cursor-pointer">
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border shrink-0 ${LEVEL[a.level]?.[1]}`}>{LEVEL[a.level]?.[0]}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-bold text-slate-900 truncate">{a.title}</span>
                    {a.sub && <span className="block text-[11px] text-slate-500 truncate">{a.sub}</span>}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </Card>
        <Card title="Targets this month" icon={Target} className="lg:col-span-2">
          <div className="space-y-3 pt-1">
            {(data?.monthTargets || []).map((m) => {
              const pct = m.target ? Math.min(100, Math.round((m.value / m.target) * 100)) : 0;
              const color = pct >= 90 ? 'bg-emerald-500' : pct >= 50 ? 'bg-sky-500' : 'bg-amber-500';
              return (
                <div key={m.key}>
                  <div className="flex justify-between text-xs"><span className="font-semibold text-slate-600">{m.label}</span><b className="text-slate-900 tabular-nums">{m.value}<span className="text-slate-400 font-semibold">/{m.target}</span></b></div>
                  <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden"><div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} /></div>
                </div>
              );
            })}
          </div>
          <p className="text-[10.5px] text-slate-400 mt-3">Targets are set by the Head of Training.</p>
        </Card>
      </div>

      {/* Batch delivery + today's classes */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card title="Batch delivery · syllabus covered" icon={Layers} className="lg:col-span-3" action={<LinkBtn onClick={() => open('batches')}>Batches</LinkBtn>}>
          {!data ? <p className="text-xs text-slate-400 py-3">Loading…</p> : data.delivery.length === 0 ? <p className="text-xs text-slate-500 py-3">No active batches.</p> : (
            <div className="space-y-2.5 pt-1">
              {data.delivery.map((b) => (
                <button key={b.batch} type="button" onClick={() => open('syllabus_map')} className="w-full grid grid-cols-[minmax(0,180px)_1fr_44px] items-center gap-3 text-left cursor-pointer group">
                  <span className="text-[11.5px] font-semibold text-slate-700 truncate group-hover:text-sky-800" title={b.batch}>{b.batch}</span>
                  <span className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full rounded-full ${b.behind ? 'bg-rose-500' : 'bg-sky-600'}`} style={{ width: `${b.pct}%` }} /></span>
                  <span className={`text-[11.5px] font-black text-right ${b.behind ? 'text-rose-600' : 'text-slate-800'}`}>{b.pct}%</span>
                </button>
              ))}
              <p className="text-[10.5px] text-slate-400 pt-1">Red = behind the batch's schedule.</p>
            </div>
          )}
        </Card>
        <div id="tf-today-classes" className="lg:col-span-2 scroll-mt-24">
          <Card title="Today's classes" icon={CalendarDays} action={<LinkBtn onClick={() => open('my_calendar')}>Calendar</LinkBtn>}>
            {classes === null ? <p className="text-xs text-slate-400 py-3">Loading…</p> : classes.length === 0 ? <p className="text-xs text-slate-500 py-3">Nothing scheduled for today.</p> : (
              <div className="space-y-2 pt-1">
                {classes.map((e) => {
                  const demo = e.type === 'demo';
                  const Icon = demo ? Presentation : e.type === 'one_on_one' ? Star : Video;
                  return (
                    <div key={e.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-sky-50/60 border border-sky-100">
                      <span className="w-14 shrink-0 text-center"><span className="block text-xs font-black text-sky-800">{fmtMin(e.startMin).split(' ')[0]}</span><span className="block text-[10px] font-bold text-sky-600">{fmtMin(e.startMin).split(' ')[1]}</span></span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-bold text-slate-900 truncate">{e.title}</span>
                        {team && e.trainerName && (
                          <span className="inline-flex items-center gap-1 mt-0.5 mb-0.5 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-700 max-w-full truncate" title="Trainer taking this class">
                            👤 {e.trainerName}{e.coverFor ? ` (covering ${e.coverFor})` : ''}
                          </span>
                        )}
                        <span className="block text-[11px] text-slate-500 truncate">{demo ? 'Demo' : e.type === 'one_on_one' ? '1:1 session' : e.coverFor ? `Substitute for ${e.coverFor}` : e.scheduledClassId ? e.topic : 'Regular class'}{e.course ? ` · ${e.course}` : ''}</span>
                      </span>
                      {e.status === 'done' ? <span className="text-[10px] font-black px-2 py-1 rounded-lg bg-emerald-100 text-emerald-700">Done</span>
                        : e.status === 'missed' ? <span className="text-[10px] font-black px-2 py-1 rounded-lg bg-amber-100 text-amber-800">Missed</span>
                          : e.status === 'cancelled' ? <span className="text-[10px] font-black px-2 py-1 rounded-lg bg-slate-100 text-slate-500">Cancelled</span>
                          : (
                            <button type="button" onClick={() => open(demo ? 'demos' : e.scheduledClassId ? 'my_calendar' : 'session_room')}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${e.status === 'live' ? 'bg-rose-600 text-white' : 'bg-sky-700 hover:bg-sky-800 text-white'}`}>
                              <Icon className="w-3.5 h-3.5" />{e.status === 'live' ? 'Live' : demo ? 'Open' : 'Start'}
                            </button>
                          )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
