import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, X, Users, Clock, Save, RefreshCw, Search, Maximize2, Minimize2, LogOut, UserCheck, UserX } from 'lucide-react';
import { localDateKey } from '../utils/dateUtils';
import { getTrainerAttendance, recordTrainerAttendance, getBatchDetail, completeBatchTopics, onDataUpdate } from '../services/api';
import CompletedTopicsPicker from './syllabus/CompletedTopicsPicker';

// Classroom (offline) batch → Projector View
//   The trainer opens the dashboard on the classroom projector, starts the
//   session, and students mark their own attendance in their dashboard while it runs. Their
//   entries appear here by themselves; the trainer corrects a name if needed and saves.
//   Saving writes the day's ClassAttendance record (no 105-min online rule),
//   which recalculates attendance % on the student, HR and Leadership dashboards.
//   Only names + IDs are shown — no phone numbers or attendance % on the projector.

const studentKeyOf = (s) => String(s?.studentId || s?._id || '');

// A batch counts as Classroom when most of its students are Classroom students
export function isClassroomBatch(batch) {
  const list = batch?.students || [];
  if (list.length) {
    const classroom = list.filter((s) => String(s.mode || '').toLowerCase() === 'classroom' || /offline/i.test(s.mode || '')).length;
    return classroom > list.length / 2;
  }
  return String(batch?.mode || '').toLowerCase() === 'classroom';
}

const draftKey = (trainerId, batchName, date) => `tf_classroom_session::${trainerId || 'me'}::${batchName}::${date}`;
const readDraft = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } };
const writeDraft = (key, val) => { try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {} };
const clearDraft = (key) => { try { localStorage.removeItem(key); } catch (_) {} };

const fmtTimer = (secs) => [Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60].map((n) => String(n).padStart(2, '0')).join(':');
const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || 'S';

