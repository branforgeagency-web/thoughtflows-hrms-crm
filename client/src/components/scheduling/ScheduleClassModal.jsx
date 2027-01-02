import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Search, Monitor, Building2 } from 'lucide-react';
import { getScheduleOptions, getScheduleStudents, scheduleClass, updateScheduledClass } from '../../services/api';
import { ALL_COURSES, courseValue } from '../../constants/courses';
import { WEEK_MON, DURATIONS, SESSION_TYPES, fmtSlot, addDays, todayKey, weekdayOf, prettyDate, errMsg } from './schedUtils';
import { Overlay } from './SchedulingCalendar';

// Trainer Calendar → Schedule class, and Edit / reschedule (event given).
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = (v) => { const [h, m] = String(v || '').split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
const REPEAT = [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week, same day'], ['days', 'On selected days']];
const REMINDERS = [[0, 'No reminder'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before']];
const PROVIDERS = [['livekit', 'Online', Monitor], ['classroom', 'Offline', Building2]];
const input = 'w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:outline-none focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-500';
const Field = ({ label, children, className = '' }) => (
  <label className={`block space-y-1 ${className}`}><span className="text-xs font-bold text-slate-500">{label}</span>{children}</label>
);

// The next half hour, or 10 AM for a later date
function firstTime(date) {
  const d = new Date();
  const next = Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 30) * 30;
  return date === todayKey() ? Math.min(next, 22 * 60) : 600;
}

export default function ScheduleClassModal({ event = null, date = '', trainers = [], trainerId = '', onClose, onSaved }) {
  const editing = Boolean(event);
  const [f, setF] = useState(() => {
    if (event) {
      return {
        trainerId: event.scheduledTrainerId, batch: event.title, course: event.course || '', topic: event.topic || '', date: event.date,
        start: toHHMM(event.scheduledStartMin), end: toHHMM(event.endMin), sessionType: event.sessionType, description: event.description || '',
        provider: event.provider === 'classroom' ? 'classroom' : 'livekit', audience: event.audience, studentIds: (event.students || []).map((s) => s.studentId),
        reminderMin: event.reminderMin, repeat: 'none', days: [], until: '', scope: 'one'
      };
    }
    const day = date && date >= todayKey() ? date : todayKey();
    const start = firstTime(day);
    return {
      trainerId: trainerId || (trainers.length === 1 ? trainers[0].trainerId : ''), batch: '', course: '', topic: '', date: day, start: toHHMM(start), end: toHHMM(start + 60),
      sessionType: 'regular', description: '', provider: 'livekit', audience: 'batch', studentIds: [], reminderMin: 30,
      repeat: 'none', days: [weekdayOf(day)], until: addDays(day, 28), scope: 'one'
    };
  });
  const [batches, setBatches] = useState(null);
  const [students, setStudents] = useState(null);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [clash, setClash] = useState(null); // { clashes, freeCount, clashCount }
  const problem = useRef(null); // a clash or error below the visible part of the form
  useEffect(() => { if (clash || error) problem.current?.scrollIntoView({ block: 'center' }); }, [clash, error]);
  const set = (patch) => { setF((cur) => ({ ...cur, ...patch })); setClash(null); setError(''); };

  useEffect(() => {
    if (!f.trainerId) { setBatches([]); return undefined; }
    let alive = true;
    setBatches(null);
    getScheduleOptions(f.trainerId).then((r) => { if (alive) setBatches(r.batches || []); }).catch((e) => { if (alive) { setBatches([]); setError(errMsg(e)); } });
    return () => { alive = false; };
  }, [f.trainerId]);

  useEffect(() => {
    if (f.audience !== 'students' || !f.batch || !f.trainerId) { setStudents(null); return undefined; }
    let alive = true;
    setStudents(null);
    getScheduleStudents({ batch: f.batch, trainerId: f.trainerId }).then((l) => { if (alive) setStudents(l); }).catch((e) => { if (alive) { setStudents([]); setError(errMsg(e)); } });
    return () => { alive = false; };
  }, [f.audience, f.batch, f.trainerId]);

  const startMin = toMin(f.start);
  const endMin = toMin(f.end);
  const duration = startMin !== null && endMin !== null ? endMin - startMin : 0;
  const durations = DURATIONS.some((d) => d.value === duration) || duration <= 0 ? DURATIONS : [{ value: duration, label: `${Math.floor(duration / 60) ? `${Math.floor(duration / 60)} h ` : ''}${duration % 60 ? `${duration % 60} min` : ''}`.trim() }, ...DURATIONS];
  const moveStart = (v) => { const s = toMin(v); set({ start: v, ...(s !== null && duration > 0 ? { end: toHHMM(Math.min(1439, s + duration)) } : {}) }); };
  const batch = (batches || []).find((b) => b.batch === f.batch);
  const pickBatch = (name) => {
    const b = (batches || []).find((x) => x.batch === name);
    set({ batch: name, course: b?.course || '', studentIds: [], ...(b ? { provider: b.mode === 'Classroom' ? 'classroom' : 'livekit' } : {}) });
  };
  const shownStudents = useMemo(() => (students || []).filter((s) => `${s.name} ${s.studentId}`.toLowerCase().includes(q.trim().toLowerCase())), [students, q]);
  const toggleStudent = (id) => set({ studentIds: f.studentIds.includes(id) ? f.studentIds.filter((x) => x !== id) : [...f.studentIds, id] });
  const toggleDay = (d) => set({ days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] });
  const ready = f.trainerId && f.batch && f.topic.trim() && f.date && duration >= 15 && (f.audience === 'batch' || f.studentIds.length);

  const save = async (skipClashes = false) => {
    setSaving(true); setError('');
    const body = {
      trainerId: f.trainerId, batch: f.batch, course: f.course, topic: f.topic, date: f.date, startMin, endMin, sessionType: f.sessionType, description: f.description,
      provider: f.provider, audience: f.audience, studentIds: f.audience === 'students' ? f.studentIds : [], reminderMin: Number(f.reminderMin)
    };
    try {
      const r = editing
        ? await updateScheduledClass(event.scheduledClassId, { ...body, scope: f.scope })
        : await scheduleClass({ ...body, skipClashes, repeat: { type: f.repeat, days: f.days, until: f.until } });
      const n = editing ? r.updated : r.created;
      const done = editing ? (n > 1 ? `${n} classes updated` : 'Class updated') : n > 1 ? `${n} classes scheduled` : 'Class scheduled';
      const notes = [r.skipped?.length ? `${r.skipped.length} skipped because of clashes` : '', ...(r.warnings || [])].filter(Boolean);
      onSaved?.({ message: `${done}. Students are notified.${notes.length ? ` Note: ${notes.join('. ')}.` : ''}`, date: r.from });
    } catch (e) {
      const d = e?.response?.data;
      if (d?.code === 'SCHEDULE_CLASH') setClash(d);
      else setError(errMsg(e));
    } finally { setSaving(false); }
  };

  return (
    <Overlay title={editing ? 'Edit or reschedule class' : 'Schedule class'} onClose={onClose} wide keepOpen>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !saving) save(); }} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(trainers.length > 1 || !trainerId) && (
            <Field label="Trainer" className="sm:col-span-2">
              <select value={f.trainerId} onChange={(e) => set({ trainerId: e.target.value, ...(editing ? {} : { batch: '', course: '', studentIds: [] }) })} className={input}>
                <option value="">Choose trainer</option>
                {trainers.map((t) => <option key={t.trainerId} value={t.trainerId}>{t.trainerName}{t.branchName ? ` · ${t.branchName}` : ''}</option>)}
              </select>
            </Field>
          )}
          <Field label="Batch">
            {editing ? <input value={f.batch} disabled className={input} /> : (
              <select value={f.batch} onChange={(e) => pickBatch(e.target.value)} disabled={!f.trainerId || !batches} className={input}>
                <option value="">{!f.trainerId ? 'Choose the trainer first' : !batches ? 'Loading batches…' : batches.length ? 'Choose batch' : 'No running batch'}</option>
                {batches?.some((b) => b.own) && batches.some((b) => !b.own) ? (
                  <>
                    <optgroup label="This trainer's batches">{batches.filter((b) => b.own).map((b) => <option key={b.batch} value={b.batch}>{b.batch}</option>)}</optgroup>
                    <optgroup label="Other batches">{batches.filter((b) => !b.own).map((b) => <option key={b.batch} value={b.batch}>{b.batch}{b.trainerName ? ` · ${b.trainerName}` : ''}</option>)}</optgroup>
                  </>
                ) : (batches || []).map((b) => <option key={b.batch} value={b.batch}>{b.batch}</option>)}
              </select>
            )}
            {batch?.scheduledTime && <span className="block text-[11px] text-slate-500">Batch timing: {batch.scheduledTime}{batch.days ? ` · ${batch.days}` : ''}. A class scheduled at this time replaces that day's regular class.</span>}
          </Field>
          <Field label="Course name">
            <input value={f.course} onChange={(e) => set({ course: e.target.value })} list="tf-sched-courses" maxLength={160} placeholder="Filled in from the batch" className={input} />
            <datalist id="tf-sched-courses">{ALL_COURSES.map((c) => <option key={courseValue(c)} value={courseValue(c)} />)}</datalist>
          </Field>
          <Field label="Topic name">
            <input value={f.topic} onChange={(e) => set({ topic: e.target.value })} maxLength={200} placeholder="e.g. CPT Surgery: Integumentary system" className={input} />
          </Field>
          <Field label="Session type">
            <select value={f.sessionType} onChange={(e) => set({ sessionType: e.target.value })} className={input}>
              {Object.entries(SESSION_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Class date"><input type="date" value={f.date} min={todayKey()} disabled={f.scope === 'future'} onChange={(e) => set({ date: e.target.value, ...(f.repeat === 'days' || !e.target.value ? {} : { days: [weekdayOf(e.target.value)] }) })} className={input} /></Field>
          <Field label="Start time"><input type="time" value={f.start} onChange={(e) => moveStart(e.target.value)} className={input} /></Field>
          <Field label="End time"><input type="time" value={f.end} onChange={(e) => set({ end: e.target.value })} className={input} /></Field>
          <Field label="Duration">
            <select value={duration > 0 ? duration : ''} disabled={startMin === null} onChange={(e) => set({ end: toHHMM(Math.min(1439, startMin + Number(e.target.value))) })} className={input}>
              {duration <= 0 && <option value="">Choose</option>}
              {durations.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </Field>
        </div>
        {duration < 15 && f.start && f.end && <p className="text-xs font-semibold text-rose-600">The end time must be at least 15 minutes after the start time.</p>}

        {editing ? event.seriesId && (
          <fieldset className="rounded-xl border border-slate-200 p-3 space-y-1.5 text-sm text-slate-700">
            <legend className="px-1 text-xs font-bold text-slate-500">Repeating class ({event.repeatLabel})</legend>
            <label className="flex items-center gap-2"><input type="radio" checked={f.scope === 'one'} onChange={() => set({ scope: 'one' })} />Change only this class</label>
            <label className="flex items-center gap-2"><input type="radio" checked={f.scope === 'future'} onChange={() => set({ scope: 'future', date: event.date })} />Change this and all later classes (time and details, not the day)</label>
          </fieldset>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Repeat">
              <select value={f.repeat} onChange={(e) => set({ repeat: e.target.value })} className={input}>{REPEAT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </Field>
            {f.repeat !== 'none' && <Field label="Repeat until"><input type="date" value={f.until} min={f.date} onChange={(e) => set({ until: e.target.value })} className={input} /></Field>}
            {f.repeat === 'days' && (
              <div className="sm:col-span-2 flex flex-wrap gap-1.5">
                {WEEK_MON.map((d) => <button key={d} type="button" aria-pressed={f.days.includes(d)} onClick={() => toggleDay(d)} className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${f.days.includes(d) ? 'bg-teal-600 border-teal-600 text-white' : 'bg-white border-slate-200 text-slate-600'}`}>{d}</button>)}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <span className="text-xs font-bold text-slate-500">Class mode</span>
          <div className="grid grid-cols-2 gap-2">
            {PROVIDERS.map(([k, l, Icon]) => (
              <button key={k} type="button" aria-pressed={f.provider === k} onClick={() => set({ provider: k })} className={`px-3 py-2.5 rounded-xl border text-sm font-semibold flex items-center gap-2 cursor-pointer ${f.provider === k ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}><Icon className="w-4 h-4" />{l}</button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold text-slate-500">Students</span>
          <div className="flex flex-wrap gap-4 text-sm text-slate-700">
            <label className="flex items-center gap-2"><input type="radio" checked={f.audience === 'batch'} onChange={() => set({ audience: 'batch' })} />Entire batch</label>
            <label className="flex items-center gap-2"><input type="radio" checked={f.audience === 'students'} onChange={() => set({ audience: 'students' })} />Individual students</label>
          </div>
          {f.audience === 'students' && (!f.batch ? <p className="text-xs text-slate-500">Choose the batch first.</p> : !students ? <p className="text-xs text-slate-500">Loading students…</p> : (
            <div className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1"><Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" placeholder="Name or Student ID" className={`${input} pl-8`} /></div>
                <span className="text-xs font-bold text-slate-600 shrink-0">{f.studentIds.length} of {students.length}</span>
              </div>
              <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
                {shownStudents.map((s) => (
                  <label key={s.studentId} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 text-sm text-slate-700 min-w-0">
                    <input type="checkbox" checked={f.studentIds.includes(s.studentId)} onChange={() => toggleStudent(s.studentId)} /><span className="truncate">{s.name}</span><span className="text-[11px] text-slate-400 shrink-0">{s.studentId}</span>
                  </label>
                ))}
                {!shownStudents.length && <p className="text-xs text-slate-500">{students.length ? 'No student matches.' : 'No students in this batch.'}</p>}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Class description" className="sm:col-span-2"><textarea rows={2} value={f.description} maxLength={2000} onChange={(e) => set({ description: e.target.value })} placeholder="What to read or bring (optional)" className={input} /></Field>
          <Field label="Reminder"><select value={f.reminderMin} onChange={(e) => set({ reminderMin: Number(e.target.value) })} className={input}>{REMINDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        </div>

        {clash && (
          <div ref={problem} role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm space-y-2">
            <div className="font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{clash.error}</div>
            {(clash.clashCount > 1 || clash.freeCount > 0) && <ul className="text-xs space-y-1 max-h-32 overflow-y-auto">{clash.clashes.map((c) => <li key={c.date}><b>{prettyDate(c.date)}</b>: {c.reason}</li>)}</ul>}
            {!editing && clash.freeCount > 0 && <button type="button" disabled={saving} onClick={() => save(true)} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60">Skip these and schedule the other {clash.freeCount}</button>}
          </div>
        )}
        {error && <div ref={problem} role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <span className="text-xs text-slate-500">{f.date && duration > 0 ? `${prettyDate(f.date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${fmtSlot(startMin, endMin)}` : ''}</span>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">Close</button>
            <button type="submit" disabled={!ready || saving} className="px-4 py-2 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">{saving ? 'Saving…' : editing ? 'Save changes' : 'Schedule class'}</button>
          </div>
        </div>
      </form>
    </Overlay>
  );
}
