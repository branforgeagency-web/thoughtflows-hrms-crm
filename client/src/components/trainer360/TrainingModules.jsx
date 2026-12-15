import React, { useCallback, useEffect, useState } from 'react';
import {
  Users, CalendarDays, BookOpen, GraduationCap, Layers, Shuffle, Clock, ClipboardCheck, Laptop, RefreshCw,
  Presentation, BarChart3, AlertTriangle, Search
} from 'lucide-react';
import {
  getTrainingModulesSummary, getTrainerMaster, getStudentMaster, getStudentParticipation, getMasteryLab,
  getAcademicAnalytics, getDemoRegions
} from '../../services/api';
import { Card, Pill, Empty, Reload, Stat, errOf, fmtDate, todayYmd, inputCls, labelCls } from './ui';
import { Table, PRESETS, shiftYmd } from './OperationalWastePanel';

// Training Department — 12 essential modules.
// Existing sections open as they are; Trainer Master, Student Master, Attendance,
// TF Mastery Lab and Academic Analytics are new. Head → all · Manager / TL → team · trainer → own data.

export const MODULES = [
  { key: 'trainer_master', label: 'Trainer Master', sub: 'Expertise, languages and availability', icon: Users },
  { key: 'academic_calendar', label: 'Academic Calendar', sub: 'All scheduled classes', icon: CalendarDays },
  { key: 'syllabus_tracker', label: 'Syllabus Tracker', sub: 'Student-wise topic completion', icon: BookOpen },
  { key: 'student_master', label: 'Student Master', sub: 'Joining date and learning status', icon: GraduationCap },
  { key: 'batch_management', label: 'Batch Management', sub: 'Batch creation and consolidation', icon: Layers },
  { key: 'smart_allocation', label: 'Smart Class Allocation', sub: 'Trainer and student matching', icon: Shuffle },
  { key: 'trainer_utilisation', label: 'Trainer Utilisation', sub: 'Productive hours and capacity', icon: Clock },
  { key: 'attendance', label: 'Attendance', sub: 'Actual student participation', icon: ClipboardCheck },
  { key: 'mastery_lab', label: 'TF Mastery Lab', sub: 'Practice and assessment progress', icon: Laptop },
  { key: 'pending_syllabus', label: 'Pending Syllabus', sub: 'Recovery and revision allocation', icon: RefreshCw },
  { key: 'demo_management', label: 'Demo Management', sub: 'Regional demos and conversion', icon: Presentation },
  { key: 'academic_analytics', label: 'Academic Analytics', sub: 'Quality and learning outcomes', icon: BarChart3 }
];

