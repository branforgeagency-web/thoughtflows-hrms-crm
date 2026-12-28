import React, { useCallback, useEffect, useState } from 'react';
import SolutionVoice from './SolutionVoice';
import { AlertTriangle, ArrowRight, Bell, BookOpen, Bookmark, BookmarkCheck, Calendar, CalendarClock, CheckCircle2, ClipboardList, CreditCard, GraduationCap, HelpCircle, History, Layers, Lightbulb, MessageSquare, RefreshCw, Trophy, Users, Video } from 'lucide-react';
import {
  getStudentToday, getStudentAttendanceHub, getStudentProgressHub, getStudentExamsHub, toggleQuestionBookmark, getStudentExtraTrainers
} from '../services/api';

// Student Portal — the items that were missing from the 8 student sections.
//   TodayHub        (Dashboard)            today's classes, upcoming schedule, today's tasks, announcements, exams, quick access
//   AttendanceHub   (Academic Performance) subject-wise, online/offline, live minutes, missed, additional & revision, eligibility alerts
//   ProgressHub     (Topics & Revision)    additional & repeated classes, learning history, weak subjects, recommendations
//   ExamsHub        (Test Series)          performance history, All India / chapter / full-length, incorrect review, bookmarks
//   ExtraTrainers   (My Trainers)          subject-specific, practical & revision trainers
//   LEARNING_CATEGORIES + matchLearningCategory (My Learning) subject categories

