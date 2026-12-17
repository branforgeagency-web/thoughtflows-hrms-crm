import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { getRepeatClasses, createRepeatClass, updateRepeatClass, getAcademicStudents } from '../../../services/api';
import { Btn, Pill, Modal, useFlash, errOf, inputCls, labelCls, todayYmd } from '../ui';
import { PeriodPicker, Tile, DataTable, ErrorBox, useAcademicData, scopeParams, fmtDay, dash } from './shared';

// Repeated Classes — repeat, recovery, revision and remedial sessions with the
// reason and the score change. Repeats never add to unique syllabus completion.

const TYPE_TONE = { remedial: 'red', exam_prep: 'violet', cpc_revision: 'blue', missed_topic: 'amber', repeat_batch: 'gray', interview_excellence: 'green', expert: 'green' };
const SCHEDULABLE = ['remedial', 'exam_prep', 'cpc_revision', 'missed_topic', 'repeat_batch'];
const toMin = (hhmm) => { const [h, m] = String(hhmm || '10:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

export default function RepeatedClassesPanel({ team = false }) {
  const [period, setPeriod] = useState('month');
  const [form, setForm] = useState(null);
  const [rec, setRec] = useState(null);
  const [students, setStudents] = useState([]);
  const [busy, setBusy] = useState(false);
  const [flash, flashNode] = useFlash();
  const { data, error, loading, reload } = useAcademicData(() => getRepeatClasses({ period, ...scopeParams(team) }), [period, team], ['revision']);
  const s = data?.stats || {};
  const types = data?.types || {};

  const openSchedule = async () => {
    setForm({ type: 'remedial', batch: '', topic: '', reason: '', date: todayYmd(), time: '10:00', durationMin: 60, mode: 'online', preScore: '', picked: {} });
    try { setStudents(await getAcademicStudents(scopeParams(team))); } catch (e) { flash(errOf(e), 'err'); }
  };
  const batches = useMemo(() => [...new Set(students.map((x) => x.batch).filter(Boolean))].sort(), [students]);
  const batchStudents = form ? students.filter((x) => !form.batch || x.batch === form.batch) : [];
  const pickedIds = form ? Object.keys(form.picked).filter((k) => form.picked[k]) : [];
  const pickedAvg = (() => {
    const l = students.filter((x) => pickedIds.includes(x.studentId) && typeof x.assessmentScore === 'number');
    return l.length ? Math.round(l.reduce((t, x) => t + x.assessmentScore, 0) / l.length) : '';
  })();

  const save = async () => {
    setBusy(true);
    try {
      await createRepeatClass({
        type: form.type, batch: form.batch, topic: form.topic, reason: form.reason, date: form.date, startMin: toMin(form.time),
        durationMin: form.durationMin, mode: form.mode, preScore: form.preScore === '' ? pickedAvg : form.preScore, studentIds: pickedIds
      });
      flash('Repeat session scheduled · students notified');
      setForm(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };
  const openRecord = (r) => setRec({ r, preScore: r.preScore ?? '', postScore: r.postScore ?? '', present: Object.fromEntries(r.students.map((x) => [x.studentId, x.attendance ? x.attendance === 'present' : true])) });
  const saveRecord = async () => {
    setBusy(true);
    try {
      await updateRepeatClass(rec.r.id, { preScore: rec.preScore, postScore: rec.postScore, present: rec.present, status: 'completed' });
      flash('Session recorded');
      setRec(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };

  const columns = [
    { key: 'date', label: 'Date', render: (r) => <div className="whitespace-nowrap">{fmtDay(r.date)}</div>, csv: (r) => r.date },
    { key: 'typeLabel', label: 'Type', render: (r) => <Pill tone={TYPE_TONE[r.type] || 'gray'}>{r.typeLabel}</Pill> },
    { key: 'reason', label: 'Reason', render: (r) => <span className="text-slate-700">{r.reason || '—'}</span> },
    { key: 'topic', label: 'Topic', render: (r) => <div><div className="font-bold">{r.topic}</div><div className="text-[10.5px] text-slate-500">{[r.batch, team ? r.trainerName : ''].filter(Boolean).join(' · ')}</div></div> },
    { key: 'attended', label: 'Attended', render: (r) => (r.status === 'completed' ? `${r.attended}/${r.invited}` : <span className="text-slate-500">{r.invited} invited</span>), csv: (r) => (r.status === 'completed' ? `${r.attended}/${r.invited}` : `${r.invited} invited`) },
    {
      key: 'score', label: 'Pre → post',
      render: (r) => (r.preScore === null && r.postScore === null ? '—' : (
        <span className="font-bold whitespace-nowrap">{dash(r.preScore, '%')} → <span className={r.postScore !== null && r.preScore !== null && r.postScore > r.preScore ? 'text-emerald-600' : 'text-slate-700'}>{dash(r.postScore, '%')}</span></span>
      )),
      csv: (r) => `${dash(r.preScore, '%')} → ${dash(r.postScore, '%')}`
    },
    { key: '_actions', label: '', render: (r) => <Btn tone={r.status === 'completed' ? 'light' : 'teal'} onClick={() => openRecord(r)}>{r.status === 'completed' ? 'Edit' : 'Record'}</Btn> }
  ];

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodPicker value={period} onChange={setPeriod} />
        {!team && <Btn tone="teal" onClick={openSchedule}><Plus className="w-3.5 h-3.5" />Schedule repeat</Btn>}
      </div>
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Repeat sessions" value={dash(s.sessions)} hint={`${dash(s.completed)} recorded`} />
        <Tile label="Avg pre-score" value={dash(s.avgPre, '%')} />
        <Tile label="Avg post-score" value={dash(s.avgPost, '%')} tone="text-emerald-600" />
        <Tile label="Students reached" value={dash(s.studentsReached)} />
      </div>
      <DataTable columns={columns} rows={data?.rows || []} searchKeys={['typeLabel', 'reason', 'topic', 'batch', 'trainerName']} placeholder="Search sessions…" filename="repeated-classes" empty={loading ? 'Loading…' : 'No repeat sessions in this period.'} />
      <p className="text-[11px] text-slate-500">Repeat sessions never add to a student's unique syllabus completion — only the first time a module is taught counts.</p>

      {form && (
        <Modal wide title="Schedule a repeat session" onClose={() => setForm(null)}>
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className={labelCls}>Type</label>
                <select className={inputCls} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{SCHEDULABLE.map((k) => <option key={k} value={k}>{types[k] || k}</option>)}</select>
              </div>
              <div><label className={labelCls}>Batch</label>
                <select className={inputCls} value={form.batch} onChange={(e) => setForm({ ...form, batch: e.target.value, picked: {} })}><option value="">All my students</option>{batches.map((b) => <option key={b} value={b}>{b}</option>)}</select>
              </div>
              <div><label className={labelCls}>Topic</label><input className={inputCls} value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} placeholder="e.g. Office visits" /></div>
              <div><label className={labelCls}>Reason</label><input className={inputCls} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. 4 students below 60%" /></div>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
                <div><label className={labelCls}>Time</label><input type="time" className={inputCls} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></div>
                <div><label className={labelCls}>Minutes</label><input type="number" className={inputCls} value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: e.target.value })} /></div>
              </div>
              <div><label className={labelCls}>Mode</label>
                <select className={inputCls} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}><option value="online">Online</option><option value="classroom">Classroom</option></select>
              </div>
              <div><label className={labelCls}>Pre-score % (blank = students' current average {pickedAvg !== '' ? `· ${pickedAvg}%` : ''})</label><input type="number" className={inputCls} value={form.preScore} onChange={(e) => setForm({ ...form, preScore: e.target.value })} /></div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={labelCls}>Students ({pickedIds.length} picked{!pickedIds.length && form.batch ? ' · none = whole batch' : ''})</label>
                <div className="flex gap-2 text-[11px] font-bold">
                  <button type="button" className="text-sky-700 cursor-pointer" onClick={() => setForm({ ...form, picked: Object.fromEntries(batchStudents.map((x) => [x.studentId, true])) })}>All</button>
                  <button type="button" className="text-sky-700 cursor-pointer" onClick={() => setForm({ ...form, picked: Object.fromEntries(batchStudents.filter((x) => typeof x.assessmentScore === 'number' && x.assessmentScore < 60).map((x) => [x.studentId, true])) })}>Below 60%</button>
                  <button type="button" className="text-slate-500 cursor-pointer" onClick={() => setForm({ ...form, picked: {} })}>Clear</button>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {batchStudents.map((x) => (
                  <label key={x.studentId} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-sky-50">
                    <span className="flex items-center gap-2"><input type="checkbox" checked={Boolean(form.picked[x.studentId])} onChange={(e) => setForm({ ...form, picked: { ...form.picked, [x.studentId]: e.target.checked } })} />{x.name}<span className="text-slate-400">{x.batch}</span></span>
                    <span className={typeof x.assessmentScore === 'number' && x.assessmentScore < 60 ? 'text-rose-600 font-bold' : 'text-slate-500'}>{dash(typeof x.assessmentScore === 'number' ? Math.round(x.assessmentScore) : null, '%')}</span>
                  </label>
                ))}
                {!batchStudents.length && <div className="px-3 py-4 text-xs text-slate-500 text-center">No students.</div>}
              </div>
            </div>
            <div className="flex justify-end gap-2"><Btn tone="light" onClick={() => setForm(null)}>Cancel</Btn><Btn tone="teal" disabled={busy || !form.topic.trim() || !form.reason.trim() || (!pickedIds.length && !form.batch)} onClick={save}>Schedule</Btn></div>
          </div>
        </Modal>
      )}

      {rec && (
        <Modal title={`Record · ${rec.r.topic}`} onClose={() => setRec(null)}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Pre-score % (before)</label><input type="number" className={inputCls} value={rec.preScore} onChange={(e) => setRec({ ...rec, preScore: e.target.value })} /></div>
              <div><label className={labelCls}>Post-score % (after)</label><input type="number" className={inputCls} value={rec.postScore} onChange={(e) => setRec({ ...rec, postScore: e.target.value })} /></div>
            </div>
            <div>
              <label className={labelCls}>Attendance ({Object.values(rec.present).filter(Boolean).length}/{rec.r.students.length} present)</label>
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {rec.r.students.map((x) => (
                  <label key={x.studentId} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-sky-50">
                    <input type="checkbox" checked={Boolean(rec.present[x.studentId])} onChange={(e) => setRec({ ...rec, present: { ...rec.present, [x.studentId]: e.target.checked } })} />{x.name}<span className="text-slate-400">{x.batch}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2"><Btn tone="light" onClick={() => setRec(null)}>Cancel</Btn><Btn tone="teal" disabled={busy} onClick={saveRecord}>Save</Btn></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