const show = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${v}${unit}`);
const tonePct = (v, good = 75, ok = 60) => (v === null || v === undefined ? 'gray' : v >= good ? 'green' : v >= ok ? 'amber' : 'red');
const ErrorBox = ({ error }) => (error ? <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4" />{error}</div> : null);

function useLoad(fn, deps) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => { setLoading(true); setError(''); try { setData(await fn()); } catch (e) { setError(errOf(e)); } finally { setLoading(false); } }, deps);
  useEffect(() => { load(); }, [load]);
  return { data, loading, error, load };
}

function RangeBar({ from, to, setFrom, setTo, presets = PRESETS, children }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div><label className={labelCls}>From</label><input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
      <div><label className={labelCls}>To</label><input type="date" className={inputCls} value={to} min={from} max={todayYmd()} onChange={(e) => setTo(e.target.value)} /></div>
      <div className="flex gap-1.5">{presets.map(([l, d]) => (
        <button key={l} type="button" onClick={() => { const t = todayYmd(); setTo(t); setFrom(shiftYmd(t, -d)); }} className="px-2.5 py-2 rounded-xl border border-sky-200 text-[11px] font-bold text-sky-800 bg-white hover:bg-sky-50 cursor-pointer">{l}</button>
      ))}</div>
      {children}
    </div>
  );
}

function Bars({ rows, valueKey, labelKey, unit = '%', max = 100 }) {
  if (!rows.length) return <Empty>No data.</Empty>;
  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => {
        const v = r[valueKey];
        return (
          <div key={i} className="flex items-center gap-2">
            <div className="w-28 shrink-0 text-[11px] font-semibold text-slate-600 truncate" title={r[labelKey]}>{r[labelKey]}</div>
            <div className="flex-1 h-3 rounded-full bg-slate-100 overflow-hidden"><div className={`h-3 rounded-full ${v === null || v === undefined ? '' : v >= 75 ? 'bg-emerald-500' : v >= 60 ? 'bg-amber-400' : 'bg-rose-500'}`} style={{ width: `${Math.min(100, ((v || 0) / max) * 100)}%` }} /></div>
            <div className="w-12 text-right text-[11px] font-bold text-slate-800">{show(v, unit)}</div>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================ 12-module home
export function TrainingModulesHome({ onOpen, routes = {}, isLeader = false, alertsRoute = 'training_alerts' }) {
  const { data, loading, error, load } = useLoad(() => getTrainingModulesSummary(), []);
  return (
    <div className="space-y-4">
      <Card title="Training Department — Essential modules" sub={isLeader ? 'Live figures for your scope · click a module to open it' : 'Your own figures · click a module to open it'} right={<Reload onClick={load} loading={loading} />}>
        <ErrorBox error={error} />
        <button type="button" onClick={() => onOpen(alertsRoute)} className="w-full mb-3 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer">
          <span>Automatic alerts & decision rules — see what needs attention today</span><span>Open →</span>
        </button>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {MODULES.map(({ key, label, sub, icon: Icon }) => {
            const t = data?.tiles?.[key];
            const target = routes[key];
            return (
              <button key={key} type="button" disabled={!target} onClick={() => target && onOpen(target)}
                className="text-left rounded-2xl border border-sky-100 bg-white p-4 hover:border-[#00897b] hover:shadow-md transition-all cursor-pointer disabled:cursor-default disabled:hover:border-sky-100 disabled:hover:shadow-none">
                <div className="flex items-start justify-between gap-3">
                  <Icon className="w-5 h-5 text-[#00897b]" />
                  {t && <div className="text-right"><div className="text-xl font-black text-sky-900 leading-none">{t.value}</div></div>}
                </div>
                <div className="mt-2 text-sm font-extrabold text-slate-900">{label}</div>
                <div className="text-[11.5px] text-slate-500">{sub}</div>
                {t && <div className="mt-1.5 text-[11px] text-slate-500">{t.label}{t.alert && <span className="ml-1 font-bold text-amber-700">· {t.alert}</span>}</div>}
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

// ============================================================ Trainer Master
const T_TONE = { Available: 'green', 'In class': 'blue', 'Week off': 'gray', 'Leave requested': 'amber' };
export function TrainerMasterPanel() {
  const [date, setDate] = useState(todayYmd());
  const [q, setQ] = useState('');
  const [lang, setLang] = useState('all');
  const [status, setStatus] = useState('all');
  const { data, loading, error, load } = useLoad(() => getTrainerMaster({ date }), [date]);
  const rows = (data?.trainers || []).filter((t) => (!q || `${t.trainerName} ${t.branch} ${t.expertise} ${t.skills.join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    && (lang === 'all' || t.languages.includes(lang)) && (status === 'all' || (status === 'away' ? !['Available', 'In class'].includes(t.status) : t.status === status)));
  return (
    <div className="space-y-4">
      <Card title="Trainer Master" sub="Expertise, languages and availability for the day — free slots are worked out from shift, batches, topic classes and demos" right={<Reload onClick={load} loading={loading} />}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="min-w-[200px]"><label className={labelCls}>Search</label><div className="relative"><Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" /><input className={`${inputCls} pl-8`} placeholder="Name, branch, course, skill" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
          <div><label className={labelCls}>Language</label><select className={inputCls} value={lang} onChange={(e) => setLang(e.target.value)}><option value="all">All languages</option>{(data?.languages || []).map((l) => <option key={l}>{l}</option>)}</select></div>
          <div><label className={labelCls}>Status</label><select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">All</option><option>Available</option><option>In class</option><option value="away">On leave / week off</option></select></div>
        </div>
        <div className="mt-3"><ErrorBox error={error} /></div>
      </Card>
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Trainers" value={data.totals.trainers} />
          <Stat label="Available" value={data.totals.available} tone="text-emerald-700" />
          <Stat label="In class now" value={data.totals.inClass} tone="text-sky-700" hint={date === todayYmd() ? 'right now' : 'only shown for today'} />
          <Stat label="On leave / week off" value={data.totals.away} tone="text-amber-600" />
        </div>
      )}
      <Card>
        {data ? (
          <Table empty="No trainers match."
            head={['Trainer', 'Expertise', 'Languages', 'Shift', 'Status', 'Today', 'Free slots', 'Load']}
            rows={rows.map((t) => [
              <span><b>{t.trainerName}</b><div className="text-[10.5px] text-slate-500">{[t.branch, t.role, t.experience].filter(Boolean).join(' · ')}</div>{t.team && <div className="text-[10px] text-slate-400">{t.team}</div>}</span>,
              <span>{t.expertise || '—'}{t.skills.length > 0 && <div className="text-[10.5px] text-slate-500">{t.skills.slice(0, 4).join(', ')}</div>}{t.certifications.length > 0 && <div className="text-[10.5px] text-violet-700">{t.certifications.join(', ')}</div>}{t.demoTrainer && <Pill tone="violet" className="mt-0.5">Demo trainer</Pill>}</span>,
              <div className="flex flex-wrap gap-1">{t.languages.map((l) => <Pill key={l} tone="blue">{l}</Pill>)}</div>,
              <span className="whitespace-nowrap">{t.shift}{t.workingDays && <div className="text-[10.5px] text-slate-500">{t.workingDays}</div>}</span>,
              <span><Pill tone={T_TONE[t.status] || 'red'}>{t.status}</Pill>{t.nowDoing && <div className="text-[10.5px] text-slate-500 mt-0.5">{t.nowDoing}</div>}</span>,
              t.schedule.length ? <div className="space-y-0.5">{t.schedule.map((s, i) => <div key={i} className="text-[10.5px] whitespace-nowrap"><b>{s.time}</b> {s.what}</div>)}</div> : <span className="text-slate-400">Nothing scheduled</span>,
              t.freeSlots.length ? <div className="space-y-0.5">{t.freeSlots.map((s) => <div key={s} className="text-[10.5px] text-emerald-700 font-semibold whitespace-nowrap">{s}</div>)}</div> : <span className="text-slate-400">—</span>,
              <span className="whitespace-nowrap">{t.activeBatches} batch{t.activeBatches === 1 ? '' : 'es'}<div className="text-[10.5px] text-slate-500">{t.students} students</div></span>
            ])} />
        ) : <Empty>{loading ? 'Loading trainers…' : 'No data'}</Empty>}
      </Card>
    </div>
  );
}

