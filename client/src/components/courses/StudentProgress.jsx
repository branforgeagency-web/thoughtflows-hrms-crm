import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, FileText, Play } from 'lucide-react';
import { getCourseStudent, getStaffAttempt } from '../../services/api';
import { Bar, Btn, Loading, Modal, Note, dayText, errOf, plural } from './ui';
import { StatusChip } from './StudentFilters';
import { AttemptResult } from './TopicTestPlayer';

// One student in one course, for the staff: every topic with its files, videos and test attempts
export default function StudentProgress({ courseId, studentId, onClose }) {
  const [id, setId] = useState(courseId);
  const [d, setD] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    setD(null); setError('');
    getCourseStudent(id, studentId).then((r) => { if (!off) setD(r); }).catch((e) => { if (!off) setError(errOf(e)); });
    return () => { off = true; };
  }, [id, studentId]);
  const see = (a) => { setError(''); getStaffAttempt(a.id).then(setAttempt).catch((e) => setError(errOf(e))); };

  if (attempt) return <Modal title={attempt.name} sub={`${attempt.studentName} · Attempt ${attempt.number} · ${dayText(attempt.submittedAt)}`} onClose={() => setAttempt(null)} wide footer={<Btn tone="main" onClick={() => setAttempt(null)}>Back</Btn>}><AttemptResult a={attempt} staff /></Modal>;
  const p = d?.progress;
  const help = (d?.subjects || []).flatMap((s) => s.topics).filter((t) => t.needsHelp);
  return (
    <Modal title={d ? d.student.name : 'Student progress'} sub={d ? [d.student.studentId, d.student.phone, d.student.batch, d.student.trainer, d.student.branch].filter(Boolean).join(' · ') : ''} onClose={onClose} wide footer={<Btn tone="main" onClick={onClose}>Close</Btn>}>
      <Note>{error}</Note>
      {!d && !error && <Loading />}
      {d && (
        <>
          {d.courses.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label="Allocated courses">{d.courses.map((c) => <button key={c.id} type="button" aria-pressed={c.id === id} onClick={() => setId(c.id)} className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${c.id === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}`}>{c.name}</button>)}</div>}
          <div className="border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap items-center gap-2 min-w-0"><b className="text-sm break-words">{d.course.name}</b><StatusChip status={d.status} /></div><b className="text-lg">{p.pct}%</b></div>
            <Bar pct={p.pct} label="Course progress" className="mt-2" />
            <dl className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              {[['Subjects', `${p.subjectsDone} of ${p.subjectsTotal}`], ['Topics', `${p.topicsDone} of ${p.topicsTotal}`], ['PDFs opened', `${p.pdfsOpened} of ${p.pdfs}`], ['Videos watched', `${p.videosDone} of ${p.videos}`], ['Tests passed', `${p.testsPassed} of ${p.tests}`]].map(([l, v]) => <div key={l}><dt className="text-slate-600">{l}</dt><dd className="font-bold text-slate-900 text-sm">{v}</dd></div>)}
            </dl>
            <p className="text-xs text-slate-600 mt-3">{[`Allocated ${dayText(d.assignedAt)}${d.assignedBy ? ` by ${d.assignedBy}` : ''}`, `${d.feePct}% of the fee paid`, d.expiresOn ? `expires ${dayText(d.expiresOn)}` : '', p.lastAt ? `last activity ${dayText(p.lastAt)}` : 'no activity yet'].filter(Boolean).join(' · ')}</p>
          </div>
          {help.length > 0 && <Note tone="warn">{`Needs help with: ${help.map((t) => `${t.name} (best ${t.best}%)`).join(', ')}`}</Note>}
          {d.subjects.map((s, i) => (
            <section key={i}>
              <h4 className="text-sm font-extrabold text-slate-900">{s.name}</h4>
              <ul className="mt-1 border border-slate-200 rounded-xl divide-y divide-slate-100">
                {s.topics.map((t) => (
                  <li key={t.id} className="px-3 py-2.5 flex gap-2.5 text-sm">
                    {t.completed ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" aria-label="Completed" /> : <Circle className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" aria-label="Not completed" />}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold break-words">{t.name}{t.needsHelp && <span className="ml-2 text-xs font-bold text-amber-800">Needs help</span>}{t.lockedUntil && <span className="ml-2 text-xs font-semibold text-slate-600">Locked until {t.lockedUntil}% paid</span>}</div>
                      {t.contents.map((c, k) => <div key={k} className="flex items-start gap-1.5 text-xs text-slate-600 mt-0.5">{c.kind === 'pdf' ? <FileText className="w-3.5 h-3.5 mt-px shrink-0" /> : <Play className="w-3.5 h-3.5 mt-px shrink-0" />}<span className="min-w-0 break-words">{c.title}: {!c.lastAt ? 'not opened' : c.measured ? `watched ${c.pct}%` : `opened ${c.opens > 1 ? plural(c.opens, 'time') : dayText(c.lastAt)}`}</span></div>)}
                      {t.hasTest || t.attempts.length ? <div className="flex flex-wrap gap-x-3 text-xs mt-0.5">{t.attempts.length ? t.attempts.map((a) => <button key={a.id} type="button" onClick={() => see(a)} className={`font-bold underline underline-offset-2 cursor-pointer ${a.passed ? 'text-emerald-800' : 'text-rose-700'}`}>Attempt {a.number}: {a.score}/{a.maxScore} ({a.pct}%)</button>) : <span className="text-slate-600">Test not taken</span>}</div> : <div className="text-xs text-slate-600 mt-0.5">Test not open</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </Modal>
  );
}
