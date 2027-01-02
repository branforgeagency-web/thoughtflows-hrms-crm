import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useFileToken from '../hooks/useFileToken';
import { localDateKey } from '../utils/dateUtils';
import { Play, Clock, CheckSquare, Users, MessageSquare, Send, Copy, X, RefreshCw, ExternalLink, Maximize2, Minimize2, BookOpen, MonitorUp } from 'lucide-react';
import LiveClassroom from './LiveClassroom';
import EngagementReport from './EngagementReport';
import ClassRecordButton from './ClassRecordButton';
import { lazyPart } from '../utils/lazyPart';
import LmsMaterialViewer from './LmsMaterialViewer';
import ClassroomProjectorMode, { isClassroomBatch } from './ClassroomProjectorMode';
import SessionRemarksForm, { emptyRemarks, hasRemarks } from './SessionRemarksForm';
import CompletedTopicsPicker from './syllabus/CompletedTopicsPicker';
import {
  getLiveClasses,
  getBatchRosters,
  startLiveClass,
  getLiveClassWindow,
  getTrainerClassJoin,
  addLiveClassNote,
  endLiveClass,
  markLiveClassAttendanceSaved,
  saveLiveClassRemarks,
  recordTrainerAttendance,
  completeBatchTopics,
  onDataUpdate
} from '../services/api';

const ClassroomRecorder = lazyPart(() => import('./ClassroomRecorder'), { fallback: <span role="status" className="text-xs">Loading recorder…</span> });

// Class Session Room
//   Start  → server opens a private ThoughtFlows Live Classroom (LiveKit) room
//   Host   → trainer joins inside the dashboard as host (room admin)
//   Join   → students join from their portal; every join is logged here
//   End    → the classroom closes for everyone; attendance is pre-filled from the join log
const studentKeyOf = (s) => String(s?.studentId || s?._id || '');
const fmtTimer = (secs) => [Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60].map((n) => String(n).padStart(2, '0')).join(':');
const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
const todayKey = () => localDateKey();

// The attendance a student entered themselves in this class
const selfMarkOf = (session, s) => (session?.selfMarks || []).find((m) => m.studentId === studentKeyOf(s)) || null;