export default function ClassroomProjectorMode({ trainerId, trainerName, batch, initialTopic = '', onClose, onSaved }) {
  const date = localDateKey();
  const key = draftKey(trainerId, batch?.name || '', date);
  // The batch's real student list comes from the server (students whose batch is this
  // batch — by batch id or exact batch name), refreshed every 30 s and whenever batches
  // change, so a student added to the batch shows up here without reopening.
  // The list passed in from the dashboard is only used until that loads (or if it fails).
  const [serverStudents, setServerStudents] = useState(null);
  const [rosterNote, setRosterNote] = useState('');
  const knownIdsRef = useRef(null);
  const loadRoster = useCallback(async () => {
    const ids = [batch?.batchId, batch?.name].filter(Boolean);
    for (const id of ids) {
      try {
        const res = await getBatchDetail(id);
        const list = (res?.students || []).filter((s) => !/drop|discontinu|inactive|left/i.test(String(s.status || s.studentStatus || '')));
        const keys = list.map(studentKeyOf);
        if (knownIdsRef.current) {
          const added = list.filter((s) => !knownIdsRef.current.has(studentKeyOf(s)));
          if (added.length) {
            setRosterNote(`+ ${added.map((s) => s.name).join(', ')} added to this batch`);
            setTimeout(() => setRosterNote(''), 8000);
          }
        }
        knownIdsRef.current = new Set(keys);
        setServerStudents(list);
        return;
      } catch (_) { /* try the next id, else keep the dashboard list */ }
    }
  }, [batch?.batchId, batch?.name]);
  useEffect(() => {
    loadRoster();
    const t = setInterval(loadRoster, 30000);
    const unsub = onDataUpdate((e) => { if (e === 'batches' || e === 'students') loadRoster(); });
    return () => { clearInterval(t); unsub && unsub(); };
  }, [loadRoster]);
  const students = useMemo(
    () => [...(serverStudents || batch?.students || [])].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [serverStudents, batch]
  );

  const draft = useMemo(() => readDraft(key), [key]);
  const [startedAt] = useState(() => draft?.startedAt || new Date().toISOString());
  const [topic, setTopic] = useState(draft?.topic ?? initialTopic ?? '');
  const [marks, setMarks] = useState(draft?.marks || {});
  const [savedMarks, setSavedMarks] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedTopics, setSelectedTopics] = useState([]);
  const [toast, setToast] = useState(null); // { tone, text }
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const rootRef = useRef(null);

  const flash = (tone, text, ms = 4000) => { setToast({ tone, text }); setTimeout(() => setToast(null), ms); };

  // Load marks already saved today (e.g. a second save later in class, or page reload)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await getTrainerAttendance({ batch: batch?.name, date });
        const today = (Array.isArray(list) ? list : []).find((a) => a.batch === batch?.name && a.date === date);
        if (!alive) return;
        const rec = today?.records || {};
        setSavedMarks(rec);
        // Saved marks fill in anything the trainer hasn't touched in this session
        setMarks((prev) => ({ ...rec, ...prev }));
        if (!draft?.topic && today?.topic) setTopic(today.topic);
      } catch (_) {
        // offline / slow server — the trainer can still mark and save
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [batch?.name, date]);

  // Students mark their own attendance during class: bring in new entries every 10 seconds.
  // A name the trainer already set here is left as it is.
  useEffect(() => {
    let alive = true;
    const t = setInterval(async () => {
      try {
        const list = await getTrainerAttendance({ batch: batch?.name, date, t: Date.now() });
        const rec = (Array.isArray(list) ? list : []).find((a) => a.batch === batch?.name && a.date === date)?.records;
        if (!alive || !rec) return;
        setSavedMarks((prev) => ({ ...prev, ...rec }));
        setMarks((prev) => ({ ...rec, ...prev }));
      } catch (_) { /* next time */ }
    }, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [batch?.name, date]);

  // Keep an in-browser draft so a refresh or accidental close doesn't lose marks
  useEffect(() => { writeDraft(key, { startedAt, topic, marks }); }, [key, startedAt, topic, marks]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // Fullscreen for the projector
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await (rootRef.current || document.documentElement).requestFullscreen();
    } catch (_) {}
  }, []);
  useEffect(() => { toggleFullscreen(); /* open straight into full screen */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Stop the page behind from scrolling while the projector view is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const statusOf = (s) => marks[studentKeyOf(s)] || 'Unmarked';
  const counts = useMemo(() => {
    let present = 0; let absent = 0; let late = 0;
    students.forEach((s) => {
      const m = marks[studentKeyOf(s)];
      if (m === 'Present') present += 1;
      else if (m === 'Absent') absent += 1;
      else if (m === 'Late') late += 1;
    });
    return { present, absent, late, unmarked: students.length - present - absent - late };
  }, [students, marks]);

  const unsaved = useMemo(
    () => students.some((s) => (marks[studentKeyOf(s)] || '') !== (savedMarks[studentKeyOf(s)] || '')),
    [students, marks, savedMarks]
  );

  const setMark = (s, val) => setMarks((prev) => ({ ...prev, [studentKeyOf(s)]: val }));
  // Tapping a card: Unmarked → Present → Absent → Present …
  const toggle = (s) => setMark(s, statusOf(s) === 'Present' ? 'Absent' : 'Present');
  const markRemainingAbsent = () => setMarks((prev) => {
    const next = { ...prev };
    students.forEach((s) => { if (!next[studentKeyOf(s)]) next[studentKeyOf(s)] = 'Absent'; });
    return next;
  });

  const handleSave = async () => {
    if (!batch) return;
    if (counts.unmarked > 0) {
      const ok = window.confirm(`${counts.unmarked} student(s) did not mark their attendance. Save them as Absent?`);
      if (!ok) return;
    }
    const records = {};
    students.forEach((s) => { records[studentKeyOf(s)] = marks[studentKeyOf(s)] || 'Absent'; });
    setSaving(true);
    try {
      const res = await recordTrainerAttendance({
        trainerId,
        trainerName,
        batch: batch.name,
        date,
        topic: topic.trim() || undefined,
        records,
        isOnline: false
      });
      setMarks(records);
      setSavedMarks(records);
      if (selectedTopics.length > 0) {
        await completeBatchTopics({
          batch: batch.name,
          course: batch.course || '',
          items: selectedTopics
        }).catch(() => {});
      }
      const syl = topic.trim() && res?.syllabus ? ` · syllabus updated for "${topic.trim()}"` : '';
      const topicMsg = selectedTopics.length > 0 ? ` · ${selectedTopics.length} topic${selectedTopics.length === 1 ? '' : 's'} marked completed` : '';
      setSelectedTopics([]);
      flash('ok', `✓ Attendance saved — ${Object.values(records).filter((v) => v === 'Present' || v === 'Late').length} present, ${Object.values(records).filter((v) => v === 'Absent').length} absent${syl}${topicMsg}`);
      onSaved?.(res);
    } catch (e) {
      flash('err', `⚠ Could not save attendance: ${e?.response?.data?.error || e.message}`, 6000);
    } finally {
      setSaving(false);
    }
  };

  const handleClose = async () => {
    if (unsaved && !window.confirm('Attendance has unsaved changes. Close the classroom session anyway?')) return;
    if (!unsaved && Object.keys(savedMarks).length && counts.unmarked > 0 && !window.confirm(`${counts.unmarked} student(s) did not mark their attendance and are not saved as Absent. Close anyway?`)) return;
    if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch (_) {} }
    if (!unsaved) clearDraft(key);
    onClose?.();
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => `${s.name || ''} ${s.studentId || ''}`.toLowerCase().includes(q));
  }, [students, query]);

  const elapsed = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const clock = new Date(now).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const dateLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

  return (
    <div ref={rootRef} className="tf-capture-ok fixed inset-0 z-[200] bg-slate-100 flex flex-col text-slate-900" role="dialog" aria-label="Classroom projector view">
      {/* Header — readable from the back of the room */}
      <header className="bg-[#0f212d] text-white px-6 lg:px-10 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#5aa8b7]">ThoughtFlows · Classroom Session</div>
          <h1 className="text-2xl lg:text-3xl font-black tracking-tight truncate">{batch?.name}</h1>
          <div className="text-sm text-slate-300 mt-0.5">{[batch?.course, trainerName, dateLabel].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-3xl lg:text-4xl font-black tabular-nums">{clock}</div>
            <div className="text-xs text-slate-300 flex items-center gap-1 justify-end"><Clock className="w-3.5 h-3.5" /> In class {fmtTimer(elapsed)}</div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={toggleFullscreen} title={isFullscreen ? 'Exit full screen' : 'Full screen'}
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15">
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
            <button onClick={handleClose} className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-sm font-bold flex items-center gap-2">
              <LogOut className="w-4 h-4" /> End session
            </button>
          </div>
        </div>
      </header>

      {rosterNote && (
        <div className="px-6 lg:px-10 py-2 bg-emerald-50 border-b border-emerald-200 text-sm font-bold text-emerald-800">{rosterNote}</div>
      )}
      {/* Topic + counters */}
      <div className="px-6 lg:px-10 py-4 bg-white border-b border-slate-200 flex flex-wrap items-center gap-4 shrink-0">
        <label className="flex-1 min-w-[260px]">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Today's topic</span>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. CPT Surgery — Integumentary system"
            className="mt-1 w-full text-lg font-bold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-[#009688]" />
        </label>
        <div className="flex items-stretch gap-3">
          <Counter label="Present" value={counts.present + counts.late} tone="emerald" icon={<UserCheck className="w-5 h-5" />} />
          <Counter label="Absent" value={counts.absent} tone="rose" icon={<UserX className="w-5 h-5" />} />
          <Counter label="Not marked" value={counts.unmarked} tone="slate" icon={<Users className="w-5 h-5" />} />
        </div>
      </div>

      {/* Toolbar */}
      <div className="px-6 lg:px-10 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a student"
            className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-sm w-64 focus:outline-none focus:border-[#009688]" />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500 mr-1 hidden md:inline">Students mark themselves in their dashboard. Tap a name only to correct it.</span>
          {counts.unmarked > 0 && (
            <button onClick={markRemainingAbsent} className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 font-bold">Mark remaining absent</button>
          )}
        </div>
      </div>

      {/* Student grid */}
      <div className="flex-1 overflow-y-auto px-6 lg:px-10 pb-28 space-y-5">
        {loading && <div className="text-sm text-slate-500 py-2 flex items-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" /> Loading today's saved attendance…</div>}
        {students.length === 0 ? (
          <div className="py-20 text-center text-slate-500">No students are allocated to this batch yet.</div>
        ) : (
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {visible.map((s, i) => {
              const st = statusOf(s);
              const tone = st === 'Present' ? 'border-emerald-500 bg-emerald-50'
                : st === 'Late' ? 'border-amber-400 bg-amber-50'
                : st === 'Absent' ? 'border-rose-500 bg-rose-50'
                : 'border-slate-200 bg-white';
              return (
                <div key={studentKeyOf(s)} className={`rounded-2xl border-2 ${tone} p-4 flex flex-col gap-3 transition-colors`}>
                  <button type="button" onClick={() => toggle(s)} className="flex items-center gap-3 text-left w-full">
                    <span className={`w-12 h-12 rounded-full grid place-items-center text-base font-black shrink-0 ${
                      st === 'Present' ? 'bg-emerald-600 text-white' : st === 'Absent' ? 'bg-rose-600 text-white' : st === 'Late' ? 'bg-amber-500 text-white' : 'bg-slate-200 text-slate-700'
                    }`}>
                      {st === 'Present' ? <Check className="w-6 h-6" /> : st === 'Absent' ? <X className="w-6 h-6" /> : initials(s.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-lg font-extrabold leading-tight truncate">{s.name}</span>
                      <span className="block text-xs font-mono text-slate-500">{students.indexOf(s) + 1}. {s.studentId || '—'}</span>
                    </span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setMark(s, 'Present')}
                      className={`py-2.5 rounded-xl text-sm font-black border ${st === 'Present' ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-emerald-50 hover:border-emerald-300'}`}>
                      Present
                    </button>
                    <button type="button" onClick={() => setMark(s, 'Absent')}
                      className={`py-2.5 rounded-xl text-sm font-black border ${st === 'Absent' ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-rose-50 hover:border-rose-300'}`}>
                      Absent
                    </button>
                  </div>
                  {st === 'Late' && <div className="text-[11px] font-bold text-amber-700 -mt-1">Late</div>}
                </div>
              );
            })}
          </div>
        )}
        <CompletedTopicsPicker
          batchName={batch?.name}
          course={batch?.course || ''}
          sessionTopic={topic}
          selected={selectedTopics}
          onChange={setSelectedTopics}
        />
      </div>

      {/* Save bar */}
      <div className="fixed bottom-0 inset-x-0 z-[201] bg-white/95 backdrop-blur border-t border-slate-200 px-6 lg:px-10 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          {toast ? (
            <span className={`font-bold ${toast.tone === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{toast.text}</span>
          ) : unsaved ? (
            <span className="font-bold text-amber-700">Unsaved changes — save before you end the session.</span>
          ) : Object.keys(savedMarks).length && counts.unmarked > 0 ? (
            <span className="font-bold text-amber-700">{counts.unmarked} not marked yet. When the class is over, click Save attendance to save them as Absent.</span>
          ) : Object.keys(savedMarks).length ? (
            <span className="font-semibold text-emerald-700">✓ Today's attendance is saved.</span>
          ) : (
            <span className="text-slate-500">Students' entries appear here by themselves. Save when the class is over.</span>
          )}
        </div>
        <button onClick={handleSave} disabled={saving || students.length === 0}
          className="px-6 py-3 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-base font-black flex items-center gap-2 shadow-md disabled:opacity-60">
          {saving ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          {saving ? 'Saving…' : 'Save attendance'}
        </button>
      </div>
    </div>
  );
}

function Counter({ label, value, tone, icon }) {
  const cls = {
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    rose: 'bg-rose-50 border-rose-200 text-rose-800',
    slate: 'bg-slate-50 border-slate-200 text-slate-700'
  }[tone];
  return (
    <div className={`rounded-2xl border px-4 py-2 min-w-[110px] ${cls}`}>
      <div className="text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1.5">{icon}{label}</div>
      <div className="text-3xl font-black tabular-nums leading-tight">{value}</div>
    </div>
  );
}
