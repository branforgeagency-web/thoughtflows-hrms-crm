import React, { useCallback, useEffect, useState } from 'react';
import { ListChecks, Megaphone, Video, RefreshCw, ExternalLink, Lock, Trash2, ChevronDown, Check } from 'lucide-react';
import {
  getBatchSyllabus,
  saveBatchSyllabus,
  getBatchDetail,
  updateStudentBatchProgress,
  getBatchAnnouncements,
  createBatchAnnouncement,
  deleteBatchAnnouncement,
  getLiveClassHistory,
  saveLiveClassRecording,
  saveLiveClassRemarks
} from '../services/api';
import SyllabusSections, { DayTag, groupModules } from './syllabus/SyllabusSections';
import { BatchStagePanel, MyStageBatches } from './BatchStages';
import EngagementReport from './EngagementReport';
import SessionRemarksForm, { emptyRemarks, hasRemarks, REMARK_COVERAGE_LABEL } from './SessionRemarksForm';

// Trainer's per-batch desk:
//   • Syllabus tracker — tick modules as they are covered; students see the progress
//   • Announcements — one message to every student of the batch
//   • Class recordings — add the Drive / video link after class so students can replay
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const inputCls = 'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';
const namesOf = (list) => (list.length > 6 ? `${list.slice(0, 6).join(', ')} and ${list.length - 6} more` : list.join(', '));
const card = 'bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm';

