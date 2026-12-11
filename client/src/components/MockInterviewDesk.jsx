import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Mic, Plus, Video, X, RefreshCw, Search, CalendarDays, MapPin, Star, UserCheck, Users } from 'lucide-react';
import LiveClassroom from './LiveClassroom';
import { getMockInterviews, allocateMockInterview, updateMockInterview, startMockInterview, joinMockInterviewStaff, evaluateMockInterview, onDataUpdate } from '../services/api';

// Mock Interview desk (trainer dashboards)
//   • "To interview"   — students other trainers allocated to me: start the online
//                        interview, then record rubric score + feedback.
//   • "My students"    — allocate my students to ANOTHER trainer for a mock
//                        interview; follow status and results.
//   • "All" (leaders)  — every cross-trainer mock interview.

export const RUBRIC = [
  { k: 'communication', label: 'Communication' },
  { k: 'domainKnowledge', label: 'Domain knowledge (guidelines, anatomy, terminology)' },
  { k: 'codingAccuracy', label: 'Coding accuracy (case scenarios)' },
  { k: 'confidence', label: 'Confidence & presentation' },
  { k: 'hrReadiness', label: 'HR round readiness' }
];
export const RESULT_TONE = {
  'Interview ready': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Needs improvement': 'bg-amber-50 text-amber-800 border-amber-200',
  'Not ready': 'bg-rose-50 text-rose-700 border-rose-200'
};
const STATUS_TONE = {
  scheduled: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  live: 'bg-rose-600 text-white border-rose-600',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  no_show: 'bg-slate-100 text-slate-500 border-slate-200',
  cancelled: 'bg-slate-100 text-slate-400 border-slate-200'
};
const STATUS_LABEL = { scheduled: 'Scheduled', live: 'LIVE', completed: 'Scored', no_show: 'No-show', cancelled: 'Cancelled' };
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';
const todayYmd = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export function EvaluationView({ ev }) {
  if (!ev) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-2xl font-black text-slate-900">{ev.score}%</span>
        {ev.result && <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${RESULT_TONE[ev.result] || ''}`}>{ev.result}</span>}
        <span className="text-[10px] text-slate-400">by {ev.evaluatedBy}{ev.evaluatedAt ? ` · ${new Date(ev.evaluatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
        {RUBRIC.map(({ k, label }) => {
          const v = ev.rubric?.[k];
          if (v === null || v === undefined) return null;
          return (
            <div key={k}>
              <div className="flex justify-between text-[10px] font-semibold text-slate-600"><span>{label}</span><span>{v}/10</span></div>
              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full ${v >= 7 ? 'bg-emerald-500' : v >= 5 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${v * 10}%` }} /></div>
            </div>
          );
        })}
      </div>
      {ev.strengths && <div><b className="text-emerald-700">Strengths:</b> {ev.strengths}</div>}
      {ev.improvements && <div><b className="text-amber-700">To improve:</b> {ev.improvements}</div>}
      {ev.feedback && <div className="text-slate-700 whitespace-pre-line">{ev.feedback}</div>}
    </div>
  );
}

export default function MockInterviewDesk({ myStudents = [], roster = [], myKey = '', leader = false }) {
  const [tab, setTab] = useState('interview');
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [allocOpen, setAllocOpen] = useState(false);
  const [evalFor, setEvalFor] = useState(null);
  const [inRoom, setInRoom] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const flash = (m, ms = 4500) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getMockInterviews(tab === 'all' && leader ? { scope: 'all' } : {});
      setList(Array.isArray(rows) ? rows : []);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not load mock interviews')}`);
    } finally {
      setLoading(false);
    }
  }, [tab, leader]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (t === 'mock_interviews' || t === 'notifications') load(); }), [load]);
  useEffect(() => { if (inRoom) return undefined; const t = setInterval(load, 45000); return () => clearInterval(t); }, [inRoom, load]);

  const toInterview = list.filter((m) => m.isInterviewer);
  const mine = list.filter((m) => m.isOwner);
  const shown = tab === 'interview' ? toInterview : tab === 'mine' ? mine : list;
  const upcoming = shown.filter((m) => ['scheduled', 'live'].includes(m.status)).sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1));
  const done = shown.filter((m) => !['scheduled', 'live'].includes(m.status));
  const pendingToScore = toInterview.filter((m) => ['scheduled', 'live'].includes(m.status)).length;

  const start = async (m) => {
    try {
      const s = await startMockInterview(m._id);
      setInRoom(s);
      load();
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not start')}`, 6000);
    }
  };
  const cancel = async (m) => {
    const reason = window.prompt(`Cancel ${m.studentName}'s mock interview on ${m.when}? Reason (optional):`, '');
    if (reason === null) return;
    try { await updateMockInterview(m._id, { cancel: true, reason }); flash('Mock interview cancelled — everyone was notified'); load(); } catch (e) { flash(`⚠ ${errOf(e, 'Could not cancel')}`); }
  };

  // ------------------------------------------------------------- interview room
  if (inRoom) {
    return (
      <div className="fixed inset-0 z-[95] bg-[#030b0f] flex flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#0c1921] border-b border-white/10">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />Mock interview · {inRoom.studentName}</div>
            <div className="text-[11px] text-slate-400 truncate">{inRoom.course}{inRoom.batch ? ` · ${inRoom.batch}` : ''} · {inRoom.counted ? `Attempt ${inRoom.attemptNumber} of 2` : 'Practice'}{inRoom.focus ? ` · Focus: ${inRoom.focus}` : ''}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {inRoom.isInterviewer && <button onClick={() => { setEvalFor(inRoom); }} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"><Star className="w-3.5 h-3.5" />Score & finish</button>}
            <button onClick={() => { setInRoom(null); load(); }} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold flex items-center gap-1"><X className="w-3.5 h-3.5" />Leave</button>
          </div>
        </div>
        <div className="flex-1 min-h-0">
          <LiveClassroom key={inRoom._id} getJoinDetails={() => joinMockInterviewStaff(inRoom._id)} isHost={Boolean(inRoom.isInterviewer)} canRaiseHand={false} height="100%" onLeft={() => { setInRoom(null); load(); }} />
        </div>
        {evalFor && <EvaluateModal m={evalFor} onClose={() => setEvalFor(null)} onSaved={(msg) => { setEvalFor(null); setInRoom(null); flash(msg); load(); }} />}
      </div>
    );
  }

  const Card = ({ m }) => {
    const open = expanded === m._id;
    return (
      <div className={`rounded-2xl border p-4 ${m.isLive ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200 bg-white'}`}>
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[10px] font-black px-1.5 py-0.5 rounded border ${STATUS_TONE[m.isLive ? 'live' : m.status]}`}>{STATUS_LABEL[m.isLive ? 'live' : m.status]}</span>
              <span className="text-sm font-bold text-slate-900">{m.studentName}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{m.counted ? `Attempt ${m.attemptNumber}/2` : 'Practice'}</span>
              {m.evaluation && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${RESULT_TONE[m.evaluation.result] || ''}`}>{m.evaluation.score}% · {m.evaluation.result}</span>}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-1 font-semibold text-slate-700"><CalendarDays className="w-3 h-3" />{m.when} · {m.durationMin} min</span>
              <span>{m.mode === 'online' ? '💻 Online' : <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />In person{m.location ? ` · ${m.location}` : ''}</span>}</span>
              <span>{m.course}{m.batch ? ` · ${m.batch}` : ''}</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Interviewer <b className="text-slate-700">{m.isInterviewer ? 'You' : m.interviewerName}</b>{m.interviewerBranch ? ` (${m.interviewerBranch})` : ''} · Student's trainer <b className="text-slate-700">{m.isOwner ? 'You' : m.ownerTrainerName || '—'}</b>
            </div>
            {m.focus && <div className="text-[11px] text-slate-600 mt-1">🎯 Focus: {m.focus}</div>}
            {m.cancelReason && <div className="text-[11px] text-slate-400 mt-1">Cancelled: {m.cancelReason}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {m.isInterviewer && ['scheduled', 'live'].includes(m.status) && m.mode === 'online' && (
              <button onClick={() => (m.isLive ? setInRoom(m) : start(m))} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"><Video className="w-3.5 h-3.5" />{m.isLive ? 'Rejoin' : 'Start interview'}</button>
            )}
            {!m.isInterviewer && m.isLive && (
              <button onClick={() => setInRoom(m)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 flex items-center gap-1"><Video className="w-3.5 h-3.5" />Observe</button>
            )}
            {m.isInterviewer && m.status !== 'cancelled' && (
              <button onClick={() => setEvalFor(m)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"><Star className="w-3.5 h-3.5" />{m.evaluation ? 'Edit score' : 'Score & feedback'}</button>
            )}
            {m.canManage && m.status === 'scheduled' && !m.isLive && (
              <button onClick={() => cancel(m)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100">Cancel</button>
            )}
            {m.evaluation && <button onClick={() => setExpanded(open ? null : m._id)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50">{open ? 'Hide' : 'View'} feedback</button>}
          </div>
        </div>
        {open && <div className="mt-3"><EvaluationView ev={m.evaluation} /></div>}
      </div>
    );
  };

  return (
    <div className="space-y-4 max-w-[1150px]">
      {toast && <div className="p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold">{toast}</div>}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-2"><Mic className="w-4 h-4 text-violet-600" />Mock interviews · cross-trainer</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">Send your students to another trainer for a simulation interview, and interview students other trainers send you. The interviewer gives the score and feedback.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          <button onClick={() => setAllocOpen(true)} className="px-3 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" />Allocate mock interview</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          ['interview', <><UserCheck className="w-3.5 h-3.5" />To interview{pendingToScore ? ` (${pendingToScore})` : ''}</>],
          ['mine', <><Users className="w-3.5 h-3.5" />My students</>],
          ...(leader ? [['all', <>All mock interviews</>]] : [])
        ].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${tab === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>{label}</button>
        ))}
      </div>

      <section className="space-y-2">
        <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Upcoming</h3>
        {upcoming.length === 0 && <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-xs text-slate-400">{loading ? 'Loading…' : tab === 'interview' ? 'No students allocated to you for a mock interview.' : 'No upcoming mock interviews. Use Allocate mock interview.'}</div>}
        {upcoming.map((m) => <Card key={m._id} m={m} />)}
      </section>
      {done.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-slate-500 uppercase tracking-wide">Completed & past</h3>
          {done.map((m) => <Card key={m._id} m={m} />)}
        </section>
      )}

      {allocOpen && <AllocateModal myStudents={myStudents} roster={roster} myKey={myKey} onClose={() => setAllocOpen(false)} onSaved={(msg) => { setAllocOpen(false); setTab('mine'); flash(msg); load(); }} />}
      {evalFor && !inRoom && <EvaluateModal m={evalFor} onClose={() => setEvalFor(null)} onSaved={(msg) => { setEvalFor(null); flash(msg); load(); }} />}
    </div>
  );
}

function AllocateModal({ myStudents, roster, myKey, onClose, onSaved }) {
  const [studentId, setStudentId] = useState('');
  const [sq, setSq] = useState('');
  const [interviewerId, setInterviewerId] = useState('');
  const [tq, setTq] = useState('');
  const [date, setDate] = useState(todayYmd());
  const [time, setTime] = useState('15:00');
  const [durationMin, setDurationMin] = useState(30);
  const [mode, setMode] = useState('online');
  const [location, setLocation] = useState('');
  const [focus, setFocus] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const student = myStudents.find((s) => (s.studentId || s._id) === studentId);
  const students = useMemo(() => {
    const q = sq.trim().toLowerCase();
    return myStudents.filter((s) => !q || `${s.name} ${s.studentId} ${s.batchName || ''} ${s.course || ''}`.toLowerCase().includes(q)).slice(0, 200);
  }, [myStudents, sq]);
  const trainers = useMemo(() => {
    const q = tq.trim().toLowerCase();
    const seen = new Set();
    return roster
      .map((t) => ({ id: String(t.trainerId || t.id || ''), name: t.trainerName || t.name || '', branch: t.branchName || t.branch || '', role: t.role || '' }))
      .filter((t) => t.id && t.name && t.id !== String(myKey) && t.id !== String(student?.trainerId || '') && !seen.has(t.id) && seen.add(t.id))
      .filter((t) => !q || `${t.name} ${t.branch} ${t.role}`.toLowerCase().includes(q))
      .sort((a, b) => a.branch.localeCompare(b.branch) || a.name.localeCompare(b.name));
  }, [roster, tq, myKey, student]);
  const attemptsDone = (student?.mockInterviewAttempts || []).filter((a) => a.status === 'Completed').length || Number(student?.mockInterviewAttemptsCount) || 0;

  const save = async () => {
    if (!studentId || !interviewerId) { setError('Pick the student and the interviewing trainer'); return; }
    setSaving(true);
    setError('');
    try {
      const m = await allocateMockInterview({ studentId, interviewerId, date, time, durationMin: Number(durationMin), mode, location, focus });
      onSaved(`✓ ${m.studentName} booked with ${m.interviewerName} on ${m.when} · ${m.counted ? `Attempt ${m.attemptNumber} of 2` : 'practice round'} — both notified`);
    } catch (e) {
      setError(errOf(e, 'Could not allocate'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl p-6 max-h-[92vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Allocate a mock interview</h3>
            <p className="text-xs text-slate-500">Pick your student and another trainer to interview them. If the student still has an official attempt left, this counts as that attempt; otherwise it's a practice round.</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>
        {error && <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">1. Student</span>
            <div className="relative mb-1.5"><Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" /><input value={sq} onChange={(e) => setSq(e.target.value)} placeholder="Search my students" className={`${inputCls} pl-8`} /></div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
              {students.length === 0 && <p className="text-xs text-slate-400 text-center py-4">No students.</p>}
              {students.map((s) => {
                const id = s.studentId || s._id;
                return (
                  <label key={id} className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer ${studentId === id ? 'bg-violet-50' : 'hover:bg-slate-50'}`}>
                    <input type="radio" name="mi-student" checked={studentId === id} onChange={() => { setStudentId(id); setInterviewerId(''); }} className="accent-violet-600" />
                    <div className="min-w-0"><div className="font-semibold text-slate-800 truncate">{s.name}</div><div className="text-[10px] text-slate-400 truncate">{[s.studentId, s.batchName || s.course, s.mockScore != null ? `last mock ${s.mockScore}%` : ''].filter(Boolean).join(' · ')}</div></div>
                  </label>
                );
              })}
            </div>
            {student && <p className="text-[11px] mt-1.5 text-slate-600">Official attempts used: <b>{Math.min(2, attemptsDone)} of 2</b>{attemptsDone >= 2 ? ' — this will be a practice round' : ''}</p>}
          </div>
          <div>
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">2. Interviewing trainer</span>
            <div className="relative mb-1.5"><Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" /><input value={tq} onChange={(e) => setTq(e.target.value)} placeholder="Search trainer or branch" className={`${inputCls} pl-8`} /></div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
              {trainers.length === 0 && <p className="text-xs text-slate-400 text-center py-4">No trainers.</p>}
              {trainers.map((t) => (
                <label key={t.id} className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer ${interviewerId === t.id ? 'bg-violet-50' : 'hover:bg-slate-50'}`}>
                  <input type="radio" name="mi-trainer" checked={interviewerId === t.id} onChange={() => setInterviewerId(t.id)} className="accent-violet-600" />
                  <span className="font-semibold text-slate-800">{t.name}</span><span className="text-[10px] text-slate-400">{[t.branch, t.role].filter(Boolean).join(' · ')}</span>
                </label>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 mt-1">The student's own trainer isn't listed — the interview is always with a different trainer.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Date</span><input type="date" min={todayYmd()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></label>
          <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Time</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} /></label>
          <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Duration</span>
            <select value={durationMin} onChange={(e) => setDurationMin(e.target.value)} className={inputCls}>{[20, 30, 45, 60].map((n) => <option key={n} value={n}>{n} min</option>)}</select>
          </label>
          <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls}><option value="online">Online (in app)</option><option value="in_person">In person</option></select>
          </label>
        </div>
        {mode === 'in_person' && <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Where</span><input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Gandhipuram branch, Lab 2" className={inputCls} /></label>}
        <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">What should the interviewer test? (optional)</span>
          <textarea rows={2} value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={1000} placeholder="e.g. E/M levelling, modifiers, HR questions — weak on confidence" className={inputCls} />
        </label>

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
          <button onClick={save} disabled={saving || !studentId || !interviewerId} className="px-5 py-2 rounded-xl text-xs font-bold bg-violet-700 hover:bg-violet-800 text-white disabled:opacity-40">{saving ? 'Booking…' : 'Book & notify'}</button>
        </div>
      </div>
    </div>
  );
}

function EvaluateModal({ m, onClose, onSaved }) {
  const prev = m.evaluation || {};
  const [rubric, setRubric] = useState(() => Object.fromEntries(RUBRIC.map(({ k }) => [k, prev.rubric?.[k] ?? 6])));
  const auto = Math.round((RUBRIC.reduce((t, { k }) => t + (Number(rubric[k]) || 0), 0) / RUBRIC.length) * 10);
  const [override, setOverride] = useState(prev.score != null && prev.score !== auto ? String(prev.score) : '');
  const score = override !== '' ? Math.max(0, Math.min(100, Number(override) || 0)) : auto;
  const suggested = score >= 75 ? 'Interview ready' : score >= 50 ? 'Needs improvement' : 'Not ready';
  const [result, setResult] = useState(prev.result || '');
  const [strengths, setStrengths] = useState(prev.strengths || '');
  const [improvements, setImprovements] = useState(prev.improvements || '');
  const [feedback, setFeedback] = useState(prev.feedback || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (noShow = false) => {
    if (noShow && !window.confirm(`Mark ${m.studentName} as did not attend? The official attempt is not used and their trainer is told to rebook.`)) return;
    setSaving(true);
    setError('');
    try {
      await evaluateMockInterview(m._id, noShow ? { noShow: true } : { rubric, score: override !== '' ? score : undefined, result: result || suggested, strengths, improvements, feedback });
      onSaved(noShow ? `${m.studentName} marked as no-show — their trainer was notified` : `✓ Score ${score}% saved — ${m.studentName} and their trainer were notified`);
    } catch (e) {
      setError(errOf(e, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-xl p-6 max-h-[92vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Score & feedback · {m.studentName}</h3>
            <p className="text-xs text-slate-500">{m.counted ? `Official Attempt ${m.attemptNumber} of 2 — updates the student's mock score and readiness` : 'Practice round — the official mock score is not changed'}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>
        {error && <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        {m.focus && <div className="text-[11px] text-slate-600 bg-violet-50 border border-violet-100 rounded-lg px-3 py-2">🎯 Asked to test: {m.focus}</div>}

        <div className="space-y-2.5">
          {RUBRIC.map(({ k, label }) => (
            <label key={k} className="block">
              <div className="flex justify-between text-xs font-semibold text-slate-700"><span>{label}</span><span className="font-black">{rubric[k]}/10</span></div>
              <input type="range" min={1} max={10} value={rubric[k]} onChange={(e) => setRubric((r) => ({ ...r, [k]: Number(e.target.value) }))} className="w-full accent-violet-600" />
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Overall score</div>
            <div className="text-3xl font-black text-slate-900">{score}%</div>
          </div>
          <label className="block w-28"><span className="text-[10px] text-slate-500">Override (optional)</span><input type="number" min={0} max={100} value={override} onChange={(e) => setOverride(e.target.value)} placeholder={String(auto)} className={inputCls} /></label>
          <label className="block flex-1 min-w-[180px]"><span className="text-[10px] text-slate-500">Result</span>
            <select value={result || suggested} onChange={(e) => setResult(e.target.value)} className={inputCls}>
              {['Interview ready', 'Needs improvement', 'Not ready'].map((r) => <option key={r} value={r}>{r}{r === suggested ? ' (suggested)' : ''}</option>)}
            </select>
          </label>
        </div>

        <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Strengths</span><textarea rows={2} value={strengths} onChange={(e) => setStrengths(e.target.value)} maxLength={1500} className={inputCls} placeholder="What went well" /></label>
        <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">To improve</span><textarea rows={2} value={improvements} onChange={(e) => setImprovements(e.target.value)} maxLength={1500} className={inputCls} placeholder="What to work on before the next interview" /></label>
        <label className="block"><span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide block mb-1">Feedback for the student</span><textarea rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} maxLength={3000} className={inputCls} placeholder="Overall comments" /></label>

        <div className="flex flex-wrap justify-between gap-2">
          {!m.evaluation && m.status !== 'completed' ? <button onClick={() => submit(true)} disabled={saving} className="px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100">Student didn't join</button> : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
            <button onClick={() => submit(false)} disabled={saving} className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save score & notify'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