const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const fmtDay = (ymd) => { if (!ymd) return ''; const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00`); return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
const Box = ({ title, icon: Icon, iconTone = 'bg-teal-50 text-[#0d9488] border-teal-100', right, children, className = '' }) => (
  <div className={`st-card rounded-2xl p-5 flex flex-col ${className}`}>
    {(title || right) && (
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2.5">
          {Icon && (
            <span className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${iconTone}`}>
              <Icon className="w-4 h-4" />
            </span>
          )}
          <span>{title}</span>
        </h3>
        {right}
      </div>
    )}
    {children}
  </div>
);
const None = ({ children }) => <p className="text-xs text-slate-400 py-3 text-center">{children}</p>;
const Chip = ({ tone = 'slate', children }) => {
  const t = { slate: 'bg-slate-100 text-slate-700', teal: 'bg-teal-50 text-teal-700', red: 'bg-rose-50 text-rose-700', amber: 'bg-amber-50 text-amber-800', green: 'bg-emerald-50 text-emerald-700', violet: 'bg-violet-50 text-violet-700', blue: 'bg-sky-50 text-sky-700', gray: 'bg-slate-100 text-slate-500' }[tone];
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${t}`}>{children}</span>;
};
const toneOf = (v, good = 75, ok = 60) => (v === null || v === undefined ? 'gray' : v >= good ? 'green' : v >= ok ? 'amber' : 'red');
function useLoad(fn) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setError(''); fn().then(setData).catch((e) => setError(errOf(e))); }, [fn]);
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}

// ======================================================= 1. Dashboard
export function TodayHub({ go }) {
  const { data, error } = useLoad(getStudentToday);
  const [taskFilter, setTaskFilter] = useState('All');
  if (error) return null;
  if (!data) return <Box><None>Loading today…</None></Box>;
  const quick = [
    ['classes', 'Classes', Calendar],
    ['lms', 'My Learning', BookOpen],
    ['test-series', 'Test Series', Trophy],
    ['my-syllabus', 'My Syllabus', Layers],
    ['connect', 'TF Connect', MessageSquare],
    ['trainers', 'My Trainers', Users],
    ['payments', 'Fees', CreditCard],
    ['certification', 'Career', GraduationCap],
    ['help', 'Help', HelpCircle]
  ];
  const taskTag = (title = '') => {
    if (/exam/i.test(title)) return { label: 'Exam', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' };
    if (/daily/i.test(title)) return { label: 'Daily', cls: 'bg-amber-50 text-amber-800 border-amber-200/80' };
    return { label: 'Practice', cls: 'bg-teal-50 text-[#0f766e] border-teal-200/80' };
  };
  const taskCategories = Array.from(new Set(data.tasks.map((t) => taskTag(t.title).label)));
  const visibleTasks = taskFilter === 'All'
    ? data.tasks
    : data.tasks.filter((t) => taskTag(t.title).label === taskFilter);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Primary Column: Actionable Tasks + Class Schedule */}
      <div className="xl:col-span-7 flex flex-col gap-5 min-w-0">
        <Box
          title="Learning & practice tasks"
          icon={ClipboardList}
          iconTone="bg-indigo-50 text-indigo-600 border-indigo-200/70"
          right={<Chip tone={data.tasks.length ? 'blue' : 'green'}>{data.tasks.length ? `${data.tasks.length} pending` : 'All clear'}</Chip>}
        >
          {data.tasks.length > 0 && taskCategories.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {['All', ...taskCategories].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTaskFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    taskFilter === cat
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {visibleTasks.length ? (
            <div className="space-y-1.5 max-h-[296px] overflow-y-auto overscroll-contain [scrollbar-gutter:stable] pr-1">
              {visibleTasks.map((t, i) => {
                const tag = taskTag(t.title);
                const cleanTitle = String(t.title || '').replace(/^Take:\s*/i, '');
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => go(t.go)}
                    className="w-full text-left flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl border border-slate-200/60 bg-slate-50/50 hover:bg-white hover:border-slate-300 transition cursor-pointer group"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-[#0d9488] shrink-0" />
                      <span className="text-xs font-semibold text-slate-800 truncate">{cleanTitle}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${tag.cls}`}>{tag.label}</span>
                      {t.due && <span className="text-[10.5px] text-amber-700 font-bold">by {fmtDay(t.due)}</span>}
                      <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-700 transition" />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/60 py-5 px-3 text-center text-xs font-semibold text-emerald-800">
              All tasks done for today 🎉
            </div>
          )}
        </Box>

        <Box
          title="Class schedule"
          icon={Video}
          iconTone="bg-teal-50 text-[#0d9488] border-teal-200/70"
          right={(
            <div className="flex items-center gap-2">
              {data.liveNow.length > 0 && (
                <button
                  type="button"
                  onClick={() => go('classes')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] font-extrabold transition cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  LIVE · Join →
                </button>
              )}
              <button type="button" onClick={() => go('classes')} className="text-[11px] font-bold text-[#0d9488] hover:text-[#0f766e] cursor-pointer">
                Full calendar →
              </button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Today</div>
              {data.todayClasses.length ? (
                <div className="space-y-2">
                  {data.todayClasses.map((c, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50/90 border border-slate-200/70 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{c.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">{c.kind}{c.with ? ` · ${c.with}` : ''}</div>
                      </div>
                      <div className="text-right shrink-0 flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-700 st-tabular">{c.time}</span>
                        {c.live ? <Chip tone="red">LIVE</Chip> : c.over ? <Chip tone="gray">Over</Chip> : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50/70 border border-dashed border-slate-200 py-3 px-3 text-center text-xs text-slate-400">
                  No class scheduled today.
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Upcoming this week</div>
              {data.upcoming.length ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {data.upcoming.slice(0, 4).map((c, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/70 border border-slate-200/60 px-3 py-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded-md bg-white border border-slate-200/80 text-slate-700 font-bold text-[10px] shrink-0">{fmtDay(c.date)}</span>
                        <span className="text-slate-700 font-semibold truncate">{c.title}</span>
                      </div>
                      <span className="text-slate-500 font-semibold shrink-0 st-tabular">{c.time}</span>
                    </div>
                  ))}
                </div>
              ) : <None>Nothing scheduled this week.</None>}
            </div>
          </div>
        </Box>
      </div>

      {/* Secondary Rail: Fee Alert, Exams, Announcements, Quick Access */}
      <div className="xl:col-span-5 flex flex-col gap-5 min-w-0">
        {data.fee.pending > 0 && (
          <button
            type="button"
            onClick={() => go('payments')}
            className="w-full flex items-center justify-between gap-3 rounded-2xl bg-amber-50 hover:bg-amber-100/80 border border-amber-200/90 px-4 py-3.5 text-left transition cursor-pointer shadow-xs"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-amber-950 truncate">
                  Fee reminder: ₹{Number(data.fee.pending).toLocaleString('en-IN')} pending
                </div>
                <div className="text-[11px] text-amber-800/80 truncate">
                  {data.fee.nextDueDate ? `Due ${fmtDay(data.fee.nextDueDate)}` : 'Pending with accounts'}
                </div>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-amber-900 text-white text-[11px] font-bold shrink-0">Pay →</span>
          </button>
        )}

        <Box
          title="Exams & mock interviews"
          icon={CalendarClock}
          iconTone="bg-violet-50 text-violet-600 border-violet-200/70"
          right={data.exams.length > 0 ? <Chip tone="violet">{data.exams.length} booked</Chip> : null}
        >
          {data.exams.length ? (
            <div className="space-y-1.5">
              {data.exams.slice(0, 4).map((x, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/80 border border-slate-200/60 px-3 py-2 text-[11px]">
                  <span className="text-slate-700 truncate"><b>{x.kind}</b> · {x.title}{x.with ? ` · ${x.with}` : ''}</span>
                  <span className="text-slate-500 font-semibold shrink-0 st-tabular">{fmtDay(x.date)} {x.time || ''}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-1">No exam or mock interview booked.</p>
          )}
        </Box>

        <Box
          title="Announcements"
          icon={Bell}
          iconTone="bg-amber-50 text-amber-600 border-amber-200/70"
          right={data.announcements.length > 0 ? <Chip tone="amber">{data.announcements.length} new</Chip> : null}
        >
          {data.announcements.length ? (
            <div className="space-y-2 max-h-[200px] overflow-y-auto overscroll-contain pr-1">
              {data.announcements.map((a, i) => (
                <div key={i} className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3">
                  <div className="text-xs font-bold text-slate-900">{a.title}</div>
                  <div className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">{a.message}</div>
                  <div className="text-[10px] text-slate-400 mt-1">{a.by} · {fmtDay(a.at)}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-1">No announcements from your trainer yet.</p>
          )}
        </Box>

        <Box title="Quick access" icon={Layers} iconTone="bg-slate-100 text-slate-700 border-slate-200/80">
          <div className="grid grid-cols-3 gap-2">
            {quick.map(([id, l, QIcon]) => (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                className="flex flex-col items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl bg-slate-50/90 hover:bg-slate-900 hover:text-white border border-slate-200/80 text-[11px] font-bold text-slate-700 transition cursor-pointer group min-w-0"
              >
                <QIcon className="w-3.5 h-3.5 text-[#0d9488] group-hover:text-teal-300 transition shrink-0" />
                <span className="truncate w-full text-center">{l}</span>
              </button>
            ))}
          </div>
        </Box>
      </div>
    </div>
  );
}

// ======================================================= 7. Attendance
export function AttendanceHub() {
  const { data, error, load } = useLoad(getStudentAttendanceHub);
  const [tab, setTab] = useState('daily');
  if (error) return <Box title="Attendance"><None>{error}</None></Box>;
  if (!data) return <Box title="Attendance"><None>Loading attendance…</None></Box>;
  const t = data.totals;
  const TABS = [['daily', 'Daily'], ['subject', 'Subject-wise'], ['missed', `Missed (${data.missed.length})`], ['additional', `Additional (${data.additional.length})`], ['revision', `Revision (${data.revision.length})`]];
  return (
    <Box title="Attendance management" icon={ClipboardList} right={<button type="button" onClick={load} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><RefreshCw className="w-3.5 h-3.5 text-slate-500" /></button>}>
      {data.alerts.map((a, i) => (
        <div key={i} className={`mb-2 flex items-start gap-2 rounded-xl px-3 py-2 text-[11.5px] font-semibold ${a.level === 'red' ? 'bg-rose-50 border border-rose-200 text-rose-800' : 'bg-amber-50 border border-amber-200 text-amber-900'}`}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{a.text}</div>
      ))}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3">
        {[['Attendance', t.pct === null ? '—' : `${t.pct}%`, toneOf(t.pct, data.eligibilityPct)], ['Classes attended', `${t.attended}/${t.classes}`, 'slate'], ['Avg live minutes', t.avgLiveMinutes ?? '—', 'slate'], ['Additional classes', t.additional, 'slate'], ['Eligibility', t.eligible === null ? '—' : t.eligible ? 'Eligible' : 'Below 75%', t.eligible === false ? 'red' : 'green']].map(([l, v, tone]) => (
          <div key={l} className="rounded-2xl border border-slate-200 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">{l}</div><div className={`text-lg font-black ${tone === 'red' ? 'text-rose-600' : tone === 'amber' ? 'text-amber-600' : tone === 'green' ? 'text-emerald-600' : 'text-slate-900'}`}>{v}</div></div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {data.modeSplit.map((m) => <div key={m.mode} className="rounded-xl bg-slate-50 px-3 py-2 text-[11px]"><b>{m.mode} classes:</b> {m.attended}/{m.classes} attended {m.pct !== null && <Chip tone={toneOf(m.pct)}>{m.pct}%</Chip>}</div>)}
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">{TABS.map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${tab === k ? 'bg-[#0d9488] text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>)}</div>
      <div className="max-h-[360px] overflow-y-auto">
        {tab === 'daily' && (data.daily.length ? data.daily.map((d, i) => (
          <div key={i} className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]">
            <span className="truncate"><b>{fmtDay(d.date)}</b> · {d.topic || d.batch} <span className="text-slate-400">· {d.subject}</span></span>
            <span className="flex items-center gap-1 shrink-0">{d.type === 'Additional' && <Chip tone="violet">Extra</Chip>}<Chip tone="blue">{d.mode}{d.liveMinutes != null ? ` · ${d.liveMinutes} min` : ''}</Chip><Chip tone={/present/i.test(d.status) ? 'green' : /late/i.test(d.status) ? 'amber' : 'red'}>{d.status}</Chip></span>
          </div>
        )) : <None>No attendance recorded yet.</None>)}
        {tab === 'subject' && (data.bySubject.length ? data.bySubject.map((s) => (
          <div key={s.subject} className="py-1.5">
            <div className="flex justify-between text-[11.5px]"><b className="text-slate-800">{s.subject}</b><span>{s.attended}/{s.classes} · <b>{s.pct}%</b></span></div>
            <div className="h-2 rounded-full bg-slate-100 mt-1"><div className={`h-2 rounded-full ${s.pct >= 75 ? 'bg-emerald-500' : s.pct >= 60 ? 'bg-amber-400' : 'bg-rose-500'}`} style={{ width: `${s.pct || 0}%` }} /></div>
          </div>
        )) : <None>No subject data yet.</None>)}
        {tab === 'missed' && (data.missed.length ? data.missed.map((d, i) => <div key={i} className="py-1.5 border-b border-slate-100 text-[11.5px]"><b>{fmtDay(d.date)}</b> · {d.topic || d.batch} · {d.trainer} <span className="text-rose-600 font-bold">· {d.status}</span></div>) : <None>No missed classes 👏</None>)}
        {tab === 'additional' && (data.additional.length ? data.additional.map((d, i) => <div key={i} className="py-1.5 border-b border-slate-100 text-[11.5px]"><b>{fmtDay(d.date)}</b> · {d.batch} · {d.topic} · {d.trainer} <Chip tone={/present|late/i.test(d.status) ? 'green' : 'red'}>{d.status}</Chip></div>) : <None>No additional classes attended.</None>)}
        {tab === 'revision' && (data.revision.length ? data.revision.map((d, i) => <div key={i} className="py-1.5 border-b border-slate-100 text-[11.5px]"><b>{fmtDay(d.date)}</b> · {d.title} · {d.trainer} <Chip tone="violet">{d.status}</Chip></div>) : <None>No revision sessions yet.</None>)}
      </div>
    </Box>
  );
}

// ======================================================= 5. Syllabus & progress extras
export function ProgressHub({ go }) {
  const { data, error } = useLoad(getStudentProgressHub);
  const [tab, setTab] = useState('recs');
  if (error) return null;
  if (!data) return <Box><None>Loading your progress…</None></Box>;
  const TABS = [['recs', `Recommendations (${data.recommendations.length})`], ['weak', `Weak subjects (${data.weak.length})`], ['additional', `Additional & repeated (${data.additional.length + data.repeated.length})`], ['history', 'Learning history']];
  return (
    <Box title="Personal progress & recommendations" icon={Lightbulb}>
      <div className="flex flex-wrap gap-1.5 mb-3">{TABS.map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${tab === k ? 'bg-[#0d9488] text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>)}</div>
      <div className="max-h-[380px] overflow-y-auto">
        {tab === 'recs' && (data.recommendations.length ? data.recommendations.map((r, i) => (
          <button key={i} type="button" onClick={() => go && go(r.go)} className="w-full text-left rounded-2xl border border-teal-100 bg-teal-50/40 hover:bg-teal-50 p-3 mb-2 cursor-pointer">
            <div className="text-xs font-black text-slate-900">{r.title}</div><div className="text-[11px] text-slate-600 mt-0.5">{r.detail}</div>
          </button>
        )) : <None>You're on track — keep going!</None>)}
        {tab === 'weak' && (data.subjects.length ? data.subjects.map((s) => (
          <div key={s.subject} className="py-1.5">
            <div className="flex justify-between text-[11.5px]"><b className="text-slate-800">{s.subject}</b><Chip tone={toneOf(s.pct, 75, 60)}>{s.pct}%{s.pct < 60 ? ' · weak' : ''}</Chip></div>
            <div className="text-[10.5px] text-slate-400">{s.chapters.join(', ')}</div>
          </div>
        )) : <None>Take tests to see your subject strengths.</None>)}
        {tab === 'additional' && (
          <div className="space-y-3">
            <div><div className="text-[10.5px] font-bold uppercase text-slate-400 mb-1">Additional classes (other batches)</div>
              {data.additional.length ? data.additional.map((a, i) => <div key={i} className="text-[11.5px] py-1 border-b border-slate-100"><b>{fmtDay(a.date)}</b> · {a.batch}{a.topic ? ` · ${a.topic}` : ''} · {a.trainer}</div>) : <None>None yet — request a seat in another batch from All India Classes.</None>}</div>
            <div><div className="text-[10.5px] font-bold uppercase text-slate-400 mb-1">Repeated topics</div>
              {data.repeated.length ? data.repeated.map((r, i) => <div key={i} className="text-[11.5px] py-1 border-b border-slate-100">{r.topic} <Chip tone="amber">{r.times}×</Chip></div>) : <None>No repeated topics.</None>}</div>
            <div><div className="text-[10.5px] font-bold uppercase text-slate-400 mb-1">Revision sessions</div>
              {data.revisions.length ? data.revisions.map((r, i) => <div key={i} className="text-[11.5px] py-1 border-b border-slate-100"><b>{fmtDay(r.date)}</b> · {r.title} · {r.trainer} <Chip tone="violet">{r.status}</Chip></div>) : <None>No revision sessions.</None>}</div>
          </div>
        )}
        {tab === 'history' && (data.history.length ? (
          <div className="relative pl-4 border-l-2 border-slate-100 space-y-2">
            {data.history.map((h, i) => (
              <div key={i} className="relative"><span className={`absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full ${{ green: 'bg-emerald-500', red: 'bg-rose-500', blue: 'bg-sky-500', amber: 'bg-amber-400', violet: 'bg-violet-500', gray: 'bg-slate-300' }[h.tone]}`} />
                <div className="text-[11.5px]"><b>{fmtDay(h.date)}</b> · <span className="text-slate-500">{h.kind}</span> · {h.text}</div></div>
            ))}
          </div>
        ) : <None>Your learning history will appear here.</None>)}
      </div>
    </Box>
  );
}

// ======================================================= 6. Practice & examinations extras
export function ExamsHub() {
  const { data, error, load } = useLoad(getStudentExamsHub);
  const [tab, setTab] = useState('history');
  const [busy, setBusy] = useState('');
  if (error) return <Box title="Exams"><None>{error}</None></Box>;
  if (!data) return <Box title="Exams"><None>Loading your results…</None></Box>;
  const toggle = async (q) => { setBusy(`${q.assessmentId}|${q.qIndex}`); try { await toggleQuestionBookmark(q.assessmentId, q.qIndex); load(); } catch (_) { /* ignore */ } setBusy(''); };
  const letter = (i) => (i === null || i === undefined || i < 0 ? '—' : String.fromCharCode(65 + i));
  const QCard = ({ q, showYours = true }) => (
    <div className="rounded-2xl border border-slate-200 p-3 mb-2">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[10.5px] text-slate-400">{q.test}{q.chapter ? ` · ${q.chapter}` : ''}{q.date ? ` · ${fmtDay(q.date)}` : ''}</div>
        <button type="button" disabled={busy === `${q.assessmentId}|${q.qIndex}`} onClick={() => toggle(q)} title={q.bookmarked !== false ? 'Remove bookmark' : 'Bookmark'} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
          {q.bookmarked === false ? <Bookmark className="w-4 h-4 text-slate-400" /> : <BookmarkCheck className="w-4 h-4 text-[#0d9488]" />}
        </button>
      </div>
      <div className="text-xs font-bold text-slate-900 mt-1">{q.question}</div>
      <div className="mt-1.5 space-y-0.5">
        {(q.options || []).map((o, i) => (
          <div key={i} className={`text-[11.5px] px-2 py-1 rounded-lg ${i === q.correctAnswer ? 'bg-emerald-50 text-emerald-800 font-bold' : showYours && i === q.yourAnswer ? 'bg-rose-50 text-rose-700 line-through' : 'text-slate-600'}`}>{letter(i)}. {o}</div>
        ))}
      </div>
      {showYours && <div className="text-[10.5px] mt-1"><span className="text-rose-600 font-bold">Your answer: {letter(q.yourAnswer)}</span> · <span className="text-emerald-700 font-bold">Correct: {letter(q.correctAnswer)}</span></div>}
      {q.rationale && <div className="text-[11px] text-slate-600 mt-1 bg-slate-50 rounded-lg px-2 py-1"><b>Why:</b> {q.rationale}<SolutionVoice question={{ source: 'test', id: q.assessmentId, index: q.qIndex }} solution={q.rationale} /></div>}
    </div>
  );
  const TABS = [['history', 'Performance history'], ['incorrect', `Incorrect answers (${data.incorrect.length})`], ['bookmarks', `Bookmarked (${data.bookmarks.length})`]];
  return (
    <Box title="Examinations — results, review & bookmarks" icon={GraduationCap}>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
        {data.byKind.map((k) => <div key={k.kind} className="rounded-2xl border border-slate-200 p-3"><div className="text-[10px] font-bold uppercase text-slate-400">{k.kind}</div><div className="text-lg font-black text-slate-900">{k.attempts}</div><div className="text-[10.5px] text-slate-500">{k.avg !== null ? `avg ${k.avg}% · best ${k.best}%` : 'not attempted'}</div></div>)}
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">{TABS.map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${tab === k ? 'bg-[#0d9488] text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>)}</div>
      <div className="max-h-[440px] overflow-y-auto">
        {tab === 'history' && (data.history.length ? (
          <>
            <div className="flex items-end gap-1 h-24 mb-2">{[...data.history].reverse().slice(-30).map((h, i) => <div key={i} title={`${h.test}: ${h.pct}%`} className={`flex-1 rounded-t ${h.pct >= 75 ? 'bg-emerald-500' : h.pct >= 60 ? 'bg-amber-400' : 'bg-rose-500'}`} style={{ height: `${Math.max(4, h.pct || 0)}%` }} />)}</div>
            {data.history.map((h) => <div key={h.attemptId} className="flex justify-between gap-2 py-1.5 border-b border-slate-100 text-[11.5px]"><span className="truncate"><b>{fmtDay(h.date)}</b> · {h.test} <Chip tone="blue">{h.kind}</Chip>{h.level ? <Chip tone="violet">Level {h.level}</Chip> : null}</span><Chip tone={toneOf(h.pct, 75, 60)}>{h.score}/{h.total} · {h.pct}%</Chip></div>)}
          </>
        ) : <None>No tests taken yet.</None>)}
        {tab === 'incorrect' && (data.incorrect.length ? data.incorrect.map((q) => <QCard key={`${q.assessmentId}|${q.qIndex}`} q={{ ...q, bookmarked: q.bookmarked }} />) : <None>No incorrect answers to review (or results not released yet).</None>)}
        {tab === 'bookmarks' && (data.bookmarks.length ? data.bookmarks.map((q) => <QCard key={`${q.assessmentId}|${q.qIndex}`} q={{ ...q, bookmarked: true }} showYours={false} />) : <None>Bookmark questions from "Incorrect answers" to revise them later.</None>)}
      </div>
    </Box>
  );
}

// ======================================================= 3. Subject-specific, practical & revision trainers
export function ExtraTrainers() {
  const { data, error } = useLoad(getStudentExtraTrainers);
  if (error || !data) return null;
  const Section = ({ title, list, empty }) => (
    <div>
      <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{title}</div>
      {list.length ? list.map((t, i) => (
        <div key={i} className="flex items-start justify-between gap-2 py-1.5 border-b border-slate-100">
          <div><div className="text-xs font-bold text-slate-900">{t.name}</div><div className="text-[10.5px] text-slate-500">{[t.branch, t.expertise, (t.languages || []).join(', ')].filter(Boolean).join(' · ')}</div></div>
          <div className="text-right shrink-0"><Chip tone="teal">{t.role}</Chip>{t.last && <div className="text-[10px] text-slate-400 mt-0.5">last {fmtDay(t.last)}</div>}</div>
        </div>
      )) : <None>{empty}</None>}
    </div>
  );
  return (
    <Box title="Subject-specific, practical & revision trainers" icon={BookOpen}>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Section title="Subject-specific trainers" list={data.subject} empty="Subject pods not set up yet." />
        <Section title="Practical / mock interview trainers" list={data.practical} empty="No practical sessions yet." />
        <Section title="Revision trainers" list={data.revision} empty="No revision sessions yet." />
      </div>
    </Box>
  );
}

// ======================================================= 4. My Learning — subject categories
export const LEARNING_CATEGORIES = [
  ['All', null],
  ['Launchpad', /launch|orientation|foundation|getting started|induction|basics of medical coding/i],
  ['Anatomy', /anatom|physiolog|terminolog|body system/i],
  ['CPT — Procedure Coding', /\bcpt\b|procedure|surgery|e\/?m\b|modifier|radiology|patholog|anesthes/i],
  ['ICD — Diagnosis Coding', /\bicd\b|diagnos|neoplasm|diabet|chapter/i],
  ['HCPCS', /hcpcs|level ii/i],
  ['Medical Billing & RCM', /billing|rcm|revenue cycle|claim|denial|insurance/i],
  ['Live Chart Coding', /chart|case stud|scenario|live coding|codivia/i],
  ['Auditing & Quality', /audit|quality|compliance|cpma|hipaa/i],
  ['Subject PDFs', /\.pdf$|\bpdf\b/i],
  ['Recorded classes', /record|session video|class video/i],
  ['Self-learning videos', /video|mp4|youtube|webinar/i],
  ['Coding guideline updates', /guideline|update|ncci|aha coding clinic|annual change/i]
];
export const matchLearningCategory = (m, cat) => {
  const entry = LEARNING_CATEGORIES.find(([c]) => c === cat);
  if (!entry || !entry[1]) return true;
  const text = `${m.title || ''} ${m.module || ''} ${m.category || ''} ${m.folder || ''} ${m.note || ''} ${m.fileName || ''} ${m.fileFormat || ''} ${m.linkType || ''}`;
  return entry[1].test(text);
};