export default function TrainerBatchDesk({ batches = [], trainers = [] }) {
  const [batchId, setBatchId] = useState('');
  const batch = batches.find((b) => b.id === batchId) || batches[0] || null;
  const [toast, setToast] = useState('');
  const flash = (m, ms = 3500) => { setToast(m); setTimeout(() => setToast(''), ms); };

  // ---- syllabus (module list is Head-of-Trainer managed; trainers only tick progress) ----
  const [modules, setModules] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [hasCourseSyllabus, setHasCourseSyllabus] = useState(true);
  const [notAllocated, setNotAllocated] = useState(false);
  const [sylCourse, setSylCourse] = useState(''); // the course the server matched to this batch
  const [savingSyl, setSavingSyl] = useState(false);
  const [sylMeta, setSylMeta] = useState(null); // { owner, viewer, contributions }
  const applySyllabus = (syl) => {
    setModules((syl?.modules || []).map((m) => ({ ...m, done: Boolean(m.done) })));
    setSylMeta({ owner: syl?.owner || null, viewer: syl?.viewer || null, contributions: syl?.contributions || [] });
  };

  // ---- announcements ----
  const [posts, setPosts] = useState([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annMsg, setAnnMsg] = useState('');
  const [posting, setPosting] = useState(false);

  // ---- recordings ----
  const [sessions, setSessions] = useState([]);
  const [recDrafts, setRecDrafts] = useState({});

  // ---- individual student progress & attendance inside batch ----
  const [batchDetail, setBatchDetail] = useState(null);
  const [togglingCell, setTogglingCell] = useState('');
  const [openStudent, setOpenStudent] = useState(''); // whose topics are open in the table

  const load = useCallback(async () => {
    if (!batch) return;
    try {
      const [syl, ann, hist, detail] = await Promise.all([
        getBatchSyllabus(batch.name, batch.course).catch(() => ({ modules: [], hasCourseSyllabus: true })),
        getBatchAnnouncements({ batch: batch.name }).catch(() => []),
        getLiveClassHistory({ batch: batch.name }).catch(() => []),
        getBatchDetail(batch.batchId || batch.name).catch(() => null)
      ]);
      applySyllabus(syl);
      setDirty(false);
      setHasCourseSyllabus(syl?.hasCourseSyllabus !== false);
      setNotAllocated(Boolean(syl?.notAllocated));
      setSylCourse(syl?.course || '');
      setPosts(Array.isArray(ann) ? ann : []);
      setSessions(Array.isArray(hist) ? hist : []);
      setBatchDetail(detail);
      setRecDrafts({});
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not load this batch')}`);
    }
  }, [batch?.batchId, batch?.name, batch?.course]);

  const handleToggleStudentModule = async (st, moduleName, currentDone) => {
    const sid = st.studentId || st._id;
    const key = `${sid}:${moduleName}`;
    setTogglingCell(key);
    try {
      await updateStudentBatchProgress(sid, { moduleName, done: !currentDone });
      await load();
      flash(`✓ Updated "${moduleName}" for ${st.name}`);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not update student module')}`, 4500);
    } finally {
      setTogglingCell('');
    }
  };

  useEffect(() => { load(); }, [load]);
  // Must stay above the early return below (hooks run in the same order every render)
  const [remarkEdit, setRemarkEdit] = useState(null); // { sessionId, value }
  const [savingRemark, setSavingRemark] = useState(false);
  const [markingIdx, setMarkingIdx] = useState(-1);
  const [openTopics, setOpenTopics] = useState({});
  const [reportFor, setReportFor] = useState({}); // past classes whose engagement was opened

  if (!batch) {
    return (
      <div className="space-y-4">
        <div className={`${card} text-center text-xs text-slate-500 py-10`}>No batch has been allocated to you yet. Head of Trainer allocates students to you from the Allocation Desk.</div>
        <MyStageBatches />
      </div>
    );
  }

  const doneCount = modules.filter((m) => m.done).length;
  const pct = modules.length ? Math.round((doneCount / modules.length) * 100) : 0;
  const sections = groupModules(modules.map((m) => m.name));
  const nextIdx = modules.findIndex((m) => !m.done && !m.lockedForMe);

  // Trainers may only tick/untick existing modules — the module list itself (adding,
  // renaming, removing, reordering) is managed solely by the Head of Trainer, per course.
  const toggleModule = (i) => {
    if (modules[i]?.lockedForMe) return;
    setModules((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], done: !next[i].done };
      return next;
    });
    setDirty(true);
  };

  const doneText = (name, credit) => {
    if (!credit) return `✓ "${name}" marked done today`;
    const n = credit.completed.length;
    if (!n && credit.waiting.length) return `✓ "${name}" marked done today. Now take today's attendance: students marked present get it completed.`;
    return `✓ "${name}" completed for ${n} present student${n === 1 ? '' : 's'}${credit.absent.length ? `, not for ${credit.absent.length} absent` : ''}${credit.waiting.length ? `. ${credit.waiting.length} without attendance yet` : ''}`;
  };
  // One tap: mark a module done today (or undo) — saved at once, students of the batch follow
  const markModule = async (i, done) => {
    const m = modules[i];
    if (!m || m.lockedForMe) return;
    if (!done && !window.confirm(`Undo "${m.name}"? It will be unmarked for this batch and its students.`)) return;
    setMarkingIdx(i);
    try {
      const next = modules.map((x, k) => ({ name: x.name, done: k === i ? done : x.done }));
      const doc = await saveBatchSyllabus({ batch: batch.name, course: batch.course, modules: next });
      applySyllabus(doc);
      setDirty(false);
      flash((doc?.blocked || []).length ? `⚠ Not changed — assigned to another trainer: ${doc.blocked.join(', ')}`
        : done ? doneText(m.name, (doc?.modules || []).find((x) => x.name === m.name)?.credit) : `"${m.name}" unmarked`, 6000);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not save')}`, 5000);
    } finally { setMarkingIdx(-1); }
  };

  const toggleTopicDone = async (modIdx, topicName) => {
    const m = modules[modIdx];
    if (!m || m.lockedForMe) return;
    setMarkingIdx(modIdx);
    try {
      const cur = (m.completedTopics || []).map((t) => String(t?.name || t || '').trim()).filter(Boolean);
      const exists = cur.some((t) => t.toLowerCase() === topicName.trim().toLowerCase());
      const nextCompleted = exists ? cur.filter((t) => t.toLowerCase() !== topicName.trim().toLowerCase()) : [...cur, topicName.trim()];
      const allTopicsDone = Array.isArray(m.topics) && m.topics.length > 0 && m.topics.every((tp) => nextCompleted.some((c) => c.toLowerCase() === tp.trim().toLowerCase()));
      const next = modules.map((x, k) => k === modIdx
        ? { name: x.name, done: allTopicsDone ? true : x.done, completedTopics: nextCompleted }
        : { name: x.name, done: x.done });
      const doc = await saveBatchSyllabus({ batch: batch.name, course: batch.course, modules: next });
      applySyllabus(doc);
      setDirty(false);
      flash(exists ? `Unmarked topic "${topicName}"` : `✓ Topic "${topicName}" marked completed`);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not update topic')}`, 4500);
    } finally { setMarkingIdx(-1); }
  };

  const saveSyllabus = async () => {
    setSavingSyl(true);
    try {
      const doc = await saveBatchSyllabus({ batch: batch.name, course: batch.course, modules: modules.map((m) => ({ name: m.name, done: m.done })) });
      applySyllabus(doc);
      setDirty(false);
      flash((doc?.blocked || []).length
        ? `✓ Saved · not changed (assigned to another trainer): ${doc.blocked.join(', ')}`
        : '✓ Progress saved — students of this batch see it', (doc?.blocked || []).length ? 6000 : 3500);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not save progress')}`, 5000);
    } finally {
      setSavingSyl(false);
    }
  };

  const postAnnouncement = async (e) => {
    e.preventDefault();
    if (!annTitle.trim()) return;
    setPosting(true);
    try {
      const doc = await createBatchAnnouncement({ batch: batch.name, title: annTitle.trim(), message: annMsg.trim() });
      setPosts((prev) => [doc, ...prev]);
      setAnnTitle('');
      setAnnMsg('');
      flash(`✓ Sent to ${batch.students.length} student${batch.students.length === 1 ? '' : 's'} of ${batch.name}`);
    } catch (err) {
      flash(`⚠ ${errOf(err, 'Could not send')}`, 5000);
    } finally {
      setPosting(false);
    }
  };

  const removeAnnouncement = async (p) => {
    if (!window.confirm(`Delete "${p.title}"? Students will no longer see it on their dashboard.`)) return;
    try {
      await deleteBatchAnnouncement(p._id);
      setPosts((prev) => prev.filter((x) => x._id !== p._id));
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not delete')}`);
    }
  };

  // Post-class remarks editor (one session open at a time)
  const saveRemarks = async () => {
    if (!remarkEdit || !hasRemarks(remarkEdit.value)) return;
    setSavingRemark(true);
    try {
      const res = await saveLiveClassRemarks(remarkEdit.sessionId, remarkEdit.value);
      setSessions((prev) => prev.map((x) => (x.sessionId === remarkEdit.sessionId ? { ...x, trainerRemarks: res.trainerRemarks } : x)));
      setRemarkEdit(null);
      flash('✓ Session remarks saved');
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not save remarks')}`, 5000);
    } finally {
      setSavingRemark(false);
    }
  };

  const saveRecording = async (s) => {
    const url = (recDrafts[s.sessionId] ?? s.recordingUrl ?? '').trim();
    try {
      await saveLiveClassRecording(s.sessionId, url);
      setSessions((prev) => prev.map((x) => (x.sessionId === s.sessionId ? { ...x, recordingUrl: url } : x)));
      setRecDrafts((d) => { const n = { ...d }; delete n[s.sessionId]; return n; });
      flash(url ? '✓ Recording link saved — the batch has been notified' : 'Recording link removed');
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not save the link')}`, 5000);
    }
  };

  return (
    <div className="space-y-5 max-w-[1280px]">
      {toast && <div className="p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold">{toast}</div>}

          <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900 truncate">{batch.name}</h2>
          <p className="text-xs text-slate-500">{[batch.course, `${batch.students.length} students`, batch.mode, batch.timing].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex items-center gap-2">
          {batches.length > 1 && (
            <select value={batch.id} onChange={(e) => setBatchId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">
              {batches.map((b) => <option key={b.id} value={b.id}>{b.guest ? `🔁 ${b.name} (handover)` : b.noBatch ? `${b.name} (no batch yet)` : b.name}</option>)}
            </select>
          )}
          <button onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh"><RefreshCw className="w-4 h-4" /></button>
        </div>
      </div>

      {!batch.guest && <BatchStagePanel batch={batch.batchId || batch.name} trainers={trainers} reloadKey={doneCount} />}
      <MyStageBatches />

      {(batch.guest || sylMeta?.viewer?.isGuest) && (
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
          <b>🔁 Module handover batch</b> — you are taking {modules.filter((m) => m.assignedTrainerId === sylMeta?.viewer?.trainerId).length || 'some'} module(s) of this batch
          {sylMeta?.owner?.trainerName ? <> from <b>{sylMeta.owner.trainerName}</b>{sylMeta.owner.branch ? ` (${sylMeta.owner.branch})` : ''}</> : ''}.
          You can tick only the modules assigned to you; your branch is recorded with each one you complete.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* ---------------- Syllabus tracker (view-only list; Head of Trainer manages modules) ---------------- */}
        <div className={`${card} lg:col-span-7 space-y-4 font-montserrat`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-[#00897b]" />
              <h3 className="text-sm font-bold text-slate-900">Syllabus tracker</h3>
            </div>
            <span className="text-xs font-bold text-slate-600">{doneCount}/{modules.length} · {pct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-[#00897b] transition-all" style={{ width: `${pct}%` }} /></div>

          {modules.length === 0 ? (
            <p className="text-xs text-slate-500 py-3 flex items-start gap-1.5">
              <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" />
              {notAllocated
                ? `The ${sylCourse || batch.course || 'course'} syllabus is not allocated to you yet. Ask your Trainer Manager or the Head of Training.`
                : hasCourseSyllabus === false
                ? `There is no published syllabus for "${sylCourse || batch.course || 'this course'}" yet. It appears here by itself once the Head of Training publishes it.`
                : "No modules on this course's syllabus yet."}
            </p>
          ) : (
            <>
              {nextIdx >= 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-teal-50 border border-teal-200 px-4 py-3">
                  <div className="min-w-0"><div className="text-xs font-semibold text-teal-800">Next to teach</div><div className="text-sm font-bold text-slate-900">{modules[nextIdx].name}</div></div>
                  <button type="button" disabled={markingIdx >= 0} onClick={() => markModule(nextIdx, true)} className="shrink-0 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50">{markingIdx === nextIdx ? 'Saving…' : 'Done today'}</button>
                </div>
              )}
              <SyllabusSections
                key={batch.id}
                groups={sections}
                openFirst={sections.find((g) => g.items.some((x) => x.index === nextIdx))?.section}
                isDone={(x) => modules[x.index]?.done}
                doneWord="done"
                renderItem={(x) => {
                  const m = modules[x.index];
                  const i = x.index;
                  const topics = Array.isArray(m.topics) ? m.topics : [];
                  const doneTopicSet = new Set((m.completedTopics || []).map((t) => String(t?.name || t || '').trim().toLowerCase()));
                  const topicsOpen = Boolean(openTopics[m.name]);
                  return (
                    <div className="py-2.5 text-sm">
                      <div className="flex items-center gap-3">
                        {m.lockedForMe
                          ? <Lock className="w-5 h-5 p-0.5 text-slate-400 shrink-0" aria-label="Assigned to another trainer" />
                          : <span className={`w-5 h-5 rounded-full shrink-0 grid place-items-center text-[11px] font-black ${m.done ? 'bg-teal-600 text-white' : 'border-2 border-slate-300 text-transparent'}`}>✓</span>}
                        <div className="flex-1 min-w-0">
                          <div className={`font-semibold leading-snug ${m.done || m.lockedForMe ? 'text-slate-600' : 'text-slate-900'}`}>{i + 1}. {x.title}</div>
                          <DayTag m={m} />
                          {m.done && m.doneAt && <div className="text-xs text-emerald-700 mt-0.5">Taught {fmtDate(m.doneAt)}{m.doneBy ? ` by ${m.doneBy}` : ''}{m.doneBranch ? ` (${m.doneBranch})` : ''}{m.sessionCount ? `, ${m.sessionCount} session${m.sessionCount > 1 ? 's' : ''}` : ''}</div>}
                          {m.done && m.credit && (
                            <div className="text-xs text-slate-600 mt-0.5 space-y-0.5">
                              <div>Completed by {m.credit.completed.length} student{m.credit.completed.length === 1 ? '' : 's'}{m.credit.completed.length ? `: ${namesOf(m.credit.completed)}` : ''}</div>
                              {m.credit.absent.length > 0 && <div className="text-rose-700">Absent: {namesOf(m.credit.absent)}</div>}
                              {m.credit.waiting.length > 0 && <div className="text-amber-800">Attendance not taken: {namesOf(m.credit.waiting)}</div>}
                            </div>
                          )}
                          {m.assignedTrainerId && !m.done && <div className="text-xs text-amber-800 mt-0.5">{m.assignedTrainerId === sylMeta?.viewer?.trainerId ? 'Assigned to you' : `Assigned to ${m.assignedTrainerName}`}{m.assignedBranch ? ` (${m.assignedBranch})` : ''}</div>}
                          {topics.length > 0 && (
                            <div className="mt-1.5">
                              <button
                                type="button"
                                aria-expanded={topicsOpen}
                                onClick={() => setOpenTopics((p) => ({ ...p, [m.name]: !p[m.name] }))}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-200 text-xs font-semibold text-slate-700 hover:text-teal-800 cursor-pointer transition-colors"
                              >
                                <span>{topics.filter((tp) => m.done || doneTopicSet.has(tp.trim().toLowerCase())).length}/{topics.length} topics</span>
                                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${topicsOpen ? 'rotate-180' : ''}`} />
                              </button>
                            </div>
                          )}
                        </div>
                        {!m.lockedForMe && (m.done ? (
                          <button type="button" disabled={markingIdx >= 0} onClick={() => markModule(i, false)} className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-50">{markingIdx === i ? '…' : 'Undo'}</button>
                        ) : (
                          <button type="button" disabled={markingIdx >= 0} onClick={() => markModule(i, true)} className="shrink-0 px-3 py-1.5 rounded-lg border border-teal-300 bg-white hover:bg-teal-50 text-teal-800 text-xs font-bold cursor-pointer disabled:opacity-50">{markingIdx === i ? 'Saving…' : 'Done today'}</button>
                        ))}
                      </div>
                      {topicsOpen && topics.length > 0 && (
                        <ul className="mt-2 ml-8 pl-3 border-l-2 border-teal-200 space-y-1">
                          {topics.map((tp, ti) => {
                            const tpDone = m.done || doneTopicSet.has(String(tp).trim().toLowerCase());
                            return (
                              <li key={ti}>
                                <button
                                  type="button"
                                  disabled={m.lockedForMe || markingIdx >= 0}
                                  onClick={() => toggleTopicDone(i, tp)}
                                  className="w-full flex items-center gap-2 py-1 text-left text-xs rounded hover:bg-slate-50 px-1.5 cursor-pointer disabled:cursor-default"
                                >
                                  <span className={`w-4 h-4 rounded shrink-0 flex items-center justify-center ${tpDone ? 'bg-emerald-600 text-white' : 'border border-slate-300 bg-white'}`}>
                                    {tpDone && <Check className="w-3 h-3" strokeWidth={3} />}
                                  </span>
                                  <span className={tpDone ? 'text-slate-700 font-semibold' : 'text-slate-600'}>{tp}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                }}
              />
            </>
          )}
          <p className="text-[10px] text-slate-400 flex items-center gap-1"><Lock className="w-3 h-3 shrink-0" /><span>The syllabus is published by the Head of Training / Trainer Manager. Tap <b>Done today</b> after teaching a module — your name and today's date are saved, and it is completed for the students marked present or late today. You can take attendance before or after.</span></p>
          {(sylMeta?.contributions || []).length > 1 && (
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 space-y-1.5">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Trainers on this batch</div>
              {sylMeta.contributions.map((c) => (
                <div key={`${c.trainerId}-${c.branch}`} className="text-[11px] text-slate-700 flex flex-wrap items-center gap-1.5">
                  <b>{c.trainerName}</b>{c.branch && <span className="text-sky-700">📍 {c.branch}</span>}
                  <span className="text-slate-500">· ✓ {c.completed.length} completed{c.pending.length ? ` · ⏳ ${c.pending.length} assigned` : ''}{c.sessions ? ` · ${c.sessions} sessions` : ''}</span>
                  {c.isPrimary && <span className="text-[9px] font-bold text-teal-700 bg-teal-50 border border-teal-200 px-1 rounded">Batch trainer</span>}
                </div>
              ))}
            </div>
          )}

          {dirty && (
            <button onClick={saveSyllabus} disabled={savingSyl || modules.length === 0} className="w-full py-2.5 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-xs font-bold disabled:opacity-40">
              {savingSyl ? 'Saving…' : 'Save progress'}
            </button>
          )}
        </div>

        {/* ---------------- Announcements ---------------- */}
        <div className={`${card} lg:col-span-5 space-y-4`}>
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#00897b]" />
            <h3 className="text-sm font-bold text-slate-900">Announce to the batch</h3>
          </div>
          <form onSubmit={postAnnouncement} className="space-y-2">
            <input value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} maxLength={140} placeholder="Title (e.g. Saturday class moved to 10 AM)" className={inputCls} />
            <textarea rows={3} value={annMsg} onChange={(e) => setAnnMsg(e.target.value)} maxLength={2000} placeholder="Details (optional)" className={inputCls} />
            <button type="submit" disabled={posting || !annTitle.trim()} className="w-full py-2.5 rounded-xl bg-[#0c1921] hover:bg-[#152a36] text-white text-xs font-bold disabled:opacity-40">{posting ? 'Sending…' : 'Send to batch'}</button>
          </form>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {posts.length === 0 && <p className="text-xs text-slate-400 text-center py-4">No announcements yet.</p>}
            {posts.map((p) => (
              <div key={p._id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <b className="text-slate-900">{p.title}</b>
                  <button onClick={() => removeAnnouncement(p)} className="text-slate-400 hover:text-rose-600 shrink-0" title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                {p.message && <p className="text-slate-600 mt-1 whitespace-pre-line">{p.message}</p>}
                <div className="text-[10px] text-slate-400 mt-1">{fmtDateTime(p.createdAt)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ---------------- Individual Student Attendance & Batch Progress ---------------- */}
      <div className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Individual Student Attendance &amp; Batch Progress</h3>
            <p className="text-[11px] text-slate-500">
              {batchDetail?.course || batch.course || 'Course'} · {batchDetail?.trainerName || 'Assigned Trainer'} · {batchDetail?.scheduledTime || batch.timing || 'Scheduled Time'} · {(batchDetail?.students || batch.students || []).length}/{batchDetail?.maxStudents || 15} students
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
            Per-student tracking enabled
          </span>
        </div>

        {(batchDetail?.students || batch.students || []).length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">No students assigned to this batch yet.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 uppercase text-[10px]">
                  <th className="py-2.5 px-3 font-bold">Student</th>
                  <th className="py-2.5 px-3 font-bold">Attendance</th>
                  <th className="py-2.5 px-3 font-bold">Ind. Progress</th>
                  <th className="py-2.5 px-3 font-bold">Current Module</th>
                  {modules.length > 0 && <th className="py-2.5 px-3 font-bold">Topics</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(batchDetail?.students || batch.students || []).map((st, idx) => {
                  const sid = st.studentId || st._id;
                  const modMap = new Map((st.moduleProgress || []).map((m) => [String(m.moduleName || '').toLowerCase(), Boolean(m.done)]));
                  const attPct = typeof st.attendancePct === 'number' ? st.attendancePct : null;
                  const progPct = typeof st.syllabusProgressPct === 'number' ? st.syllabusProgressPct : 0;
                  return (
                    <React.Fragment key={sid || idx}>
                    <tr className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{st.name}</div>
                        <div className="text-[10px] font-mono text-slate-400">{sid}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        {attPct !== null ? (
                          <div>
                            <span className={`font-bold ${attPct < 75 ? 'text-rose-600' : 'text-emerald-600'}`}>{attPct}%</span>
                            {typeof st.totalSessions === 'number' && st.totalSessions > 0 && (
                              <span className="text-[10px] text-slate-400 ml-1">({st.attendedSessions || 0}/{st.totalSessions})</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-indigo-600" style={{ width: `${Math.min(100, Math.max(0, progPct))}%` }} />
                          </div>
                          <span className="font-bold text-indigo-700">{progPct}%</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{st.syllabusModule || '—'}</td>
                      {modules.length > 0 && (
                        <td className="py-2.5 px-3">
                          <button type="button" aria-expanded={openStudent === sid} onClick={() => setOpenStudent(openStudent === sid ? '' : sid)}
                            className="px-3 py-1.5 rounded-lg border border-teal-300 bg-white hover:bg-teal-50 text-teal-800 text-xs font-bold cursor-pointer whitespace-nowrap">
                            {openStudent === sid ? 'Close' : 'Mark topics'}
                          </button>
                        </td>
                      )}
                    </tr>
                    {openStudent === sid && modules.length > 0 && (
                      <tr>
                        <td colSpan={5} className="p-3 sm:p-4 bg-slate-50">
                          <p className="text-xs text-slate-600 mb-2">Click a topic to mark it covered or not covered for <b>{st.name}</b> only.</p>
                          <SyllabusSections
                            groups={sections}
                            columns
                            isDone={(x) => Boolean(modMap.get(x.name.toLowerCase()))}
                            openFirst={sections.find((g) => g.items.some((x) => !modMap.get(x.name.toLowerCase())))?.section}
                            renderItem={(x) => {
                              const done = Boolean(modMap.get(x.name.toLowerCase()));
                              return (
                                <button type="button" aria-pressed={done} disabled={togglingCell === `${sid}:${x.name}`} onClick={() => handleToggleStudentModule(st, x.name, done)}
                                  className="w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left text-sm hover:bg-slate-50 cursor-pointer disabled:opacity-50">
                                  <span className={`w-5 h-5 rounded shrink-0 grid place-items-center text-[11px] font-black ${done ? 'bg-teal-600 text-white' : 'border-2 border-slate-300 bg-white text-transparent'}`}>✓</span>
                                  <span className="text-slate-800">{x.title}</span>
                                </button>
                              );
                            }}
                          />
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ---------------- Recordings ---------------- */}
      <div className={`${card} space-y-4`}>
        <div className="flex items-center gap-2">
          <Video className="w-4 h-4 text-[#00897b]" />
          <h3 className="text-sm font-bold text-slate-900">Past classes — recordings &amp; remarks</h3>
          <span className="text-[11px] text-slate-400">Add your remarks for each session and paste the Drive / video link — students can replay it from Classes.</span>
        </div>
        {sessions.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">No finished classes for this batch yet. Run one from the Class Session Room.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {sessions.map((s) => {
              const draft = recDrafts[s.sessionId] ?? s.recordingUrl ?? '';
              const changed = draft.trim() !== (s.recordingUrl || '');
              return (
                <div key={s.sessionId} className="py-3 text-xs space-y-2">
                <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <div className="md:w-64 min-w-0">
                    <div className="font-bold text-slate-900 truncate">{s.topic || 'Class'}</div>
                    <div className="text-[10px] text-slate-400">
                      {fmtDateTime(s.startedAt)} · {s.joins} joined
                      {s.studentFeedback?.count > 0 && <span className="text-amber-600 font-bold"> · ★ {s.studentFeedback.avg} ({s.studentFeedback.count} feedback)</span>}
                    </div>
                  </div>
                  <input value={draft} onChange={(e) => setRecDrafts((d) => ({ ...d, [s.sessionId]: e.target.value }))} placeholder="https://… recording link" className={inputCls} />
                  <div className="flex items-center gap-2 shrink-0">
                    {s.recordingUrl && <a href={s.recordingUrl} target="_blank" rel="noreferrer" className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50" title="Open"><ExternalLink className="w-3.5 h-3.5" /></a>}
                    <button onClick={() => saveRecording(s)} disabled={!changed} className="px-3 py-2 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white font-bold disabled:opacity-40">Save</button>
                    <button
                      onClick={() => setRemarkEdit(remarkEdit?.sessionId === s.sessionId ? null : { sessionId: s.sessionId, value: emptyRemarks(s.trainerRemarks) })}
                      className={`px-3 py-2 rounded-xl font-bold border whitespace-nowrap ${s.trainerRemarks ? 'bg-white text-teal-700 border-teal-300 hover:bg-teal-50' : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'}`}
                    >
                      {s.trainerRemarks ? '📝 Edit remarks' : '📝 Add remarks'}
                    </button>
                  </div>
                </div>
                <details className="rounded-xl border border-slate-200 px-3 py-2 text-xs" onToggle={(e) => { if (e.currentTarget.open) setReportFor((x) => ({ ...x, [s.sessionId]: true })); }}>
                  <summary className="cursor-pointer font-bold text-slate-700">Engagement</summary>
                  {reportFor[s.sessionId] && <EngagementReport sessionId={s.sessionId} />}
                </details>
                {s.trainerRemarks && remarkEdit?.sessionId !== s.sessionId && (
                  <div className="bg-teal-50/60 border border-teal-100 rounded-xl px-3 py-2 text-[11px] text-slate-700 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.trainerRemarks.coverage && <span className="font-bold text-teal-800">{REMARK_COVERAGE_LABEL[s.trainerRemarks.coverage]}</span>}
                      {(s.trainerRemarks.tags || []).map((t) => <span key={t} className="px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">{t}</span>)}
                      {s.trainerRemarks.shareWithStudents && <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold">Shared with batch</span>}
                    </div>
                    {s.trainerRemarks.remarks && <div>💬 {s.trainerRemarks.remarks}</div>}
                    {s.trainerRemarks.nextPlan && <div className="text-slate-500">➡ Next class: {s.trainerRemarks.nextPlan}</div>}
                    <div className="text-[10px] text-slate-400">{s.trainerRemarks.by ? `${s.trainerRemarks.by} · ` : ''}{fmtDateTime(s.trainerRemarks.updatedAt || s.trainerRemarks.addedAt)}</div>
                  </div>
                )}
                {remarkEdit?.sessionId === s.sessionId && (
                  <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/60">
                    <SessionRemarksForm compact value={remarkEdit.value} onChange={(value) => setRemarkEdit((r) => ({ ...r, value }))} />
                    <div className="flex justify-end gap-2 mt-3">
                      <button onClick={() => setRemarkEdit(null)} className="px-3 py-2 rounded-xl text-slate-600 font-semibold hover:bg-slate-100">Cancel</button>
                      <button onClick={saveRemarks} disabled={savingRemark || !hasRemarks(remarkEdit.value)} className="px-4 py-2 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white font-bold disabled:opacity-40">{savingRemark ? 'Saving…' : 'Save remarks'}</button>
                    </div>
                  </div>
                )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
