import { ALL_COURSES } from '../constants/courses';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  X,
  Users,
  Clock,
  BookOpen,
  UserCheck,
  CheckCircle2,
  Plus,
  Layers,
  Sparkles,
  Edit3,
  Trash2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  AlertTriangle
} from 'lucide-react';
import {
  createBatch,
  updateBatch,
  deleteBatch,
  getBatchDetail,
  getBatchCandidates,
  getBatches,
  assignStudentsToBatch,
  removeStudentFromBatch,
  autoGroupBatches,
  updateStudentBatchProgress,
  getCourseSyllabus
} from '../services/api';
import { BatchStagePanel, StagePlanEditor, newStagePlan } from './BatchStages';
import { hrTimingText, slotKey } from '../utils/hrBatchTiming';
import { useCourseDurations, courseDaysFrom, batchEndFor, fmtShortDate } from '../utils/courseDeadline';

const TIME_PRESETS = [
  '6:00 AM – 8:00 AM',
  '9:00 AM – 11:00 AM',
  '9:30 AM – 11:30 AM',
  '11:00 AM – 1:00 PM',
  '11:30 AM – 1:30 PM',
  '2:00 PM – 4:00 PM',
  '2:30 PM – 4:30 PM',
  '3:00 PM – 5:00 PM',
  '4:00 PM – 6:00 PM',
  '6:30 PM – 8:30 PM',
  '7:30 PM – 9:30 PM'
];

// Common picks first, then every course of the academy
const COURSE_PRESETS = [...new Set(['CPC', 'AMCT', 'AMCT Beginner (Online)', 'AMCT Intermediate (Online)', 'CIC', 'CCS', 'COC', 'CPMA', 'CRC', 'CIRCC', 'IP-DRG', 'Surgery', 'Anatomy Alone', ...ALL_COURSES.map((c) => c.code)])];

