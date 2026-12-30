import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { getCourseReports, getCourseTopicReport } from '../../services/api';
import { downloadCsv } from '../staffdesk/deskUtils';
import { Bar, Btn, Loading, Note, dayText, errOf, field, plural } from './ui';
import StudentFilters, { NO_FILTER, STATUS_OPTIONS, StatusChip, cleanFilter } from './StudentFilters';
import StudentProgress from './StudentProgress';
import { Pages } from './CourseStudents';

const COLUMNS = [
  { label: 'Student', key: 'name' }, { label: 'Student ID', key: 'studentId' }, { label: 'Mobile', key: 'phone' }, { label: 'Branch', key: 'branch' }, { label: 'Batch', key: 'batch' }, { label: 'Trainer', key: 'trainer' },
  { label: 'Course', key: 'courseName' }, { label: 'Status', key: 'status' }, { label: 'Allocated on', get: (r) => dayText(r.assignedAt) }, { label: 'Expires on', get: (r) => dayText(r.expiresOn) },
  ...[['Progress %', 'pct'], ['Topics', 'topicsTotal'], ['Topics completed', 'topicsDone'], ['PDFs', 'pdfs'], ['PDFs opened', 'pdfsOpened'], ['Videos', 'videos'], ['Videos watched', 'videosDone'], ['Tests', 'tests'], ['Tests passed', 'testsPassed'], ['Tests not passed yet', 'testsFailed'], ['Attempts', 'attempts'], ['Average best score %', 'averagePct']].map(([label, k]) => ({ label, get: (r) => r.progress[k] })),
  { label: 'Last activity', get: (r) => dayText(r.progress.lastAt) }
];

