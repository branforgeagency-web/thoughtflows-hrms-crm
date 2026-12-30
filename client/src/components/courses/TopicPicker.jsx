import React, { useEffect, useState } from 'react';
import { copyBankQuestions, getBuilderCourse, getBuilderCourses } from '../../services/api';
import { Btn, Modal, Note, errOf, field, plural } from './ui';

// Course → Subject → Topic, to choose one topic test. onPick gets { testId, name, questions } or null
export function TopicPicker({ onPick, start }) {
  const [courses, setCourses] = useState(null);
  const [course, setCourse] = useState(null);
  const [pick, setPick] = useState({ course: '', subject: '', topic: '' });
  const [error, setError] = useState('');
  const open = (id, then = {}) => {
    setPick({ course: id, subject: '', topic: '' }); setCourse(null); onPick(null);
    if (!id) return;
    getBuilderCourse(id).then((c) => {
      setCourse(c);
      const m = c.modules.find((x) => x.name === then.subject);
      const t = m?.topics.find((x) => x.name === then.topic);
      if (m) setPick({ course: id, subject: m.id, topic: t?.id || '' });
      if (t?.test) onPick({ testId: t.test.id, name: t.test.name, questions: t.test.questions });
    }).catch((e) => setError(errOf(e)));
  };
  useEffect(() => {
    getBuilderCourses().then((d) => { setCourses(d.courses); const c = start && d.courses.find((x) => x.name === start.course); if (c) open(c.id, start); }).catch((e) => setError(errOf(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const topics = course?.modules.find((m) => m.id === pick.subject)?.topics || [];
  const select = (label, value, list, onChange, off) => (
    <label className="block text-xs font-bold text-slate-700">{label}<select value={value} disabled={off} onChange={(e) => onChange(e.target.value)} className={`${field} mt-1 disabled:bg-slate-100`}><option value="">Choose</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}{x.test ? ` (${plural(x.test.questions, 'question')})` : ''}</option>)}</select></label>
  );
  return (
    <div className="space-y-2">
      <Note>{error}</Note>
      {courses && !courses.length && <Note tone="warn">There are no courses yet. Create one under Tests → Courses & Tests first.</Note>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {select('Course', pick.course, courses || [], (v) => open(v), !courses)}
        {select('Subject', pick.subject, course?.modules || [], (v) => { setPick({ ...pick, subject: v, topic: '' }); onPick(null); }, !course)}
        {select('Topic', pick.topic, topics, (v) => { setPick({ ...pick, topic: v }); const t = topics.find((x) => x.id === v)?.test; onPick(t ? { testId: t.id, name: t.name, questions: t.questions } : null); }, !pick.subject)}
      </div>
    </div>
  );
}

// "24 questions added to Digestive System Test. 3 not added: …"
export const addedText = (r, asked, name) => {
  const left = asked - r.added;
  return `${plural(r.added, 'question')} added to ${name}.${left > 0 ? ` ${left} not added: already in the test, not four options, or the test is full (200).` : ''}`;
};

// Ticked questions of the Question Bank → a topic test. They stay in the bank too
export default function AddToTopicTest({ ids, start, onClose, onDone }) {
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { onDone(addedText(await copyBankQuestions(test.testId, { ids }), ids.length, test.name)); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={`Add ${plural(ids.length, 'question')} to a topic test`} sub="They are copied, and stay in the Question Bank too." onClose={onClose} busy={busy}
      footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !test} onClick={save}>{busy ? 'Adding…' : 'Add to test'}</Btn></>}>
      <Note>{error}</Note>
      <TopicPicker onPick={setTest} start={start} />
    </Modal>
  );
}