const capBadge = (count, min = 10, max = 15) => {
  if (count === 0) return { label: 'Empty (0)', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  if (count < min) return { label: `Forming (${count}/${max})`, cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  if (count <= max) return { label: `Optimal (${count}/${max})`, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  return { label: `Over Capacity (${count}/${max})`, cls: 'bg-rose-50 text-rose-800 border-rose-200' };
};

// Trainer picker grouped like the org: Trainers · Team Leads · Managers · Head of Trainer.
// Each entry may carry `group`; anything without one is a regular trainer.
const TRAINER_GROUP_ORDER = ['Trainers', 'Part Time Trainers', 'Team Leads', 'Managers', 'Head of Trainer'];
function TrainerOptions({ trainers = [], detail = 'full' }) {
  const groups = {};
  trainers.forEach((t) => { const g = t.group || (t.partTime ? 'Part Time Trainers' : 'Trainers'); (groups[g] ||= []).push(t); });
  const order = [...TRAINER_GROUP_ORDER, ...Object.keys(groups).filter((g) => !TRAINER_GROUP_ORDER.includes(g))];
  return order.filter((g) => groups[g]?.length).map((g) => (
    <optgroup key={g} label={`${g} (${groups[g].length})`}>
      {groups[g].map((tr) => (
        <option key={tr.trainerId || tr.id} value={tr.trainerId || tr.id}>
          {tr.trainerName || tr.name}
          {detail === 'full' ? ` (${tr.courseKey || tr.specialization || 'Faculty'} · ${tr.branchName || 'Online'})` : detail === 'course' ? ` (${tr.courseKey || tr.specialization || 'Faculty'})` : ''}
        </option>
      ))}
    </optgroup>
  ));
}

const ROWS = 50;
const byName = new Intl.Collator(undefined, { sensitivity: 'base' });

export function CreateBatchModal({
  isOpen,
  onClose,
  trainers = [],
  students = [],
  branches = [],
  onCreated,
  flashToast,
  // Trainer creating their own batch: trainer is fixed to themselves and the
  // student list is their own allocated students (not only unallocated ones)
  lockTrainer = false
}) {
  const [course, setCourse] = useState('');
  const [trainerId, setTrainerId] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [mode, setMode] = useState('Online');
  const [branch, setBranch] = useState('');
  const [days, setDays] = useState('Weekdays');
  const todayYmd = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(todayYmd);
  const [endDate, setEndDate] = useState('');
  const [endEdited, setEndEdited] = useState(false);
  const courseDurations = useCourseDurations();
  const courseDays = courseDaysFrom(courseDurations, course);
  // End date follows the course length (CPC 45 days, ED 20 days …) until it is typed by hand
  useEffect(() => {
    if (!endEdited) setEndDate(batchEndFor(startDate, courseDays));
  }, [startDate, courseDays, endEdited]);
  const [batchName, setBatchName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [minStudents, setMinStudents] = useState(10);
  const [maxStudents, setMaxStudents] = useState(15);
  const [selectedIds, setSelectedIds] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [onlyUnallocated, setOnlyUnallocated] = useState(!lockTrainer);
  const [allowOverflow, setAllowOverflow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Anatomy → CPT: another trainer continues this batch ([] = one trainer for all of it)
  const [stages, setStages] = useState([]);
  const [courseModules, setCourseModules] = useState([]);
  const staged = stages.length > 0;
  useEffect(() => {
    if (!isOpen || !staged || !course.trim()) return undefined;
    let alive = true;
    const t = setTimeout(() => {
      getCourseSyllabus(course.trim()).catch(() => null).then((doc) => {
        if (!alive) return;
        const names = (doc?.modules || []).map((m) => m.name);
        setCourseModules(names);
        // New course → new module list: suggest the anatomy modules again
        setStages((prev) => prev.map((s, i) => ({ ...s, modules: i === 0 && prev.length ? newStagePlan(names)[0].modules : [] })));
      });
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [isOpen, staged, course]);

  const selectedTrainer = useMemo(
    () => trainers.find((t) => (t.trainerId || t.id) === trainerId) || null,
    [trainers, trainerId]
  );

  useEffect(() => {
    if (!isOpen) return;
    // Every new batch starts empty: course, time and trainer are chosen, never taken over from a default
    setTrainerId(lockTrainer && trainers.length ? trainers[0].trainerId || trainers[0].id || '' : '');
    setCourse('');
    setScheduledTime('');
    setBatchName('');
    setError('');
    setSelectedIds([]);
    setNameEdited(false);
    setAllowOverflow(false);
    setStages([]);
  }, [isOpen]);

  useEffect(() => {
    if (nameEdited) return;
    const tName = selectedTrainer?.trainerName || selectedTrainer?.name || '';
    if (course && scheduledTime && tName) {
      setBatchName(`${course} · ${scheduledTime} · ${tName}`);
    } else setBatchName('');
  }, [course, scheduledTime, selectedTrainer, nameEdited]);

  // Only the first rows are drawn: thousands of students made every key press slow
  const [shown, setShown] = useState(ROWS);
  const typed = useDeferredValue(studentSearch);
  const typedCourse = useDeferredValue(course);
  useEffect(() => { setShown(ROWS); }, [typed, typedCourse, onlyUnallocated, isOpen]);
  const candidateStudents = useMemo(() => {
    if (!isOpen) return [];
    const q = typed.trim().toLowerCase();
    const courseLower = typedCourse.trim().toLowerCase();
    return students
      .filter((s) => {
        if (onlyUnallocated && s.trainerId && s.batchName) return false;
        if (q) {
          const hit = [s.name, s.studentId, s.phone, s.course, s.branch]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aMatch = String(a.course || '').toLowerCase().includes(courseLower) ? 0 : 1;
        const bMatch = String(b.course || '').toLowerCase().includes(courseLower) ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return byName.compare(String(a.name || ''), String(b.name || ''));
      });
  }, [isOpen, students, onlyUnallocated, typed, typedCourse]);

  if (!isOpen) return null;

  const toggleId = (sid) => {
    setSelectedIds((prev) => (prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]));
  };

  const selectRecommended12 = () => {
    const courseLower = course.trim().toLowerCase();
    const matching = candidateStudents.filter((s) => String(s.course || '').toLowerCase().includes(courseLower));
    const pool = matching.length ? matching : candidateStudents;
    const cap = Math.min(15, Math.max(10, Number(maxStudents) || 15));
    const pickCount = Math.min(pool.length, Math.min(12, cap));
    setSelectedIds(pool.slice(0, pickCount).map((s) => s.studentId || s._id));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!course.trim() || !trainerId || !scheduledTime.trim()) {
      setError('Course, assigned trainer, and scheduled time are required.');
      return;
    }
    if (endDate && startDate && endDate < startDate) {
      setError('End date cannot be before the start date.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await createBatch({
        batchName: batchName.trim(),
        course: course.trim(),
        trainerId,
        scheduledTime: scheduledTime.trim(),
        mode,
        branch,
        days,
        startDate,
        endDate,
        minStudents: Number(minStudents) || 10,
        maxStudents: Number(maxStudents) || 15,
        studentIds: selectedIds,
        stages,
        allowOverflow
      });
      flashToast?.(`✓ Created batch "${res?.batch?.batchName || batchName}" with ${res?.assignedCount || 0} student(s)`);
      onCreated?.(res);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Could not create batch');
    } finally {
      setSaving(false);
    }
  };

  const badge = capBadge(selectedIds.length, Number(minStudents) || 10, Number(maxStudents) || 15);

  return (
    <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden text-slate-800">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Create Trainer Batch &amp; Group Students</h3>
              <p className="text-[11px] text-slate-500">Link 10–15 students under one trainer, course, and scheduled time slot.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Course *</label>
              <input
                list="batch-course-presets"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="e.g. CPC"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold outline-none focus:border-teal-600"
              />
              <datalist id="batch-course-presets">
                {COURSE_PRESETS.map((c) => <option key={c} value={c} />)}
              </datalist>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Assigned Trainer *</label>
              {lockTrainer ? (
                <div className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-700">
                  {selectedTrainer?.trainerName || selectedTrainer?.name || 'You'} <span className="text-[10px] text-slate-400 font-medium">(your own batch)</span>
                </div>
              ) : (
                <select
                  value={trainerId}
                  onChange={(e) => setTrainerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold outline-none focus:border-teal-600"
                >
                  <option value="">Select trainer…</option>
                  <TrainerOptions trainers={trainers} detail="full" />
                </select>
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Scheduled Time *</label>
              <input
                list="batch-time-presets"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                placeholder="e.g. 11:00 AM – 1:00 PM"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold outline-none focus:border-teal-600"
              />
              <datalist id="batch-time-presets">
                {TIME_PRESETS.map((t) => <option key={t} value={t} />)}
              </datalist>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Batch Name *</label>
              <input
                value={batchName}
                onChange={(e) => { setBatchName(e.target.value); setNameEdited(true); }}
                placeholder="Type a name, or leave it to be filled"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold outline-none focus:border-teal-600"
              />
              <p className="text-[11px] text-slate-500 mt-1">{nameEdited ? <>Your own name is kept. <button type="button" onClick={() => setNameEdited(false)} className="font-bold text-teal-700 underline cursor-pointer">Use the suggested name</button></> : 'Suggested from the course, time and trainer. Type here to use your own name.'}</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mode</label>
                <select value={mode} onChange={(e) => setMode(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold">
                  <option value="Online">Online</option>
                  <option value="Classroom">Classroom</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Days</label>
                <select value={days} onChange={(e) => setDays(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold">
                  <option value="Weekdays">Weekdays (Mon–Fri)</option>
                  <option value="Weekends">Weekends (Sat–Sun)</option>
                  <option value="Mon-Sat">Mon–Sat</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Start Date</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">End Date</label>
                <input type="date" value={endDate} min={startDate || undefined} onChange={(e) => { setEndEdited(true); setEndDate(e.target.value); }} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
              </div>
              <p className="col-span-2 text-[11px] text-slate-500 -mt-1">
                {courseDays > 0
                  ? <>Course length <b className="text-slate-800">{courseDays} days</b> → ends <b className="text-slate-800">{fmtShortDate(batchEndFor(startDate, courseDays))}</b>{endEdited && endDate !== batchEndFor(startDate, courseDays) && <> · <button type="button" onClick={() => setEndEdited(false)} className="font-bold text-teal-700 underline cursor-pointer">use course length</button></>}. </>
                  : 'Pick a course to fill the end date from its length. '}
                Classes show on the calendar only between these dates.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Branch</label>
                <input
                  list="batch-branch-list"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                />
                <datalist id="batch-branch-list">
                  {branches.map((b, i) => <option key={i} value={b.name || b.branchName || b} />)}
                </datalist>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Min Size</label>
                <input type="number" min={1} max={30} value={minStudents} onChange={(e) => setMinStudents(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Max Size</label>
                <input type="number" min={1} max={500} value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
              </div>
            </div>
          </div>

          {!lockTrainer && (
            <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 space-y-3">
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={staged} onChange={(e) => setStages(e.target.checked ? newStagePlan(courseModules) : [])} className="mt-0.5 accent-teal-600" />
                <span>
                  <span className="block font-extrabold text-slate-900">Another trainer continues this batch</span>
                  <span className="block text-[11px] text-slate-500">For example, Anatomy first, then a different trainer for CPT. The first trainer hands the batch over when their part is completed.</span>
                </span>
              </label>
              {staged && <StagePlanEditor stages={stages} onChange={setStages} trainers={trainers} moduleNames={courseModules} currentTrainerName={selectedTrainer?.trainerName || selectedTrainer?.name || ''} />}
            </div>
          )}

          {/* Group Students Picker */}
          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-700" />
                <span className="font-extrabold text-slate-900">Group Students into this Batch</span>
                <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${badge.cls}`}>{badge.label}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectRecommended12}
                  className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-bold text-[11px] hover:bg-teal-100 cursor-pointer"
                >
                  ⚡ Select Optimal (10–15)
                </button>
                {selectedIds.length > 0 && (
                  <button type="button" onClick={() => setSelectedIds([])} className="text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer">
                    Clear ({selectedIds.length})
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search students by name, ID, course, branch…"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
              />
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                <input type="checkbox" checked={onlyUnallocated} onChange={(e) => setOnlyUnallocated(e.target.checked)} className="accent-teal-600" />
                Unallocated only
              </label>
            </div>

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 bg-white rounded-xl border border-slate-200">
              {candidateStudents.length === 0 ? (
                <div className="p-4 text-center text-slate-400">No matching students found.</div>
              ) : (
                candidateStudents.slice(0, shown).map((st) => {
                  const sid = st.studentId || st._id;
                  const checked = selectedIds.includes(sid);
                  return (
                    <label key={sid} className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50 ${checked ? 'bg-teal-50/50' : ''}`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input type="checkbox" checked={checked} onChange={() => toggleId(sid)} className="accent-teal-600 w-3.5 h-3.5" />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{st.name} <span className="font-mono text-[10px] text-teal-700">({st.studentId})</span></div>
                          <div className="text-[10.5px] text-slate-500 truncate">
                            {[st.course, st.branch || st.location, st.batchTiming || st.mode].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      </div>
                      {st.batchName ? (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold shrink-0">{st.batchName}</span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold shrink-0">Pending</span>
                      )}
                    </label>
                  );
                })
              )}
              {candidateStudents.length > shown && (
                <button type="button" onClick={() => setShown((n) => n + ROWS)} className="w-full py-2 text-[11px] font-bold text-teal-700 hover:bg-teal-50 cursor-pointer">
                  Showing {shown} of {candidateStudents.length} students. Show more, or type a name above
                </button>
              )}
            </div>

            {selectedIds.length > (Number(maxStudents) || 15) && (
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold cursor-pointer">
                <input type="checkbox" checked={allowOverflow} onChange={(e) => setAllowOverflow(e.target.checked)} className="accent-amber-600" />
                <span>Selected {selectedIds.length} students (above recommended max {maxStudents}). Confirm overflow into single batch.</span>
              </label>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold hover:bg-slate-200 cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#00897b] hover:bg-[#00796b] text-white font-bold shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Creating Batch…' : `Create Batch${selectedIds.length ? ` (${selectedIds.length} Students)` : ''}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AutoGroupBatchModal({
  isOpen,
  onClose,
  trainers = [],
  students = [],
  onCreated,
  flashToast
}) {
  const [course, setCourse] = useState('');
  const [trainerId, setTrainerId] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [mode, setMode] = useState('Online');
  const [targetBatchSize, setTargetBatchSize] = useState(12);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) { setCourse(''); setScheduledTime(''); setTrainerId(''); }
    setError('');
  }, [isOpen]);

  const matchingPending = useMemo(() => {
    const c = course.trim().toLowerCase();
    return students.filter((s) => !s.trainerId && c && String(s.course || '').toLowerCase().includes(c));
  }, [students, course]);

  if (!isOpen) return null;

  const handleGroup = async (e) => {
    e.preventDefault();
    if (!course.trim() || !trainerId || !scheduledTime.trim()) {
      setError('Course, trainer, and scheduled time are required.');
      return;
    }
    if (!matchingPending.length) { setError('No pending students of this course.'); return; }
    const count = matchingPending.length <= 15 ? 1 : Math.ceil(matchingPending.length / (Number(targetBatchSize) || 12));
    if (count > 1 && !window.confirm(`This makes ${count} batches for the same trainer at the same time (${matchingPending.length} students). Continue?`)) return;
    setSaving(true);
    setError('');
    try {
      const res = await autoGroupBatches({
        course: course.trim(),
        trainerId,
        scheduledTime: scheduledTime.trim(),
        mode,
        targetBatchSize: Number(targetBatchSize) || 12,
        studentIds: matchingPending.map((s) => s.studentId || s._id)
      });
      flashToast?.(`✓ Grouped ${res.totalStudentsGrouped} students into ${res.batchesCreated} batch(es)`);
      onCreated?.(res);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Auto-grouping failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 text-xs text-slate-800">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-extrabold text-slate-900">Auto-Group Pending Students (10–15 / Batch)</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}

        <form onSubmit={handleGroup} className="space-y-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Course *</label>
            <input list="auto-course-presets" value={course} onChange={(e) => setCourse(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" />
            <datalist id="auto-course-presets">
              {COURSE_PRESETS.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Assigned Trainer *</label>
            <select value={trainerId} onChange={(e) => setTrainerId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold">
              <option value="">Select trainer…</option>
              <TrainerOptions trainers={trainers} detail="course" />
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Scheduled Time *</label>
              <input list="auto-time-presets" value={scheduledTime} onChange={(e) => setScheduledTime(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" />
              <datalist id="auto-time-presets">
                {TIME_PRESETS.map((t) => <option key={t} value={t} />)}
              </datalist>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Target Batch Size (10–15)</label>
              <input type="number" min={10} max={15} value={targetBatchSize} onChange={(e) => setTargetBatchSize(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900">
            <strong>{matchingPending.length}</strong> unallocated student{matchingPending.length === 1 ? '' : 's'} matching <strong>{course || 'All'}</strong> will be grouped into{' '}
            <strong>{matchingPending.length ? Math.ceil(matchingPending.length / Math.min(15, Math.max(10, Number(targetBatchSize) || 12))) : 0}</strong> batch(es) under this trainer &amp; schedule.
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving || !matchingPending.length} className="px-4 py-2 rounded-xl bg-[#00897b] text-white font-bold disabled:opacity-50 cursor-pointer">
              {saving ? 'Grouping…' : 'Create & Group Batches'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// How many students a batch may have: shown and changed in Roster & Progress
function BatchLimit({ batch, canEdit, onSaved, flashToast }) {
  const count = batch.enrolledCount || 0;
  const [form, setForm] = useState(null); // { min, max } while editing
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    const min = Number(form.min);
    const max = Number(form.max);
    if (![min, max].every((n) => Number.isInteger(n) && n >= 1 && n <= 500)) return setError('Type whole numbers from 1 to 500.');
    if (min > max) return setError('The minimum cannot be more than the maximum.');
    setSaving(true);
    setError('');
    try {
      await updateBatch(batch._id || batch.id, { minStudents: min, maxStudents: max });
      flashToast?.(`✓ ${batch.batchName}: limit set to ${max} students`);
      setForm(null);
      await onSaved?.();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Could not save the limit');
    }
    setSaving(false);
    return undefined;
  };
  const over = count > batch.maxStudents;
  const left = batch.maxStudents - count;
  const input = 'mt-1 w-24 px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold block';
  return (
    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[10px] font-bold text-slate-500 uppercase">Student limit</span>
        <b className={`text-sm ${over ? 'text-rose-700' : 'text-slate-900'}`}>{count} of {batch.maxStudents}</b>
        <span className="text-slate-600">{over ? `${-left} over the limit` : left ? `${left} place${left === 1 ? '' : 's'} left` : 'Batch is full'} · minimum {batch.minStudents}</span>
        {canEdit && !form && (
          <button type="button" onClick={() => { setError(''); setForm({ min: String(batch.minStudents), max: String(batch.maxStudents) }); }}
            className="ml-auto px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"><Edit3 className="w-3.5 h-3.5" /> Edit limit</button>
        )}
      </div>
      {form && (
        <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-2.5">
          <label className="text-[11px] font-bold text-slate-600">Minimum
            <input type="number" min={1} max={500} value={form.min} onChange={(e) => setForm((p) => ({ ...p, min: e.target.value }))} className={input} />
          </label>
          <label className="text-[11px] font-bold text-slate-600">Maximum
            <input type="number" min={1} max={500} value={form.max} onChange={(e) => setForm((p) => ({ ...p, max: e.target.value }))} className={input} />
          </label>
          {count > 0 && String(count) !== form.max && (
            <button type="button" onClick={() => setForm((p) => ({ max: String(count), min: String(Math.min(Number(p.min) || 1, count)) }))}
              className="px-3 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold cursor-pointer">Use current students ({count})</button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => setForm(null)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-700 text-white font-bold cursor-pointer disabled:opacity-50">{saving ? 'Saving…' : 'Save limit'}</button>
          </div>
          {Number(form.max) > 0 && Number(form.max) < count && <p className="w-full text-[11px] font-semibold text-amber-800">This batch already has {count} students. They stay in the batch, and it will show as over the limit.</p>}
          {error && <p role="alert" className="w-full text-[11px] font-semibold text-rose-700">{error}</p>}
        </form>
      )}
    </div>
  );
}

export function BatchDetailModal({
  batchIdOrName,
  isOpen,
  onClose,
  canManage = false,
  trainers = [],
  onUpdated,
  flashToast
}) {
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const editDurations = useCourseDurations();
  // Changing course or start date moves the end date to start + course length
  const setEditAndEnd = (patch) => setEditForm((p) => {
    const next = { ...p, ...patch };
    const days = courseDaysFrom(editDurations, next.course);
    return days > 0 && next.startDate ? { ...next, endDate: batchEndFor(next.startDate, days) } : next;
  });
  const editCourseDays = courseDaysFrom(editDurations, editForm.course);
  const [savingEdit, setSavingEdit] = useState(false);
  const [expandedStudentId, setExpandedStudentId] = useState(null);
  const [addingStudents, setAddingStudents] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!batchIdOrName || !isOpen) return;
    setLoading(true);
    setError('');
    try {
      const data = await getBatchDetail(batchIdOrName);
      setDetail(data);
      if (data?.batch) {
        setEditForm({
          batchName: data.batch.batchName || '',
          course: data.batch.course || '',
          trainerId: data.batch.trainerId || '',
          scheduledTime: data.batch.scheduledTime || '',
          mode: data.batch.mode || 'Online',
          branch: data.batch.branch || '',
          status: data.batch.status || 'Active',
          startDate: data.batch.startDate || (data.batch.createdAt ? String(data.batch.createdAt).slice(0, 10) : ''),
          endDate: data.batch.endDate || ''
        });
      }
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Could not load batch details');
    } finally {
      setLoading(false);
    }
  }, [batchIdOrName, isOpen]);

  useEffect(() => {
    load();
    setExpandedStudentId(null);
    setEditing(false);
    setAddingStudents(false);
    setDeleting(false);
  }, [load]);

  if (!isOpen) return null;

  const b = detail?.batch;
  const studentsList = detail?.students || [];
  const badge = b ? capBadge(b.enrolledCount, b.minStudents, b.maxStudents) : null;

  const saveBatchEdit = async () => {
    if (!b) return;
    setSavingEdit(true);
    try {
      await updateBatch(b._id || b.id || b.batchName, editForm);
      flashToast?.('✓ Batch updated — all enrolled students synced to course, trainer & schedule');
      setEditing(false);
      await load();
      onUpdated?.();
    } catch (err) {
      flashToast?.(`⚠ ${err?.response?.data?.error || err.message}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleStudentModule = async (st, moduleName, currentDone) => {
    try {
      await updateStudentBatchProgress(st.studentId || st._id, {
        moduleName,
        done: !currentDone
      });
      await load();
      onUpdated?.();
    } catch (err) {
      flashToast?.(`⚠ ${err?.response?.data?.error || err.message}`);
    }
  };

  const handleAdded = async (count) => {
    flashToast?.(`✓ ${count} student${count === 1 ? '' : 's'} added to ${b.batchName}`);
    setAddingStudents(false);
    await load();
    onUpdated?.();
  };

  const handleRemoveStudent = async (st) => {
    if (!b) return;
    if (!window.confirm(`Remove ${st.name} from "${b.batchName}"?`)) return;
    try {
      await removeStudentFromBatch(b._id || b.id || b.batchName, st.studentId || st._id);
      flashToast?.(`Removed ${st.name} from batch`);
      await load();
      onUpdated?.();
    } catch (err) {
      flashToast?.(`⚠ ${err?.response?.data?.error || err.message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden text-slate-800">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-extrabold text-slate-900 truncate">{b?.batchName || batchIdOrName}</h3>
              {b?.batchCode && <span className="px-2 py-0.5 rounded bg-slate-200/70 text-slate-700 font-mono text-[10px] font-bold">{b.batchCode}</span>}
              {badge && <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${badge.cls}`}>{badge.label}</span>}
            </div>
            {b && (
              <p className="text-xs text-slate-500 mt-0.5">
                {[b.course, `Trainer: ${b.trainerName || 'Unassigned'}`, b.scheduledTime, b.mode, b.branch].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={load} className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 cursor-pointer" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {loading ? (
            <div className="py-12 text-center text-slate-500">Loading batch roster &amp; individual progress…</div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>
          ) : (
            <>
              {/* Batch Summary Strip & Actions */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Course</div>
                  <div className="font-extrabold text-slate-900 mt-0.5">{b.course || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Assigned Trainer</div>
                  <div className="font-extrabold text-teal-700 mt-0.5">{b.trainerName || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Scheduled Time</div>
                  <div className="font-extrabold text-slate-900 mt-0.5">{b.scheduledTime || '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Attendance</div>
                  <div className="font-extrabold text-emerald-700 mt-0.5">{b.avgAttendance != null ? `${b.avgAttendance}%` : 'No classes'}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Batch Progress</div>
                  <div className="font-extrabold text-indigo-700 mt-0.5">{b.avgProgress ?? 0}%</div>
                </div>
              </div>

              <BatchLimit key={b._id || b.batchName} batch={b} canEdit={canManage && Boolean(b.batchCode)} flashToast={flashToast} onSaved={async () => { await load(); onUpdated?.(); }} />

              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> {editing ? 'Close Edit' : 'Edit Course / Trainer / Time'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingStudents((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Students to Batch
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(true)}
                    className="ml-auto px-3 py-1.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 font-bold text-rose-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Batch
                  </button>
                </div>
              )}

              <BatchStagePanel batch={b._id || b.id || b.batchName} trainers={trainers} onChanged={(r) => { flashToast?.(r?.handedOverTo ? `✓ Batch handed over to ${r.handedOverTo}` : '✓ Batch trainers updated'); onUpdated?.(); if (canManage) load(); else onClose?.(); }} />

              {editing && canManage && (
                <div className="p-4 rounded-2xl border border-teal-200 bg-teal-50/40 space-y-3">
                  <div className="font-bold text-teal-900">Update Batch Configuration (propagates to all {studentsList.length} students)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input value={editForm.batchName} onChange={(e) => setEditForm((p) => ({ ...p, batchName: e.target.value }))} placeholder="Batch Name" className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
                    <input value={editForm.course} onChange={(e) => setEditAndEnd({ course: e.target.value })} placeholder="Course" className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
                    <input value={editForm.scheduledTime} onChange={(e) => setEditForm((p) => ({ ...p, scheduledTime: e.target.value }))} placeholder="Scheduled Time" className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
                    <select value={editForm.trainerId} onChange={(e) => setEditForm((p) => ({ ...p, trainerId: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold">
                      <option value="">Select Trainer…</option>
                      <TrainerOptions trainers={trainers} detail="name" />
                    </select>
                    <select value={editForm.mode} onChange={(e) => setEditForm((p) => ({ ...p, mode: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold">
                      <option value="Online">Online</option>
                      <option value="Classroom">Classroom</option>
                    </select>
                    <select value={editForm.status} onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold">
                      <option value="Forming">Forming</option>
                      <option value="Active">Active</option>
                      <option value="Completed">Completed</option>
                      <option value="Archived">Archived</option>
                    </select>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-slate-600">Start Date</span>
                      <input type="date" value={editForm.startDate || ''} onChange={(e) => setEditAndEnd({ startDate: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-slate-600">End Date{editCourseDays > 0 ? ` · course ${editCourseDays} days` : ' (blank = until Completed)'}</span>
                      <input type="date" value={editForm.endDate || ''} min={editForm.startDate || undefined} onChange={(e) => setEditForm((p) => ({ ...p, endDate: e.target.value }))} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold" />
                    </label>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">Cancel</button>
                    <button type="button" disabled={savingEdit} onClick={saveBatchEdit} className="px-4 py-1.5 rounded-xl bg-teal-700 text-white font-bold cursor-pointer">
                      {savingEdit ? 'Saving…' : 'Save & Sync All Students'}
                    </button>
                  </div>
                </div>
              )}

              {addingStudents && canManage && <AddStudentsPanel batch={b} onCancel={() => setAddingStudents(false)} onAdded={handleAdded} />}

              {/* Individual Student Attendance & Batch Progress Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-extrabold text-slate-900">Individual Student Attendance &amp; Batch Progress ({studentsList.length})</span>
                  <span className="text-[11px] text-slate-500">Click any student row to view/toggle individual syllabus module progress</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/70 text-slate-500 font-bold border-b border-slate-200 uppercase text-[10px]">
                      <tr>
                        <th className="py-2.5 px-3">Student</th>
                        <th className="py-2.5 px-3">Linked Course · Time</th>
                        <th className="py-2.5 px-3">Attendance</th>
                        <th className="py-2.5 px-3">Individual Progress</th>
                        <th className="py-2.5 px-3">Current Module</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {studentsList.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-400">No students enrolled in this batch yet.</td>
                        </tr>
                      ) : studentsList.map((st) => {
                        const sid = st.studentId || st._id;
                        const isExpanded = expandedStudentId === sid;
                        return (
                          <React.Fragment key={sid}>
                            <tr className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3">
                                <div className="font-extrabold text-slate-900">{st.name}</div>
                                <div className="font-mono text-[10px] text-teal-700">{st.studentId}</div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-800">{st.course}</div>
                                <div className="text-[10.5px] text-slate-500">{st.trainerName} · {st.batchTiming || b?.scheduledTime || '—'}</div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className={`font-black ${st.attendancePct == null ? 'text-slate-400' : st.attendancePct < 75 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                  {st.attendancePct != null ? `${st.attendancePct}%` : 'No classes'}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  P:{st.presentCount} · L:{st.lateCount} · A:{st.absentCount}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 min-w-[160px]">
                                <div className="flex items-center gap-2">
                                  <div className="flex-1 bg-slate-200 rounded-full h-2 overflow-hidden">
                                    <div className="bg-indigo-600 h-2 rounded-full transition-all" style={{ width: `${st.individualProgressPct}%` }} />
                                  </div>
                                  <span className="font-bold text-slate-800">{st.individualProgressPct}%</span>
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {st.doneModulesCount}/{st.totalModulesCount} modules
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-700">
                                {st.syllabusModule || 'Module 1'}
                              </td>
                              <td className="py-2.5 px-3 text-right space-x-1">
                                <button
                                  type="button"
                                  onClick={() => setExpandedStudentId(isExpanded ? null : sid)}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold hover:bg-indigo-100 cursor-pointer inline-flex items-center gap-1"
                                >
                                  Modules {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveStudent(st)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Remove from batch"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-indigo-50/30">
                                <td colSpan={6} className="px-4 py-3">
                                  <div className="text-[11px] font-bold text-slate-700 mb-2">
                                    Individual Module Progress for {st.name} (click to toggle catch-up / completion):
                                  </div>
                                  {(st.moduleStates || []).length === 0 ? (
                                    <div className="text-[11px] text-slate-500">No course syllabus modules configured yet for {b?.course}.</div>
                                  ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                      {st.moduleStates.map((m, idx) => (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() => handleToggleStudentModule(st, m.name, m.done)}
                                          className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                            m.done
                                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                              : m.batchCovered
                                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                                              : 'bg-white border-slate-200 text-slate-600'
                                          }`}
                                        >
                                          <CheckCircle2 className={`w-4 h-4 shrink-0 ${m.done ? 'text-emerald-600' : 'text-slate-300'}`} />
                                          <div className="min-w-0 flex-1">
                                            <div className="font-semibold truncate">{m.name}</div>
                                            <div className="text-[10px] opacity-75">
                                              {m.done ? `Completed${m.source ? ` (${m.source})` : ''}` : m.batchCovered ? 'Taught in batch · Student missed' : 'Upcoming'}
                                            </div>
                                          </div>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      {deleting && b && (
        <DeleteBatchDialog
          batch={b}
          count={studentsList.length}
          onClose={() => setDeleting(false)}
          onDeleted={(r) => {
            setDeleting(false);
            flashToast?.(`✓ Batch "${r.deleted}" deleted${r.students ? `. ${r.students} student${r.students === 1 ? '' : 's'} ${r.movedTo ? `moved to ${r.movedTo}` : 'back in pending allocation'}` : ''}`);
            onUpdated?.();
            onClose?.();
          }}
        />
      )}
    </div>
  );
}

const batchKeyOf = (b) => b._id || b.id || b.batchName;
const errText = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const SHOWN = 100;

// Add handed-over students of any branch: those without a batch, or moved over from another batch
function AddStudentsPanel({ batch, onCancel, onAdded }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('none'); // none = no batch yet | other = in another batch
  const [branch, setBranch] = useState('');
  const [course, setCourse] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getBatchCandidates(batchKeyOf(batch)).then((d) => alive && setList(d.students || [])).catch((e) => alive && setError(errText(e)));
    return () => { alive = false; };
  }, [batch._id, batch.id, batch.batchName]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = list || [];
  const branches = useMemo(() => [...new Set(all.map((s) => s.branch).filter(Boolean))].sort(), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const courses = useMemo(() => [...new Set(all.map((s) => s.course).filter(Boolean))].sort(), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  const same = (v) => String(v || '').trim().toLowerCase() === String(batch.course || '').trim().toLowerCase();
  const needle = q.trim().toLowerCase();
  const matching = all.filter((s) => (!branch || s.branch === branch) && (!course || s.course === course)
    && (!needle || [s.name, s.studentId, s.phone, s.batchName, s.trainerName].some((v) => String(v || '').toLowerCase().includes(needle))));
  const inView = (v) => matching.filter((s) => (v === 'other') === Boolean(s.batchName));
  // Students whose HR-selected timing is this batch's time come first, then the same course
  const batchSlot = slotKey(batch.scheduledTime);
  const sameTime = (s) => Boolean(batchSlot) && slotKey(hrTimingText(s)) === batchSlot;
  const fit = (s) => (sameTime(s) ? 2 : 0) + (same(s.course) ? 1 : 0);
  const rows = inView(view).sort((x, y) => fit(y) - fit(x));
  const chosen = all.filter((s) => picked.includes(s.studentId));

  const add = async () => {
    const moving = chosen.filter((s) => s.batchName);
    const changing = chosen.filter((s) => !same(s.course));
    const total = (batch.enrolledCount || 0) + chosen.length;
    const max = batch.maxStudents || 15;
    const notes = [
      moving.length && `${moving.length} will leave their current batch.`,
      changing.length && `${changing.length} ${changing.length === 1 ? 'is' : 'are'} in a different course, which will change to ${batch.course}: ${changing.slice(0, 5).map((s) => `${s.name} (${s.course || 'no course'})`).join(', ')}${changing.length > 5 ? ' …' : ''}.`,
      total > max && `The batch will have ${total} students (recommended maximum ${max}).`
    ].filter(Boolean);
    if (notes.length && !window.confirm(`Add ${chosen.length} student(s) to "${batch.batchName}"?\n\n${notes.join('\n')}`)) return;
    setBusy(true); setError('');
    try {
      const r = await assignStudentsToBatch(batchKeyOf(batch), { studentIds: picked, allowOverflow: true });
      onAdded(r.assignedCount ?? picked.length);
    } catch (e) { setError(errText(e)); setBusy(false); }
  };

  const field = 'px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700';
  return (
    <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Students to show" className="inline-flex p-1 rounded-xl bg-slate-200/60">
          {[['none', 'No batch yet'], ['other', 'In another batch']].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${view === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>{label}{list ? ` (${inView(k).length})` : ''}</button>
          ))}
        </div>
        <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} className={field}><option value="">All branches</option>{branches.map((x) => <option key={x}>{x}</option>)}</select>
        <select aria-label="Course" value={course} onChange={(e) => setCourse(e.target.value)} className={`${field} max-w-[200px]`}><option value="">All courses</option>{courses.map((x) => <option key={x}>{x}</option>)}</select>
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" placeholder="Search name, ID, mobile or batch" className={`${field} flex-1 min-w-[180px] font-normal`} />
      </div>
      <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 bg-white rounded-xl border border-slate-200">
        {!list && !error && <div className="p-4 text-center text-slate-500">Loading students…</div>}
        {list && !rows.length && <div className="p-4 text-center text-slate-500">{needle || branch || course ? 'No handed-over students match.' : view === 'none' ? 'No handed-over students are waiting for a batch.' : 'No handed-over students are in another batch.'}</div>}
        {rows.slice(0, SHOWN).map((s) => (
          <label key={s.studentId} className="flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50">
            <span className="flex items-center gap-2 min-w-0">
              <input type="checkbox" checked={picked.includes(s.studentId)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.studentId] : p.filter((x) => x !== s.studentId)))} className="accent-teal-600" />
              <span className="min-w-0"><span className="font-bold">{s.name}</span> <span className="font-mono text-[10px] text-teal-700">{s.studentId}</span>
                {!s.batchName && hrTimingText(s) && <span className={`block text-[11px] ${sameTime(s) ? 'font-bold text-emerald-700' : 'text-slate-600'}`}>HR selected {hrTimingText(s)}{sameTime(s) ? ' · same time as this batch' : ''}</span>}
                {s.batchName && <span className="block text-[11px] text-slate-600">Now in {s.batchName}{s.trainerName && !s.batchName.includes(s.trainerName) ? ` · ${s.trainerName}` : ''}</span>}</span>
            </span>
            <span className="text-[11px] text-slate-600 text-right">{s.course}<span className="block">{s.branch}</span></span>
          </label>
        ))}
        {rows.length > SHOWN && <div className="p-3 text-center text-slate-500">Showing the first {SHOWN} of {rows.length}. Search or filter to find others.</div>}
      </div>
      {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">{error}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-slate-600">Only students HR has handed over to training. They keep their own branch and progress.</span>
        <button type="button" onClick={onCancel} className="ml-auto px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">Cancel</button>
        <button type="button" disabled={!chosen.length || busy} onClick={add} className="px-4 py-1.5 rounded-xl bg-teal-600 text-white font-bold disabled:opacity-50 cursor-pointer">{busy ? 'Adding…' : `Add ${chosen.length} to Batch`}</button>
      </div>
    </div>
  );
}

// Delete a batch; if it has students, first choose where they go
function DeleteBatchDialog({ batch, count, onClose, onDeleted }) {
  const [where, setWhere] = useState('batch'); // batch | pending
  const [target, setTarget] = useState('');
  const [batches, setBatches] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!count) return undefined;
    let alive = true;
    getBatches().then((rows) => alive && setBatches((rows || []).filter((x) => x.batchCode && x.batchId !== String(batch._id) && ['Forming', 'Active'].includes(x.status)))).catch((e) => alive && setError(errText(e)));
    return () => { alive = false; };
  }, [batch._id, count]);

  const sameCourse = (batches || []).filter((x) => x.course === batch.course);
  const others = (batches || []).filter((x) => x.course !== batch.course);
  const opt = (x) => <option key={x.batchId} value={x.batchId}>{x.batchName} ({x.students} student{x.students === 1 ? '' : 's'})</option>;
  const chosen = (batches || []).find((x) => x.batchId === target);
  const ready = !count || where === 'pending' || target;
  const run = async () => {
    setBusy(true); setError('');
    try { onDeleted(await deleteBatch(batchKeyOf(batch), count ? (where === 'pending' ? 'pending' : target) : '')); } catch (e) { setError(errText(e)); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/50 flex items-center justify-center p-4">
      <div role="alertdialog" aria-modal="true" aria-label="Delete batch" className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-5 space-y-4 text-sm text-slate-800">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">Delete this batch?</h3>
          <p className="mt-1 text-slate-600">{batch.batchName}{batch.batchCode ? ` (${batch.batchCode})` : ''}. This cannot be undone.</p>
        </div>
        {count > 0 ? (
          <fieldset className="space-y-2">
            <legend className="font-bold mb-2">Where should its {count} student{count === 1 ? '' : 's'} go?</legend>
            <label className="flex items-center gap-2 cursor-pointer"><input type="radio" name="where" checked={where === 'batch'} onChange={() => setWhere('batch')} />Move to another batch</label>
            {where === 'batch' && (
              <div className="pl-6">
                <select aria-label="Batch to move to" value={target} onChange={(e) => setTarget(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">
                  <option value="">{batches ? 'Select batch…' : 'Loading batches…'}</option>
                  {sameCourse.length > 0 && <optgroup label={`Same course (${batch.course})`}>{sameCourse.map(opt)}</optgroup>}
                  {others.length > 0 && <optgroup label="Other courses">{others.map(opt)}</optgroup>}
                </select>
                {chosen && chosen.course !== batch.course && <p className="mt-1.5 text-xs font-semibold text-amber-800">Their course will change from {batch.course} to {chosen.course}.</p>}
              </div>
            )}
            <label className="flex items-center gap-2 cursor-pointer"><input type="radio" name="where" checked={where === 'pending'} onChange={() => setWhere('pending')} />Send back to pending allocation</label>
          </fieldset>
        ) : <p className="text-slate-600">It has no students.</p>}
        <p className="text-xs text-slate-600">No student is deleted. Their attendance, marks and progress are kept.</p>
        {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 bg-white font-bold cursor-pointer">Cancel</button>
          <button type="button" disabled={busy || !ready} onClick={run} className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-50 cursor-pointer">{busy ? 'Deleting…' : 'Delete batch'}</button>
        </div>
      </div>
    </div>
  );
}