// Progress of every allocated student (own students for a trainer), and one course topic by topic
export default function CourseReports() {
  const [filter, setFilter] = useState(NO_FILTER);
  const [courseId, setCourseId] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState('students');
  const [page, setPage] = useState(1);
  const [lists, setLists] = useState(null);
  const [data, setData] = useState(null);
  const [topics, setTopics] = useState(null);
  const [open, setOpen] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const haveLists = useRef(false);
  const byTopic = view === 'topics' && Boolean(courseId);
  const query = useCallback(() => ({ ...cleanFilter(filter), ...(courseId ? { courseId } : {}), ...(status ? { status } : {}) }), [filter, courseId, status]);
  useEffect(() => {
    latest.current += 1;
    const n = latest.current;
    const t = setTimeout(async () => {
      try {
        const d = byTopic ? await getCourseTopicReport(courseId, cleanFilter(filter)) : await getCourseReports({ ...query(), page, ...(haveLists.current ? {} : { lists: 1 }) });
        if (d.filters) { haveLists.current = true; setLists(d.filters); }
        if (n !== latest.current) return;
        (byTopic ? setTopics : setData)(d); setError('');
      } catch (e) { if (n === latest.current) setError(errOf(e)); }
    }, 300);
    return () => clearTimeout(t);
  }, [byTopic, courseId, filter, page, query]);
  const change = (fn) => { fn(); setPage(1); };
  const csv = async () => {
    setSaving(true); setError('');
    try {
      const rows = [];
      let pages = 1;
      for (let p = 1; p <= pages; p += 1) { const d = await getCourseReports({ ...query(), page: p }); rows.push(...d.rows); pages = d.pages; } // eslint-disable-line no-await-in-loop
      downloadCsv('course-progress.csv', COLUMNS, rows);
    } catch (e) { setError(errOf(e)); }
    setSaving(false);
  };
  const weak = byTopic && topics ? topics.subjects.flatMap((s) => s.topics).filter((t) => t.weak) : [];
  const th = 'text-left px-3 py-2 font-bold';
  return (
    <div className="space-y-4">
      <StudentFilters value={filter} lists={lists} onChange={(f) => change(() => setFilter(f))}>
        <select value={courseId} onChange={(e) => change(() => { setCourseId(e.target.value); setTopics(null); if (!e.target.value) setView('students'); })} aria-label="Course" className={`${field} !w-auto max-w-[240px]`}><option value="">All courses</option>{(data?.courses || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {!byTopic && <select value={status} onChange={(e) => change(() => setStatus(e.target.value))} aria-label="Allocation status" className={`${field} !w-auto`}><option value="">Any status</option>{STATUS_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      </StudentFilters>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-2" role="group" aria-label="Report">{[['students', 'By student'], ['topics', 'By topic']].map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} disabled={k === 'topics' && !courseId} title={k === 'topics' && !courseId ? 'Choose a course first' : ''} onClick={() => setView(k)} className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${view === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}`}>{l}</button>)}</div>
        {!courseId && <span className="text-xs text-slate-600">Choose a course to see it topic by topic.</span>}
        {!byTopic && <Btn className="ml-auto" disabled={saving || !data?.total} onClick={csv}><Download className="w-4 h-4" />{saving ? 'Preparing…' : 'Download CSV'}</Btn>}
      </div>
      <Note>{error}</Note>
      {!error && !(byTopic ? topics : data) && <Loading />}
      {!byTopic && data && (
        <>
          <p className="text-xs font-semibold text-slate-700">{plural(data.total, 'allocation')}</p>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm min-w-[860px]">
              <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Student', 'Course', 'Progress', 'PDFs', 'Videos', 'Tests', 'Average', 'Last activity'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={`${r.studentId}${r.courseId}`} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2.5"><button type="button" onClick={() => setOpen(r)} className="font-bold text-teal-800 underline underline-offset-2 cursor-pointer text-left">{r.name}</button><span className="block text-xs text-slate-600">{[r.studentId, r.batch, r.trainer, r.branch].filter(Boolean).join(' · ')}</span></td>
                    <td className="px-3 py-2.5 text-xs"><span className="block font-semibold text-slate-800 mb-0.5">{r.courseName}</span><StatusChip status={r.status} /></td>
                    <td className="px-3 py-2.5 text-xs w-40"><b>{r.progress.pct}%</b> <span className="text-slate-600">{r.progress.topicsDone} of {r.progress.topicsTotal} topics</span><Bar pct={r.progress.pct} label={`Progress of ${r.name}`} className="mt-1" /></td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">{r.progress.pdfsOpened} of {r.progress.pdfs}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">{r.progress.videosDone} of {r.progress.videos}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">{r.progress.testsPassed} of {r.progress.tests} passed{r.progress.testsFailed > 0 && <span className="block font-semibold text-rose-700">{r.progress.testsFailed} not passed yet</span>}</td>
                    <td className="px-3 py-2.5 text-xs">{r.progress.averagePct === null ? '—' : `${r.progress.averagePct}%`}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">{dayText(r.progress.lastAt) || 'None yet'}</td>
                  </tr>
                ))}
                {!data.rows.length && <tr><td colSpan={8} className="px-3 py-10 text-center text-sm text-slate-600">No allocated students found.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pages data={data} page={page} turn={setPage} />
        </>
      )}
      {byTopic && topics && (
        <>
          <p className="text-xs font-semibold text-slate-700">{plural(topics.students, 'allocated student')}. A score is each student's best attempt.</p>
          {weak.length > 0 && <Note tone="warn">{`Average below the pass mark: ${weak.map((t) => `${t.name} (${t.averagePct}%)`).join(', ')}`}</Note>}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Topic', 'Took the test', 'Passed', 'Not passed yet', 'Average', 'Files and videos opened'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              {topics.subjects.map((s, i) => (
                <tbody key={i}>
                  <tr className="border-t border-slate-200 bg-slate-50"><th colSpan={6} className="text-left px-3 py-1.5 text-xs font-extrabold text-slate-800">{s.name}</th></tr>
                  {s.topics.map((t) => (
                    <tr key={t.id} className="border-t border-slate-100 align-top text-xs">
                      <td className="px-3 py-2 text-sm font-semibold">{t.name}</td><td className="px-3 py-2">{t.questions || t.attempted ? t.attempted : 'No test yet'}</td><td className="px-3 py-2">{t.passed}</td><td className="px-3 py-2">{t.failed}</td>
                      <td className={`px-3 py-2 ${t.weak ? 'font-bold text-rose-700' : ''}`}>{t.averagePct === null ? '—' : `${t.averagePct}%`}</td>
                      <td className="px-3 py-2">{t.contents.length ? t.contents.map((c, k) => <div key={k}>{c.title}: {c.opened}</div>) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </>
      )}
      {open && <StudentProgress courseId={open.courseId} studentId={open.studentId} onClose={() => setOpen(null)} />}
    </div>
  );
}