function SelfMarkedList({ session, roster, onRefresh }) {
  const done = roster.filter((s) => selfMarkOf(session, s));
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-900">Attendance marked by students: {done.length} of {roster.length}</div>
        <button type="button" onClick={onRefresh} title="Refresh" className="text-slate-400 hover:text-slate-700"><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
        {roster.map((s) => {
          const m = selfMarkOf(session, s);
          return <span key={studentKeyOf(s)} title={m ? `${m.status} · ${fmtTime(m.at)}` : 'Not marked yet'} className={`px-2 py-1 rounded-lg border text-[11px] font-semibold ${!m ? 'bg-slate-50 border-slate-200 text-slate-500' : m.status === 'Late' ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>{m ? '✓ ' : ''}{s.name}{m?.status === 'Late' ? ' (late)' : ''}</span>;
        })}
        {!roster.length && <span className="text-xs text-slate-400">No students in this batch.</span>}
      </div>
    </div>
  );
}

const onlyChosen = (students, ids) => (ids?.length ? students.filter((s) => ids.includes(String(s.studentId))) : students);

export default function ClassSessionRoom({ trainerId, trainerName, batches: givenBatches = [], materials = [], canDownload = false, onAttendanceSaved }) {
  useFileToken(); // keeps file links (downloads / audio) signed with a fresh short-lived token
  const [viewerMaterial, setViewerMaterial] = useState(null);
  // The batch's full student list comes from the server. The dashboard's own list can miss students
  // (no trainer filled in, batch name typed differently), and goes empty when a reload fails.
  const [rosters, setRosters] = useState({});
  const rosterNames = [...new Set(givenBatches.map((b) => b.name).filter(Boolean))].sort().join('\n');
  const batches = useMemo(() => givenBatches.map((b) => (rosters[b.name] ? { ...b, students: rosters[b.name] } : b)), [givenBatches, rosters]);
  const [batchId, setBatchId] = useState('');
  const batch = batches.find((b) => b.id === batchId) || batches[0] || null;
  const [topic, setTopic] = useState('');
  const [live, setLive] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [noteText, setNoteText] = useState('');
  const [endReview, setEndReview] = useState(null); // { session, batch, marks }
  const [selectedTopics, setSelectedTopics] = useState([]);
  const [savingAtt, setSavingAtt] = useState(false);
  const [isFullView, setIsFullView] = useState(false);
  // Classroom (offline) batches: projector view for marking Present / Absent in class
  const [projectorOpen, setProjectorOpen] = useState(false);
  const [showRosterDrawer, setShowRosterDrawer] = useState(false);
  const [showMaterialsDrawer, setShowMaterialsDrawer] = useState(false);
  // ONE classroom call for the whole room. Full View only re-positions it over the
  // full-screen slot below — mounting a second LiveClassroom would leave and
  // rejoin the call (students lose the trainer's video / screen share).
  const fullSlotRef = useRef(null);
  const [fullRect, setFullRect] = useState(null);
  const liveMissRef = useRef(0);
  // Today's time window for the selected batch: open / upcoming / not_taken / completed / unknown
  const [classWindow, setClassWindow] = useState(null);

  const flash = (msg, ms = 3500) => { setToast(msg); setTimeout(() => setToast(''), ms); };
  // The batch of the running class, also when the dashboard has it under another spelling or not at all
  const sameName = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const liveBatch = useMemo(() => {
    if (!live) return null;
    const hit = batches.find((b) => b.name === live.batch) || batches.find((b) => sameName(b.name, live.batch));
    // A class for chosen students only: the others of the batch are not listed, or marked absent
    const students = onlyChosen(rosters[live.batch] || hit?.students || [], live.onlyStudents);
    return hit ? { ...hit, students } : { id: live.batch, name: live.batch, course: live.course || '', students };
  }, [live?.sessionId, live?.batch, batches, rosters]); // eslint-disable-line react-hooks/exhaustive-deps
  // After End Class the attendance list still shows the students of the class that just ended
  const [lastClass, setLastClass] = useState(null);
  useEffect(() => { if (live) setLastClass({ batch: live.batch, onlyStudents: live.onlyStudents || [] }); }, [live?.sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  const roomBatch = useMemo(() => liveBatch || (batch && lastClass && sameName(lastClass.batch, batch.name) ? { ...batch, students: onlyChosen(batch.students || [], lastClass.onlyStudents) } : batch), [liveBatch, batch, lastClass]); // eslint-disable-line react-hooks/exhaustive-deps
  const batchMaterials = useMemo(
    () => (roomBatch ? materials.filter((m) => (m.assignments || []).some((a) => a.batch === roomBatch.name)) : []),
    [materials, roomBatch]
  );

  useEffect(() => { if (batch && !live) setTopic(batch.module || ''); }, [batch?.id]);

  // Restore / refresh the live session (page reload, other device, new joins)
  const refreshLive = useCallback(async () => {
    if (!trainerId) return;
    try {
      const list = await getLiveClasses({ trainerId });
      const sess = Array.isArray(list) ? list[0] : null;
      // A single empty poll (slow server, brief glitch) must not tear down the
      // running classroom call — only drop the class after two misses in a row.
      setLive((prev) => {
        if (sess) { liveMissRef.current = 0; return sess; }
        if (!prev) return null;
        liveMissRef.current += 1;
        return liveMissRef.current >= 2 ? null : prev;
      });
      if (sess) {
        const b = givenBatches.find((x) => x.name === sess.batch);
        if (b) setBatchId(b.id);
      }
    } catch (_) {}
  }, [trainerId, givenBatches]);

  useEffect(() => { refreshLive(); }, [refreshLive]);

  const loadRosters = useCallback(() => {
    const names = [...new Set([...rosterNames.split('\n'), live?.batch || ''].filter(Boolean))];
    if (!names.length) return;
    // What came earlier stays when one request fails
    getBatchRosters(names).then((got) => setRosters((prev) => ({ ...prev, ...got }))).catch(() => {});
  }, [rosterNames, live?.batch]);
  useEffect(() => {
    loadRosters();
    const again = live ? setInterval(loadRosters, 60000) : null; // a student added during the class
    const unsub = onDataUpdate((e) => { if (e === 'students' || e === 'batches') loadRosters(); });
    return () => { clearInterval(again); unsub(); };
  }, [loadRosters, live?.sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-check the batch's class time every minute so Start Class closes when the slot ends
  const batchNameForWindow = batch?.name || '';
  useEffect(() => {
    if (!batchNameForWindow || live) return undefined;
    let alive = true;
    const check = () => getLiveClassWindow(batchNameForWindow).then((w) => { if (alive) setClassWindow(w); }).catch(() => {});
    setClassWindow(null);
    check();
    const t = setInterval(check, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [batchNameForWindow, live?.sessionId]);
  // Topic of the class scheduled on the calendar
  useEffect(() => { if (classWindow?.topic && !live) setTopic(classWindow.topic); }, [classWindow?.scheduledClassId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A class started from the calendar opens here
  useEffect(() => onDataUpdate((e) => { if (e === 'live_class') refreshLive(); }), [refreshLive]);
  const classTimeOver = classWindow?.state === 'not_taken' || classWindow?.state === 'completed';
  useEffect(() => {
    if (!live) return undefined;
    const poll = setInterval(refreshLive, 15000); // picks up students joining
    return () => clearInterval(poll);
  }, [live?.sessionId, refreshLive]);

  // Keep the single classroom container sized to the Full View slot
  useEffect(() => {
    if (!isFullView) { setFullRect(null); return undefined; }
    const el = fullSlotRef.current;
    if (!el) return undefined;
    const update = () => {
      const r = el.getBoundingClientRect();
      setFullRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener('resize', update);
    return () => { ro?.disconnect(); window.removeEventListener('resize', update); };
  }, [isFullView, showRosterDrawer, showMaterialsDrawer]);

  useEffect(() => {
    if (!live?.startedAt) { setElapsed(0); return undefined; }
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - new Date(live.startedAt).getTime()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [live?.startedAt]);

  const handleStart = async ({ classroomMode = false } = {}) => {
    if (!batch) return;
    setStarting(true);
    setError('');
    try {
      const bName = batch?.name || batch?.batchName || batch?.id || 'Active Batch';
      const tId = trainerId || 'LEADER';
      const tName = trainerName || 'Trainer';
      const sess = await startLiveClass({ trainerId: tId, trainerName: tName, batch: bName, topic: topic.trim() || batch?.module || '', classroomMode });
      setLive(sess);
      flash(classroomMode
        ? '✓ Class started. Students can now mark their attendance in their dashboard. Click Record if this class must be recorded'
        : '✓ Class is live. Your batch can now join and mark their attendance', classroomMode ? 6000 : 3500);
    } catch (e) {
      if (e?.response?.data?.window) setClassWindow(e.response.data.window);
      setError(e?.response?.data?.error || e.message);
    } finally {
      setStarting(false);
    }
  };

  const joinDetails = useCallback(() => getTrainerClassJoin(live?.sessionId), [live?.sessionId]);

  const handleEnd = async () => {
    if (!live) return;
    const inRoom = Boolean(live.classroomMode);
    if (!window.confirm(inRoom
      ? 'End this class? The timer and any recording stop, and students can no longer mark their attendance. You can then check the list and save it.'
      : 'End the class for everyone? The classroom will close for all students, and they can no longer mark their attendance.')) return;
    try {
      const res = await endLiveClass({ sessionId: live.sessionId });
      const ended = res?.sessions?.[0] || live;
      if (inRoom) {
        // Students entered their attendance during class — the trainer checks the list and saves it
        setLive(null);
        setProjectorOpen(true);
        flash('✓ Class ended. Check who marked their attendance, then click Save attendance', 6000);
        return;
      }
      const b = liveBatch || batch;
      const joins = Object.fromEntries((ended.joins || []).map((j) => [j.studentId, j]));
      const marks = {};
      (b?.students || []).forEach((s) => {
        const j = joins[studentKeyOf(s)];
        const dur = typeof j?.durationMinutes === 'number' && j.durationMinutes > 0
          ? j.durationMinutes
          : (j?.joinedAt ? Math.max(0, Math.round(((j.lastJoinAt ? new Date(j.lastJoinAt) : new Date(ended.endedAt || Date.now())) - new Date(j.joinedAt)) / 60000)) : 0);
        // Students enter their own attendance. Not entered = Absent (the trainer can correct it).
        // Online sessions: Present only after 1 hr 45 min (105 mins) in class
        const own = selfMarkOf(ended, s);
        marks[studentKeyOf(s)] = !own ? 'Absent' : own.direct ? own.status : dur >= 105 ? 'Present' : 'Late';
      });
      setLive(null);
      setSelectedTopics([]);
      setEndReview({ session: ended, batch: b, marks, remarks: emptyRemarks() });
    } catch (e) {
      flash(`⚠ ${e?.response?.data?.error || e.message}`, 5000);
    }
  };

  // Trainer's post-class remarks (saved with attendance, or on their own when attendance is skipped)
  const saveEndRemarks = async (review) => {
    const sid = review?.session?.sessionId || review?.session?._id;
    if (!sid || !hasRemarks(review?.remarks)) return false;
    await saveLiveClassRemarks(sid, review.remarks);
    return true;
  };
  const skipEndReview = async () => {
    const review = endReview;
    if (hasRemarks(review?.remarks) || selectedTopics.length > 0) {
      setSavingAtt(true);
      try {
        if (hasRemarks(review?.remarks)) await saveEndRemarks(review);
        if (selectedTopics.length > 0 && review?.batch?.name) {
          await completeBatchTopics({
            batch: review.batch.name,
            course: review.batch.course || '',
            sessionId: review.session?.sessionId || review.session?._id || '',
            items: selectedTopics
          });
        }
        flash(selectedTopics.length > 0
          ? `✓ ${selectedTopics.length} completed topic${selectedTopics.length === 1 ? '' : 's'} marked for ${review.batch?.name}`
          : '✓ Session remarks saved · attendance can be confirmed later from the batch');
      } catch (e) {
        flash(`⚠ Could not save: ${e?.response?.data?.error || e.message}`, 5000);
        setSavingAtt(false);
        return;
      }
      setSavingAtt(false);
    }
    setSelectedTopics([]);
    setEndReview(null);
  };

  const saveReviewedAttendance = async () => {
    if (!endReview?.batch) return;
    setSavingAtt(true);
    try {
      const topic = endReview.session.topic || endReview.batch.module || '';
      await recordTrainerAttendance({
        trainerId,
        trainerName,
        batch: endReview.batch.name,
        date: todayKey(),
        topic,
        records: endReview.marks,
        isOnline: true,
        sessionId: endReview.session.sessionId || endReview.session._id
      });
      await markLiveClassAttendanceSaved(endReview.session.sessionId).catch(() => {});
      if (selectedTopics.length > 0) {
        await completeBatchTopics({
          batch: endReview.batch.name,
          course: endReview.batch.course || '',
          sessionId: endReview.session.sessionId || endReview.session._id || '',
          items: selectedTopics
        }).catch(() => {});
      }
      let remarkMsg = '';
      try {
        if (await saveEndRemarks(endReview)) remarkMsg = ' · Session remarks saved';
      } catch (re) {
        remarkMsg = ` · ⚠ Remarks not saved (${re?.response?.data?.error || re.message}) — add them from Batch Desk`;
      }
      const topicCountMsg = selectedTopics.length > 0 ? ` · ${selectedTopics.length} topic${selectedTopics.length === 1 ? '' : 's'} marked completed` : '';
      setSelectedTopics([]);
      setEndReview(null);
      const sylMsg = topic ? ` · Syllabus tracker marked & updated for "${topic}"` : '';
      flash(`✓ Attendance saved${sylMsg}${topicCountMsg}${remarkMsg} — student, HR and Leadership dashboards updated`, remarkMsg.includes('⚠') ? 7000 : 3500);
      onAttendanceSaved?.();
    } catch (e) {
      flash(`⚠ Could not save attendance: ${e?.response?.data?.error || e.message}`, 5000);
    } finally {
      setSavingAtt(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteText.trim() || !live) return;
    try {
      const sess = await addLiveClassNote(live.sessionId, noteText.trim());
      setLive(sess);
      setNoteText('');
    } catch (err) {
      flash(`⚠ ${err?.response?.data?.error || err.message}`);
    }
  };

  const inviteText = () => {
    const b = liveBatch || batch;
    // Student Dashboard link (a trainer testing on localhost still shares the live site)
    const portal = /localhost|127\.0\.0\.1/.test(window.location.hostname) ? 'https://main.d16vhnu5amcbsu.amplifyapp.com' : window.location.origin;
    return `🎓 *Thoughtflows Academy — Live Class*\n\n📚 *Batch:* ${b?.name || ''}\n${live?.topic ? `📖 *Topic:* ${live.topic}\n` : ''}👨‍🏫 *Trainer:* ${trainerName}\n\n▶️ Join from your Student Dashboard:\n${portal}\n\nSign in, then tap *Dashboard → Join Class*.\n\n⚠️ Please join only this way. That is how your attendance is recorded.`;
  };

  // ---------------------------------------------------------------------------
  if (!batch && !live) {
    return (
      <div className="bg-white rounded-2xl p-10 border border-slate-200/90 shadow-sm text-center text-xs text-slate-500">
        No batch has been allocated to you yet. HR allocates students to you from the Handover Desk.
      </div>
    );
  }

  const classroomBatch = !live && isClassroomBatch(batch);

  const joinedMap = Object.fromEntries((live?.joins || []).map((j) => [j.studentId, j]));
  const roster = roomBatch?.students || [];

  return (
    <div className="space-y-5 max-w-[1280px]">
      {toast && <div className="p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold">{toast}</div>}

      {!live ? (
        <div className="space-y-5">
          {batches.length > 1 && <BatchSections batches={batches} selectedId={batch.id} onPick={setBatchId} />}
          <div className="bg-[#0f212d] rounded-2xl p-6 sm:p-7 text-white border border-[#1b3446] shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold tracking-tight">{batch.name}</h2>
                <p className="text-xs text-slate-200 mt-1.5">{[batch.course, `${batch.students.length} students`, batch.mode, batch.timing].filter(Boolean).join(' · ')}</p>
              </div>
              <span className={`self-start px-2.5 py-1 rounded-full text-[11px] font-bold ${isClassroomBatch(batch) ? 'bg-amber-400/20 text-amber-200' : 'bg-sky-400/20 text-sky-200'}`}>
                {isClassroomBatch(batch) ? '🏫 Classroom batch' : '💻 Online class'}
              </span>
            </div>
            <label className="block">
              <span className="text-[11px] font-bold text-[#5aa8b7] uppercase tracking-wider">Today's topic</span>
              <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. CPT Surgery — Integumentary system"
                className="mt-1 w-full bg-[#172b38] border border-[#244255] rounded-xl px-3 py-2.5 text-sm text-white placeholder-slate-500" />
              <span className="text-[10px] text-slate-400">Shown to students and saved with today's attendance.</span>
            </label>
          </div>

          {classroomBatch ? (
            <>
              <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm">
                <div className="flex items-center gap-2 pb-2">
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">🏫 CLASSROOM BATCH</span>
                  <h3 className="text-sm font-bold text-slate-900">How this class runs</h3>
                </div>
                <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
                  <li>Students attend this batch in the classroom only. They cannot join online.</li>
                  <li>Show this dashboard on the classroom projector and click <b>Start Class</b>. The timer starts, and students can now press <b>Mark my attendance</b> in their own dashboard: Present in the first 15 minutes, Late after that.</li>
                  <li>Click <b>Record</b> only if this class must be recorded. The browser asks once what to record — choose <b>Entire screen</b>, so everything on the projector and your voice are saved to Class Recordings.</li>
                  <li>Click <b>End Class</b> when done. Projector View opens with everyone who marked their attendance.</li>
                  <li>Correct a name if needed (tap to switch), then click <b>Save attendance</b>. Students who did not mark are saved as Absent.</li>
                  <li>Saving updates attendance % on the student's portal, HR's student CRM and the Leadership view, and ticks today's topic in the syllabus tracker.</li>
                </ol>
                {classWindow?.start && (
                  <div className="text-xs text-slate-500 mt-3">Class time today: <b className="text-slate-800">{classWindow.start} – {classWindow.end}</b></div>
                )}
              </div>
              {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">⚠ {error}</div>}
              {classTimeOver ? (
                <div className="w-full p-4 rounded-2xl border bg-slate-50 border-slate-200 text-center text-xs text-slate-600">
                  Class time {classWindow.start} – {classWindow.end} has ended — the classroom session can no longer be started today.
                </div>
              ) : (
                <button onClick={() => handleStart({ classroomMode: true })} disabled={starting}
                  className="w-full py-4 rounded-2xl bg-[#009688] hover:bg-[#00897b] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md disabled:opacity-60">
                  {starting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <MonitorUp className="w-4 h-4" />}
                  <span>{starting ? 'Starting…' : 'Start Class · Timer & Record'}</span>
                </button>
              )}
              <button onClick={() => setProjectorOpen(true)}
                className="w-full py-3 rounded-2xl bg-white hover:bg-slate-50 text-[#00796b] border border-teal-200 text-xs font-bold flex items-center justify-center gap-2">
                <Maximize2 className="w-4 h-4" />
                <span>Attendance list · Projector View</span>
              </button>
            </>
          ) : (
          <>
          <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 pb-2">How this class runs</h3>
            <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
              <li>Click <b>Start Class</b> — your private live classroom opens right here and you join as host.</li>
              <li>Your {batch.students.length} students see <b>Join class</b> on their portal (you can also WhatsApp them). After joining they press <b>Mark my attendance</b>.</li>
              <li>Who joined, and who marked attendance, is shown on the right. Add notes — students see them after class.</li>
              <li>Click <b>End Class</b> — the classroom closes for everyone and attendance is filled from what the students marked, for you to confirm.</li>
            </ol>
            <div className="text-xs text-slate-500 mt-3">Materials for this batch: <b className="text-slate-800">{batchMaterials.length}</b></div>
          </div>

          {classTimeOver ? (
            <div className={`w-full p-5 rounded-2xl border text-center ${classWindow.state === 'not_taken' ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}`}>
              <div className={`text-base font-extrabold ${classWindow.state === 'not_taken' ? 'text-rose-700' : 'text-slate-800'}`}>
                {classWindow.state === 'not_taken' ? 'This batch was not taken' : "Today's class is over"}
              </div>
              <p className="text-xs text-slate-600 mt-1.5">
                Class time {classWindow.start} – {classWindow.end} has ended
                {classWindow.state === 'not_taken' ? ' and no class was started, so it can no longer be started today.' : ' — the class can no longer be started again today.'}
              </p>
            </div>
          ) : (
            <>
              {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">⚠ {error}</div>}
              {classWindow?.state === 'upcoming' && (
                <div className="text-[11px] text-slate-500 text-center">Class time today: {classWindow.start} – {classWindow.end}. Start Class closes at {classWindow.end}.</div>
              )}
              <button onClick={handleStart} disabled={starting}
                className="w-full py-4 rounded-2xl bg-[#009688] hover:bg-[#00897b] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md disabled:opacity-60">
                {starting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                <span>{starting ? 'Opening classroom…' : 'Start Class'}</span>
              </button>
            </>
          )}
          </>
          )}
        </div>
      ) : live.classroomMode ? (
        <div className="space-y-5">
          <div className="bg-[#0b242c] p-5 rounded-2xl border border-[#16414e] text-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md">
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />CLASS IN PROGRESS
                </span>
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-lg font-mono font-extrabold text-amber-300">
                  <Clock className="w-4 h-4" />{fmtTimer(elapsed)}
                </span>
                <span className="px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-500/15 text-amber-200 border border-amber-500/30">🏫 Classroom · {roster.length} students</span>
              </div>
              <h2 className="text-xl font-extrabold mt-1.5">{live.topic || live.batch}</h2>
              <p className="text-xs text-slate-300">{live.batch} · Faculty: {trainerName}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <ClassroomRecorder sessionId={live.sessionId} onMessage={(m) => flash(m, 6000)} />
              <button onClick={() => setProjectorOpen(true)}
                className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5 border border-slate-700"><CheckSquare className="w-4 h-4" />Attendance list</button>
              <button onClick={handleEnd} className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold">End Class</button>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm space-y-3">
            <SelfMarkedList session={live} roster={roster} onRefresh={refreshLive} />
            <div className="text-xs font-bold text-slate-900 pt-3 border-t border-slate-100">Session materials <span className="font-medium text-slate-400">· open a PPT here to teach — keep this page open while recording</span></div>
            {batchMaterials.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-400">No materials assigned to {roomBatch?.name}. Assign them from Library & Materials.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {batchMaterials.map((m) => (
                  <button key={m._id} type="button" onClick={() => setViewerMaterial(m)}
                    className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-teal-400 flex items-center gap-3 text-xs cursor-pointer">
                    <span className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-[10px] shrink-0">{m.fileFormat}</span>
                    <span className="min-w-0"><span className="block font-bold text-slate-900 truncate">{m.title}</span><span className="block text-[10px] text-slate-500 truncate">{m.category}</span></span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm flex flex-col">
            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 pb-3 border-b border-slate-100">
              <MessageSquare className="w-4 h-4 text-[#00897b]" />Session notes <span className="text-[10px] font-medium text-slate-400">· shared with the batch</span>
            </div>
            <div className="space-y-2 mt-3 max-h-56 overflow-y-auto">
              {(live.notes || []).length === 0
                ? <div className="py-4 text-center text-xs text-slate-400">Key points, homework, codes to revise…</div>
                : live.notes.map((n, i) => (
                  <div key={i} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"><div className="text-[10px] text-slate-400">{fmtTime(n.at)}</div><p className="text-slate-700">{n.text}</p></div>
                ))}
            </div>
            <form onSubmit={handleAddNote} className="mt-3 pt-3 border-t border-slate-100 flex gap-2">
              <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note…" className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-teal-500" />
              <button type="submit" className="px-3.5 py-2 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-xs font-bold">Add</button>
            </form>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* ================= FULL VIEW OVERLAY FOR TRAINER ================= */}
          {isFullView && (
            <div className="fixed inset-0 z-[100] bg-[#030b0f] flex flex-col w-screen h-screen overflow-hidden">
              {/* Full View Header */}
              <div className="px-4 sm:px-6 py-2.5 bg-[#07151c] border-b border-[#1b3446] flex items-center justify-between gap-3 text-white flex-shrink-0 z-30 shadow-md">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />LIVE
                  </span>
                  <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-xs font-mono font-bold text-amber-300 shrink-0">
                    <Clock className="w-3.5 h-3.5" />{fmtTimer(elapsed)}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-extrabold truncate">{live.topic || live.batch}</h2>
                    <p className="text-[11px] text-slate-400 truncate">{live.batch} · Faculty: {trainerName}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {live.classroomMode ? (
                    <span className="px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-500/15 text-amber-300 border border-amber-500/30">🏫 CLASSROOM · students in class</span>
                  ) : (
                  <button
                    onClick={() => { setShowRosterDrawer(prev => !prev); setShowMaterialsDrawer(false); }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      showRosterDrawer
                        ? 'bg-teal-600 text-white shadow-md'
                        : 'bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-700'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Attendees ({(live.joins || []).length}/{roster.length})</span>
                  </button>
                  )}

                  <button
                    onClick={() => { setShowMaterialsDrawer(prev => !prev); setShowRosterDrawer(false); }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      showMaterialsDrawer
                        ? 'bg-teal-600 text-white shadow-md'
                        : 'bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-700'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Materials ({batchMaterials.length})</span>
                  </button>

                  {!live.classroomMode && <button
                    onClick={() => { try { navigator.clipboard.writeText(inviteText().replace(/\*/g, '')); flash('Invite copied'); } catch (_) {} }}
                    className="hidden md:flex px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold items-center gap-1 cursor-pointer border border-slate-700"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Invite</span>
                  </button>}

                  <button
                    onClick={() => setIsFullView(false)}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-slate-700 transition-all shadow-xs"
                    title="Exit Full View"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>Exit Full View</span>
                  </button>

                  <ClassRecordButton sessionId={live.sessionId} onMessage={(m) => flash(m, 5000)} />

                  <button
                    onClick={handleEnd}
                    className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer transition-all shadow-md"
                  >
                    End Class
                  </button>
                </div>
              </div>

              {/* Full View Area with Classroom & Slide-over Drawers */}
              <div className="flex-1 w-full h-full relative bg-[#030b0f] overflow-hidden flex">
                {/* The room's single classroom call is positioned over this slot */}
                <div ref={fullSlotRef} className="flex-1 w-full h-full relative" />

                {/* Slide-over Attendees Drawer */}
                {showRosterDrawer && (
                  <div className="w-80 sm:w-96 bg-[#0c1e28] border-l border-slate-700/80 p-4 flex flex-col z-20 shadow-2xl overflow-y-auto">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-700/60 mb-3">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <CheckSquare className="w-4 h-4 text-teal-400" />
                        Who Joined & Live Duration
                      </span>
                      <div className="flex items-center gap-2">
                        <button onClick={refreshLive} className="text-slate-400 hover:text-white" title="Refresh">
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => setShowRosterDrawer(false)} className="text-slate-400 hover:text-white">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-800 flex-1 overflow-y-auto">
                      {roster.length === 0 && <div className="py-6 text-center text-xs text-slate-400">No students in this batch.</div>}
                      {roster.map((s) => {
                        const j = joinedMap[studentKeyOf(s)];
                        const dur = typeof j?.durationMinutes === 'number' && j.durationMinutes > 0
                          ? j.durationMinutes
                          : (j?.joinedAt ? Math.max(0, Math.round((Date.now() - new Date(j.joinedAt)) / 60000)) : 0);
                        return (
                          <div key={studentKeyOf(s)} className="py-2.5 flex items-center justify-between text-xs">
                            <div className="min-w-0 pr-2">
                              <span className="font-bold text-white truncate block">{s.name}</span>
                              {j && (
                                <span className="text-[10px] text-slate-400">
                                  {selfMarkOf(live, s) ? <b className="text-emerald-700">✓ Marked</b> : <b className="text-rose-700">Not marked</b>} · joined {fmtTime(j.joinedAt)} · <span className={dur >= 105 ? 'text-emerald-400 font-bold' : 'text-amber-400 font-medium'}>{dur}m attended</span>
                                </span>
                              )}
                            </div>
                            {j
                              ? <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${dur >= 105 ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40' : (j.late ? 'bg-amber-950 text-amber-300' : 'bg-teal-950 text-teal-300')}`}>{dur >= 105 ? '✓ 1h 45m+ (Present)' : (j.late ? 'Late' : 'Active')}</span>
                              : <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">Not yet</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Slide-over Materials Drawer */}
                {showMaterialsDrawer && (
                  <div className="w-80 sm:w-96 bg-[#0c1e28] border-l border-slate-700/80 p-4 flex flex-col z-20 shadow-2xl overflow-y-auto">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-700/60 mb-3">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <BookOpen className="w-4 h-4 text-teal-400" />
                        Session Materials
                      </span>
                      <button onClick={() => setShowMaterialsDrawer(false)} className="text-slate-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="space-y-2">
                      {batchMaterials.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">No materials assigned to this batch.</div>
                      ) : (
                        batchMaterials.map((m) => (
                          <button
                            key={m._id}
                            type="button"
                            onClick={() => setViewerMaterial(m)}
                            className="w-full text-left p-2.5 rounded-xl border border-slate-700 bg-slate-800/60 hover:border-teal-400 flex items-center gap-2.5 text-xs text-white cursor-pointer"
                          >
                            <span className="w-8 h-8 rounded-lg bg-teal-500/20 text-teal-300 flex items-center justify-center font-bold text-[10px] shrink-0">{m.fileFormat}</span>
                            <span className="min-w-0">
                              <span className="block font-bold truncate">{m.title}</span>
                              <span className="block text-[10px] text-slate-400 truncate">{m.category}</span>
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          <div className="bg-[#0b242c] p-5 rounded-2xl border border-[#16414e] text-white flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md">
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />LIVE
                </span>
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-xs font-mono font-bold text-amber-300">
                  <Clock className="w-3.5 h-3.5" />{fmtTimer(elapsed)}
                </span>
                {live.classroomMode ? (
                  <span className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs font-bold text-amber-200">
                    🏫 Classroom session · {roster.length} students in class
                  </span>
                ) : (
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-900/90 border border-slate-700 text-xs font-bold text-teal-200">
                  <Users className="w-3.5 h-3.5" />{(live.joins || []).length}/{roster.length} joined
                </span>
                )}
              </div>
              <h2 className="text-xl font-extrabold mt-1.5">{live.topic || live.batch}</h2>
              <p className="text-xs text-slate-300">{live.batch} · {live.classroomMode ? 'Share your screen on the projector — students do not join online' : 'ThoughtFlows Live Classroom'}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={() => setIsFullView(true)}
                className="px-3.5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-bold flex items-center gap-1.5 text-white cursor-pointer shadow-md transition-all">
                <Maximize2 className="w-4 h-4" /><span>Full View</span>
              </button>
              {live.classroomMode ? (
                <button onClick={() => setProjectorOpen(true)}
                  className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5"><CheckSquare className="w-4 h-4" />Attendance list</button>
              ) : (<>
              <button onClick={() => { try { navigator.clipboard.writeText(inviteText().replace(/\*/g, '')); flash('Invite copied'); } catch (_) {} }}
                className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5"><Copy className="w-4 h-4" />Copy invite</button>
              <button onClick={() => window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(inviteText())}`, '_blank')}
                className="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold flex items-center gap-1.5"><Send className="w-4 h-4" />WhatsApp batch</button>
              </>)}
              <ClassRecordButton sessionId={live.sessionId} onMessage={(m) => flash(m, 5000)} />
              <button onClick={handleEnd} className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold">End Class</button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              <div className="relative">
                <div
                  className={isFullView ? 'bg-[#030b0f]' : 'relative w-full'}
                  style={isFullView && fullRect
                    ? { position: 'fixed', top: fullRect.top, left: fullRect.left, width: fullRect.width, height: fullRect.height, zIndex: 101 }
                    : { height: 620 }}
                >
                  <LiveClassroom
                    key={live.sessionId}
                    getJoinDetails={joinDetails}
                    height="100%"
                    isHost
                    startCamera={false}
                    onLeft={() => flash('You left the classroom. The class is still live — rejoin anytime, or click "End Class" when you\'re done.', 6000)}
                  />
                </div>
                {isFullView && (
                  <div className="h-[620px] w-full rounded-2xl bg-slate-950/80 border border-slate-800 flex flex-col items-center justify-center text-slate-400 gap-2">
                    <Maximize2 className="w-8 h-8 text-teal-400 animate-pulse" />
                    <span className="text-sm font-semibold text-slate-200">Classroom is currently open in Full View mode</span>
                    <span className="text-xs text-slate-500">Minimize Full View above to return to this layout</span>
                  </div>
                )}
              </div>
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm space-y-3">
                <div className="text-xs font-bold text-slate-900">Session materials</div>
                {batchMaterials.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-400">No materials assigned to {roomBatch?.name}. Assign them from Library & Materials.</div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {batchMaterials.map((m) => (
                      <button
                        key={m._id}
                        type="button"
                        onClick={() => setViewerMaterial(m)}
                        className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-teal-400 flex items-center gap-3 text-xs cursor-pointer"
                      >
                        <span className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-[10px] shrink-0">{m.fileFormat}</span>
                        <span className="min-w-0"><span className="block font-bold text-slate-900 truncate">{m.title}</span><span className="block text-[10px] text-slate-500 truncate">{m.category}</span></span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-4">
              {live.classroomMode ? (
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm space-y-3">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 pb-3 border-b border-slate-100"><MonitorUp className="w-4 h-4 text-[#00897b]" />Classroom session</div>
                <ul className="text-[11px] text-slate-600 space-y-1.5 list-disc pl-4">
                  <li>Only you are in this room — students attend in the classroom and cannot join online.</li>
                  <li>Click the <b>screen-share</b> button in the room to show your screen on the projector.</li>
                  <li>The timer shows how long the class has run. Click <b>Record</b> only if this class must be recorded — it saves your shared screen and mic to Class Recordings.</li>
                  <li>Students mark their own attendance. Check it in <b>Attendance list</b>, or after <b>End Class</b>.</li>
                </ul>
                <button onClick={() => setProjectorOpen(true)} className="w-full py-2.5 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-xs font-bold flex items-center justify-center gap-1.5"><CheckSquare className="w-4 h-4" />Attendance list · {roster.length} students</button>
              </div>
              ) : (
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5"><CheckSquare className="w-4 h-4 text-[#00897b]" />Who joined (Live Duration)</span>
                  <button onClick={refreshLive} className="text-slate-400 hover:text-slate-700" title="Refresh"><RefreshCw className="w-3.5 h-3.5" /></button>
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {roster.length === 0 && <div className="py-6 text-center text-xs text-slate-400">No students in this batch.</div>}
                  {roster.map((s) => {
                    const j = joinedMap[studentKeyOf(s)];
                    const dur = typeof j?.durationMinutes === 'number' && j.durationMinutes > 0
                      ? j.durationMinutes
                      : (j?.joinedAt ? Math.max(0, Math.round((Date.now() - new Date(j.joinedAt)) / 60000)) : 0);
                    return (
                      <div key={studentKeyOf(s)} className="py-2 flex items-center justify-between text-xs">
                        <div className="min-w-0 pr-2">
                          <span className="font-semibold text-slate-800 truncate block">{s.name}</span>
                          {j && (
                            <span className="text-[10px] text-slate-400">
                              {selfMarkOf(live, s) ? <b className="text-emerald-700">✓ Marked</b> : <b className="text-rose-700">Not marked</b>} · joined {fmtTime(j.joinedAt)} · <span className={dur >= 105 ? 'text-emerald-600 font-bold' : 'text-amber-600 font-medium'}>{dur}m attended</span>
                            </span>
                          )}
                        </div>
                        {j
                          ? <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${dur >= 105 ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : (j.late ? 'bg-amber-50 text-amber-700' : 'bg-teal-50 text-teal-700')}`}>{dur >= 105 ? '✓ 1h 45m+ (Present)' : (j.late ? 'Late' : 'Active')}</span>
                          : <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Not yet</span>}
                      </div>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-400 mt-2">Tracks active online duration in real-time. Students must attend at least 1 hour and 45 minutes (105 mins) before the Present option unlocks in attendance review.</p>
              </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm flex flex-col">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 pb-3 border-b border-slate-100">
                  <MessageSquare className="w-4 h-4 text-[#00897b]" />Session notes <span className="text-[10px] font-medium text-slate-400">· shared with the batch</span>
                </div>
                <div className="space-y-2 mt-3 max-h-56 overflow-y-auto">
                  {(live.notes || []).length === 0
                    ? <div className="py-6 text-center text-xs text-slate-400">Key points, homework, codes to revise…</div>
                    : live.notes.map((n, i) => (
                      <div key={i} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"><div className="text-[10px] text-slate-400">{fmtTime(n.at)}</div><p className="text-slate-700">{n.text}</p></div>
                    ))}
                </div>
                <form onSubmit={handleAddNote} className="mt-3 pt-3 border-t border-slate-100 flex gap-2">
                  <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note…" className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-teal-500" />
                  <button type="submit" className="px-3.5 py-2 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-xs font-bold">Add</button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {projectorOpen && (roomBatch || batch) && (
        <ClassroomProjectorMode
          trainerId={trainerId}
          trainerName={trainerName}
          batch={roomBatch || batch}
          initialTopic={live?.topic || topic.trim() || (roomBatch || batch).module || ''}
          onClose={() => setProjectorOpen(false)}
          onSaved={() => onAttendanceSaved?.()}
        />
      )}
      {endReview && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 relative max-h-[90vh] overflow-y-auto">
            <button onClick={skipEndReview} className="absolute top-4 right-4 p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
            <h3 className="text-base font-bold text-slate-900">Class ended — attendance &amp; session remarks</h3>
            <p className="text-xs text-slate-500 mt-0.5">{endReview.batch?.name} · {endReview.session.topic || 'Class'} · filled from what the students marked</p>

            <div className="bg-teal-50/80 border border-teal-200 rounded-xl p-3 my-3 text-xs text-teal-950 space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-teal-900">
                <span>🛡</span> Online Attendance & Syllabus Policy
              </div>
              <div className="text-[11px] text-teal-800">
                • <strong>Online Attendance Rule:</strong> Option to mark attendance as Present is available <strong>only after attending at least 1 hour and 45 minutes</strong> (105 mins).
              </div>
              <div className="text-[11px] text-teal-800">
                • <strong>Syllabus Tracker:</strong> Confirming attendance automatically marks and updates <strong>"{endReview.session.topic || endReview.batch.module || 'Session Topic'}"</strong> in the batch syllabus tracker.
              </div>
            </div>

            <div className="divide-y divide-slate-100 mt-4">
              {(endReview.batch?.students || []).map((s) => {
                const k = studentKeyOf(s);
                const j = (endReview.session?.joins || []).find((x) => x.studentId === k || x.name === s.name);
                const dur = typeof j?.durationMinutes === 'number' && j.durationMinutes > 0
                  ? j.durationMinutes
                  : (j?.joinedAt ? Math.max(0, Math.round(((j.lastJoinAt ? new Date(j.lastJoinAt) : new Date(endReview.session.endedAt || Date.now())) - new Date(j.joinedAt)) / 60000)) : 0);
                const own = selfMarkOf(endReview.session, s);
                const canMarkPresent = dur >= 105 || Boolean(own?.direct);
                return (
                  <div key={k} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800 truncate block">{s.name}</span>
                      <div className={`mt-0.5 text-[10px] font-semibold ${own ? 'text-emerald-700' : 'text-rose-700'}`}>{own ? `Marked by student at ${fmtTime(own.at)}` : 'Did not mark attendance'}</div>
                      <div className="mt-0.5">
                        {own?.direct ? null : canMarkPresent ? (
                          <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            ✓ {Math.floor(dur / 60)}h {dur % 60}m (Eligible for Present)
                          </span>
                        ) : j ? (
                          <span className="text-[10px] text-amber-700 font-medium bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                            ⏱ {dur}m / 105m (Under 1h 45m req)
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Did not join online</span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {['Present', 'Late', 'Absent'].map((v) => {
                        const isPresentDisabled = v === 'Present' && !canMarkPresent;
                        return (
                          <button
                            key={v}
                            disabled={isPresentDisabled}
                            title={isPresentDisabled ? `Present is locked: student attended ${dur}m (requires at least 1 hr 45 min)` : `Mark ${v}`}
                            onClick={() => {
                              if (isPresentDisabled) return;
                              setEndReview((r) => ({ ...r, marks: { ...r.marks, [k]: v } }));
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                              isPresentDisabled
                                ? 'opacity-40 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                                : endReview.marks[k] === v
                                  ? (v === 'Present' ? 'bg-emerald-600 text-white border-emerald-600' : v === 'Late' ? 'bg-amber-500 text-white border-amber-500' : 'bg-rose-600 text-white border-rose-600')
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {isPresentDisabled ? '🔒 ' : ''}{v}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <details className="mt-5 rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer text-sm font-bold text-slate-900">Engagement of each student</summary>
              <EngagementReport sessionId={endReview.session.sessionId || endReview.session._id} />
            </details>
            <div className="mt-5 pt-4 border-t border-slate-200">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">📝 Your remarks for this session</h4>
              <p className="text-[11px] text-slate-500 mb-3">Seen by you, the Trainer Manager and Trainer Head. You can edit them later from Batch Desk → Past classes.</p>
              <SessionRemarksForm
                value={endReview.remarks}
                onChange={(remarks) => setEndReview((r) => ({ ...r, remarks }))}
              />
            </div>
            <CompletedTopicsPicker
              batchName={endReview.batch?.name}
              course={endReview.batch?.course || ''}
              sessionTopic={endReview.session?.topic || ''}
              selected={selectedTopics}
              onChange={setSelectedTopics}
            />
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={skipEndReview} disabled={savingAtt} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50">{hasRemarks(endReview.remarks) || selectedTopics.length > 0 ? 'Save without attendance' : 'Skip for now'}</button>
              <button onClick={saveReviewedAttendance} disabled={savingAtt} className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#009688] hover:bg-[#00897b] text-white disabled:opacity-50">{savingAtt ? 'Saving…' : hasRemarks(endReview.remarks) ? 'Save attendance & remarks' : 'Save attendance & update syllabus'}</button>
            </div>
          </div>
        </div>
      )}
      {viewerMaterial && (
        <LmsMaterialViewer
          material={viewerMaterial}
          canDownload={canDownload}
          onClose={() => setViewerMaterial(null)}
        />
      )}
    </div>
  );
}

// All my batches in two sections — Classroom and Online — so every batch is visible at a
// glance (it used to be one batch at a time in a small dropdown). Click a card to open it.
const minsOf = (t = '') => {
  const m = String(t).match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return 9999;
  let h = Number(m[1]) % 12;
  if (/pm/i.test(m[3] || '')) h += 12;
  return h * 60 + Number(m[2] || 0);
};
function BatchSections({ batches, selectedId, onPick }) {
  const sorted = [...batches].sort((a, b) => minsOf(a.timing) - minsOf(b.timing) || String(a.name).localeCompare(String(b.name)));
  const classroom = sorted.filter((b) => isClassroomBatch(b));
  const online = sorted.filter((b) => !isClassroomBatch(b));
  const card = (b) => {
    const on = b.id === selectedId;
    return (
      <button key={b.id} type="button" onClick={() => onPick(b.id)}
        className={`text-left rounded-xl border px-3.5 py-2.5 transition-all ${on ? 'border-teal-500 bg-teal-50 ring-2 ring-teal-200' : 'border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50'}`}>
        <div className="text-sm font-bold text-slate-900 truncate">{b.name}</div>
        <div className="text-[11px] text-slate-500 truncate">{[b.course, b.timing].filter(Boolean).join(' · ') || '—'}</div>
        <div className="flex items-center gap-1.5 mt-1 text-[10.5px] font-semibold">
          <span className="text-slate-600">{(b.students || []).length} students</span>
          {b.guest && <span className="px-1.5 rounded bg-amber-100 text-amber-800">Handover</span>}
          {b.cover && <span className="px-1.5 rounded bg-violet-100 text-violet-800">Substitute{b.ownerTrainerName ? ` for ${b.ownerTrainerName}` : ''}</span>}
          {on && <span className="ml-auto text-teal-700">Selected</span>}
        </div>
      </button>
    );
  };
  const section = (title, list, empty, tone) => (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className={`text-xs font-extrabold ${tone}`}>{title}</span>
        <span className="text-[11px] text-slate-400">{list.length}</span>
      </div>
      {list.length
        ? <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">{list.map(card)}</div>
        : <div className="text-[11px] text-slate-400 px-1">{empty}</div>}
    </div>
  );
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 text-slate-900">
      <div className="text-sm font-extrabold">My batches <span className="text-xs font-semibold text-slate-400">· pick a batch to start its class</span></div>
      {section('💻 Online classes', online, 'No online batches.', 'text-sky-700')}
      {section('🏫 Classroom batches', classroom, 'No classroom batches.', 'text-amber-700')}
    </div>
  );
}