// ============================================================ Student Master
const S_TONE = { Weak: 'red', 'Needs attention': 'amber', 'Not started': 'gray', 'On break': 'gray', 'On track': 'blue', 'Course completed': 'green', Certified: 'green', Placed: 'violet' };
export function StudentMasterPanel() {
  const [f, setF] = useState({ search: '', status: 'all', branch: 'all', course: 'all', mode: 'all', joinedFrom: '', page: 1 });
  const [search, setSearch] = useState('');
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, search, page: 1 })), 400); return () => clearTimeout(t); }, [search]);
  const { data, loading, error, load } = useLoad(() => getStudentMaster(f), [JSON.stringify(f)]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <div className="space-y-4">
      <Card title="Student Master" sub="Every student with joining date and learning status (from syllabus, attendance and assessment scores)" right={<Reload onClick={load} loading={loading} />}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px]"><label className={labelCls}>Search</label><div className="relative"><Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" /><input className={`${inputCls} pl-8`} placeholder="Name, ID, phone, batch" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
          <div><label className={labelCls}>Branch</label><select className={inputCls} value={f.branch} onChange={set('branch')}><option value="all">All branches</option>{(data?.branches || []).map((b) => <option key={b}>{b}</option>)}</select></div>
          <div><label className={labelCls}>Course</label><select className={inputCls} value={f.course} onChange={set('course')}><option value="all">All courses</option>{(data?.courses || []).map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label className={labelCls}>Mode</label><select className={inputCls} value={f.mode} onChange={set('mode')}><option value="all">All</option><option>Online</option><option>Classroom</option></select></div>
          <div><label className={labelCls}>Joined from</label><input type="date" className={inputCls} value={f.joinedFrom} onChange={set('joinedFrom')} /></div>
        </div>
        <div className="mt-3"><ErrorBox error={error} /></div>
      </Card>
      {data && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setF((x) => ({ ...x, status: 'all', page: 1 }))} className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${f.status === 'all' ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-sky-800 border-sky-200'}`}>All ({Object.values(data.byStatus).reduce((a, b) => a + b, 0)})</button>
          {data.statuses.map((s) => (
            <button key={s} type="button" onClick={() => setF((x) => ({ ...x, status: s, page: 1 }))} className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${f.status === s ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-slate-700 border-sky-200'}`}>{s} ({data.byStatus[s] || 0})</button>
          ))}
        </div>
      )}
      <Card>
        {data ? (
          <>
            <Table empty="No students match."
              head={['Student', 'Course · Mode', 'Batch · Trainer', 'Joined', 'Syllabus', 'Attendance', 'Assessment', 'Mock', 'Status']}
              rows={data.students.map((s) => [
                <span><b>{s.name}</b><div className="text-[10.5px] text-slate-500">{s.studentId}{s.branch ? ` · ${s.branch}` : ''}</div></span>,
                <span>{s.course}<div className="text-[10.5px] text-slate-500">{s.mode}</div></span>,
                <span>{s.batch || '—'}<div className="text-[10.5px] text-slate-500">{s.trainerName || 'No trainer'}</div></span>,
                s.joinedOn ? fmtDate(s.joinedOn) : '—',
                <div className="min-w-[70px]"><div className="text-xs font-bold">{show(s.syllabusPct, '%')}</div><div className="h-1.5 rounded-full bg-slate-100 mt-0.5"><div className="h-1.5 rounded-full bg-sky-600" style={{ width: `${Math.min(100, s.syllabusPct || 0)}%` }} /></div></div>,
                <Pill tone={tonePct(s.attendancePct)}>{show(s.attendancePct, '%')}</Pill>,
                <Pill tone={tonePct(s.assessment, 70, 60)}>{show(s.assessment, '%')}</Pill>,
                show(s.mockScore),
                <Pill tone={S_TONE[s.status] || 'gray'}>{s.status}</Pill>
              ])} />
            {pages > 1 && (
              <div className="flex items-center justify-end gap-2 mt-3 text-xs">
                <button type="button" disabled={f.page <= 1} onClick={() => setF((x) => ({ ...x, page: x.page - 1 }))} className="px-3 py-1.5 rounded-lg border border-sky-200 font-bold disabled:opacity-40 cursor-pointer">Prev</button>
                <span className="font-semibold text-slate-600">Page {f.page} of {pages} · {data.total} students</span>
                <button type="button" disabled={f.page >= pages} onClick={() => setF((x) => ({ ...x, page: x.page + 1 }))} className="px-3 py-1.5 rounded-lg border border-sky-200 font-bold disabled:opacity-40 cursor-pointer">Next</button>
              </div>
            )}
          </>
        ) : <Empty>{loading ? 'Loading students…' : 'No data'}</Empty>}
      </Card>
    </div>
  );
}

// ============================================================ Attendance (participation)
export function StudentAttendancePanel() {
  const [to, setTo] = useState(todayYmd());
  const [from, setFrom] = useState(shiftYmd(todayYmd(), -29));
  const [view, setView] = useState('batches');
  const { data, loading, error, load } = useLoad(() => getStudentParticipation({ from, to }), [from, to]);
  const t = data?.totals;
  return (
    <div className="space-y-4">
      <Card title="Attendance — actual student participation" sub="From the attendance trainers save after each class (classroom and online) plus minutes in the live classroom" right={<Reload onClick={load} loading={loading} />}>
        <RangeBar from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <div className="mt-3"><ErrorBox error={error} /></div>
      </Card>
      {t && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Attendance" value={show(t.attendancePct, '%')} tone={t.attendancePct >= 75 ? 'text-emerald-700' : 'text-rose-600'} hint={`${t.presentPct ?? 0}% present · ${t.latePct ?? 0}% late`} />
          <Stat label="Classes with attendance" value={t.classes} hint={`${t.onlineSessions} live online sessions`} />
          <Stat label="Attendance marks" value={t.marked} />
          <Stat label="Students below 75%" value={t.lowStudents} tone="text-rose-600" />
        </div>
      )}
      {data && data.daily.length > 1 && (
        <Card title="Daily attendance %">
          <div className="flex items-end gap-1 h-28">
            {data.daily.map((d) => (
              <div key={d.date} className="flex-1 flex flex-col items-center justify-end h-full" title={`${fmtDate(d.date)}: ${d.pct}% (${d.attended}/${d.marked})`}>
                <div className={`w-full rounded-t ${d.pct >= 75 ? 'bg-emerald-500' : d.pct >= 60 ? 'bg-amber-400' : 'bg-rose-500'}`} style={{ height: `${d.pct || 0}%` }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-slate-400 mt-1"><span>{fmtDate(data.daily[0].date)}</span><span>{fmtDate(data.daily[data.daily.length - 1].date)}</span></div>
        </Card>
      )}
      <Card right={<div className="flex gap-1">{[['batches', 'By batch'], ['students', 'By student']].map(([k, l]) => <button key={k} type="button" onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${view === k ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-sky-800 border-sky-200'}`}>{l}</button>)}</div>}
        title={view === 'batches' ? 'Batch-wise participation' : 'Student-wise participation (lowest first)'}>
        {data ? (view === 'batches' ? (
          <Table empty="No attendance saved in this period."
            head={['Batch', 'Trainer', 'Classes', 'Present', 'Late', 'Absent', 'Attendance']}
            rows={data.batches.map((b) => [<b>{b.batch}</b>, b.trainerName || '—', b.classes, b.present, b.late, b.absent, <Pill tone={tonePct(b.pct)}>{show(b.pct, '%')}</Pill>])} />
        ) : (
          <Table empty="No attendance saved in this period."
            head={['Student', 'Batch', 'Classes', 'Present', 'Late', 'Absent', 'Online min', 'Last attended', 'Attendance']}
            rows={data.students.map((s) => [<span><b>{s.name}</b><div className="text-[10.5px] text-slate-500">{[s.studentId, s.branch, s.mode].filter(Boolean).join(' · ')}</div></span>, s.batch, s.classes, s.present, s.late, s.absent, s.onlineMinutes || '—', s.lastAttended ? fmtDate(s.lastAttended) : 'Never', <Pill tone={tonePct(s.pct)}>{show(s.pct, '%')}</Pill>])} />
        )) : <Empty>{loading ? 'Loading…' : 'No data'}</Empty>}
      </Card>
    </div>
  );
}

// ============================================================ TF Mastery Lab
export function MasteryLabPanel() {
  const [to, setTo] = useState(todayYmd());
  const [from, setFrom] = useState(shiftYmd(todayYmd(), -89));
  const [view, setView] = useState('students');
  const { data, loading, error, load } = useLoad(() => getMasteryLab({ from, to }), [from, to]);
  const t = data?.totals;
  return (
    <div className="space-y-4">
      <Card title="TF Mastery Lab" sub="Practice and assessment progress — test-series attempts, scores, pass rate and level (Level 1 Class Practice → Level 2 Exam 1 → Level 3 Exam 2)" right={<Reload onClick={load} loading={loading} />}>
        <RangeBar from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <div className="mt-3"><ErrorBox error={error} /></div>
      </Card>
      {t && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Students practising" value={`${t.practising}/${t.students}`} hint={`${t.notStarted} not started`} />
          <Stat label="Test attempts" value={t.attempts} tone="text-violet-700" />
          <Stat label="Average score" value={show(t.avgPct, '%')} tone={t.avgPct >= 70 ? 'text-emerald-700' : 'text-amber-600'} />
          <Stat label="Pass rate" value={show(t.passRate, '%')} tone={t.passRate >= 70 ? 'text-emerald-700' : 'text-rose-600'} />
        </div>
      )}
      {data && (
        <Card title="Where students are" sub="Next level each practising student is working on">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {Object.entries(data.levels).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-sky-100 p-3 text-center"><div className="text-2xl font-black text-sky-800">{v}</div><div className="text-[11px] font-semibold text-slate-600">{k}</div></div>
            ))}
          </div>
        </Card>
      )}
      <Card right={<div className="flex gap-1">{[['students', 'By student'], ['batches', 'By batch']].map(([k, l]) => <button key={k} type="button" onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${view === k ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-sky-800 border-sky-200'}`}>{l}</button>)}</div>}
        title={view === 'students' ? 'Student progress (lowest scores first)' : 'Batch progress'}>
        {data ? (view === 'students' ? (
          <Table empty="No students."
            head={['Student', 'Batch', 'Attempts', 'Average', 'Best', 'Pass rate', 'Level', 'Mock', 'Last attempt']}
            rows={data.students.map((s) => [<span><b>{s.name}</b><div className="text-[10.5px] text-slate-500">{s.studentId}</div></span>, s.batch || '—', s.attempts || <span className="text-slate-400">Not started</span>,
              <Pill tone={tonePct(s.avgPct, 70)}>{show(s.avgPct, '%')}</Pill>, show(s.best, '%'), show(s.passRate, '%'), s.attempts ? <Pill tone="violet">{s.level}</Pill> : '—', show(s.mockScore), s.lastAttempt ? fmtDate(s.lastAttempt) : '—'])} />
        ) : (
          <Bars rows={data.batches.map((b) => ({ ...b, label: `${b.batch} (${b.active}/${b.students})` }))} valueKey="avgPct" labelKey="label" />
        )) : <Empty>{loading ? 'Loading…' : 'No data'}</Empty>}
      </Card>
    </div>
  );
}

// ============================================================ Academic Analytics
export function AcademicAnalyticsPanel({ isLeader = false }) {
  const [months, setMonths] = useState(6);
  const { data, loading, error, load } = useLoad(() => getAcademicAnalytics({ months }), [months]);
  const t = data?.totals;
  const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
  return (
    <div className="space-y-4">
      <Card title="Academic Analytics" sub="Quality and learning outcomes — class ratings, attendance, test scores, syllabus, certification and placement"
        right={<div className="flex items-center gap-2"><select className={inputCls} value={months} onChange={(e) => setMonths(Number(e.target.value))}>{[3, 6, 12].map((m) => <option key={m} value={m}>Last {m} months</option>)}</select><Reload onClick={load} loading={loading} /></div>}>
        <ErrorBox error={error} />
      </Card>
      {t && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Class rating" value={t.rating ? `${t.rating}★` : '—'} tone="text-amber-600" hint={`${t.ratings} ratings`} />
          <Stat label="Attendance" value={show(t.attendancePct, '%')} tone={t.attendancePct >= 75 ? 'text-emerald-700' : 'text-rose-600'} />
          <Stat label="Test average" value={show(t.testAvg, '%')} tone="text-violet-700" />
          <Stat label="Syllabus completion" value={show(t.syllabusPct, '%')} />
          <Stat label="Students" value={t.students} />
          <Stat label="Certified" value={t.certified} tone="text-emerald-700" />
          <Stat label="Placed" value={t.placed} tone="text-violet-700" />
          <Stat label="Weak students" value={t.weak} tone="text-rose-600" />
        </div>
      )}
      {data && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Card title="Monthly trend">
            <Table empty="No data."
              head={['Month', 'Rating', 'Attendance', 'Test average']}
              rows={data.trend.map((m) => [monthLabel(m.month), m.rating ? `${m.rating}★` : '—', <Pill tone={tonePct(m.attendancePct)}>{show(m.attendancePct, '%')}</Pill>, <Pill tone={tonePct(m.testAvg, 70)}>{show(m.testAvg, '%')}</Pill>])} />
          </Card>
          <Card title="Learning outcomes" sub="Where every student stands now">
            <Bars rows={Object.entries(data.outcomes).map(([k, v]) => ({ label: k, v: t.students ? Math.round((v / t.students) * 100) : 0, n: v })).map((r) => ({ ...r, label: `${r.label} (${r.n})` }))} valueKey="v" labelKey="label" />
          </Card>
        </div>
      )}
      {data && (
        <Card title={isLeader ? 'Trainer quality & outcomes' : 'Your quality & outcomes'} sub="Highest-rated first">
          <Table empty="No trainer data in this period."
            head={['Trainer', 'Students', 'Rating', 'Attendance', 'Test avg', 'Pass rate', 'Syllabus', 'Weak', 'Certified', 'Placed']}
            rows={data.trainers.map((r) => [<span><b>{r.trainerName}</b><div className="text-[10.5px] text-slate-500">{r.branch}</div></span>, r.students, r.rating ? `${r.rating}★ (${r.ratings})` : '—',
              <Pill tone={tonePct(r.attendancePct)}>{show(r.attendancePct, '%')}</Pill>, <Pill tone={tonePct(r.testAvg, 70)}>{show(r.testAvg, '%')}</Pill>, show(r.passRate, '%'), show(r.syllabusPct, '%'),
              <Pill tone={r.weakPct > 20 ? 'red' : r.weakPct > 10 ? 'amber' : 'green'}>{show(r.weakPct, '%')}</Pill>, r.certified, r.placed])} />
        </Card>
      )}
    </div>
  );
}

// ============================================================ Demo Management — by branch
export function DemoRegionsCard() {
  const [to, setTo] = useState(todayYmd());
  const [from, setFrom] = useState(shiftYmd(todayYmd(), -29));
  const { data, loading, error, load } = useLoad(() => getDemoRegions({ from, to }), [from, to]);
  const t = data?.totals;
  return (
    <Card title="Demos & conversion by branch" sub="Converted = the demo candidate's phone number was later admitted as a student" right={<Reload onClick={load} loading={loading} />}>
      <div className="space-y-3">
        <RangeBar from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <ErrorBox error={error} />
        {t && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <Stat label="Booked" value={t.booked} /><Stat label="Conducted" value={t.conducted} tone="text-emerald-700" /><Stat label="Missed" value={t.missed} tone="text-rose-600" />
            <Stat label="Upcoming" value={t.upcoming} tone="text-sky-700" /><Stat label="Conversion" value={show(t.conversionPct, '%')} tone="text-[#00897b]" hint={`${t.converted} admitted`} />
          </div>
        )}
        {data ? (
          <Table empty="No demos in this period."
            head={['Branch', 'Booked', 'Conducted', 'Missed', 'Upcoming', 'Admitted', 'Conducted %', 'Conversion %']}
            rows={data.branches.map((b) => [<b>{b.branch}</b>, b.booked, b.conducted, b.missed, b.upcoming, b.converted, show(b.conductedPct, '%'), <Pill tone={tonePct(b.conversionPct, 40, 20)}>{show(b.conversionPct, '%')}</Pill>])} />
        ) : <Empty>{loading ? 'Loading…' : 'No data'}</Empty>}
      </div>
    </Card>
  );
}
