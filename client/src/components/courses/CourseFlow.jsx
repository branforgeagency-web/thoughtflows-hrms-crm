import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronDown, ChevronRight, FileQuestion, Plus, Upload } from 'lucide-react';
import { getBuilderCourse, getBuilderCourses, getCourseBankCounts } from '../../services/api';
import { Btn, Loading, Note, errOf, field, plural } from './ui';
import TopicWindow from './TopicWindow';

// Question Bank → By course: Course → Subject → Topic with the bank questions of every topic
// (onBank opens them). The courses are those of Tests → Courses & Tests; they are changed there.
// place = { courseId, open: [subject ids] } lives in the page, so coming back opens the same spot.
export const NO_PLACE = { courseId: '', open: null };
export default function CourseFlow({ place, setPlace, canAdd = false, onBank }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => getBuilderCourses().then((d) => { setData(d); setError(''); }).catch((e) => setError(errOf(e))), []);
  useEffect(() => { load(); }, [load]);
  if (place.courseId) return <Course key={place.courseId} place={place} setPlace={setPlace} canAdd={canAdd} onBank={onBank} canEdit={Boolean(data?.canEdit)} onBack={() => { setPlace(NO_PLACE); load(); }} />;
  if (error) return <div className="space-y-3"><Note>{error}</Note><Btn onClick={load}>Try again</Btn></div>;
  if (!data) return <Loading />;
  const list = data.courses.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      {data.courses.length > 6 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search courses" aria-label="Search courses" className={`${field} max-w-md`} />}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((c) => (
          <button key={c.id} type="button" onClick={() => setPlace({ courseId: c.id, open: null })} className="flex flex-col items-stretch justify-start text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-4 cursor-pointer">
            <span className="text-sm font-extrabold text-slate-900 break-words">{c.name}</span>
            <span className="text-xs text-slate-600 mt-1.5">{plural(c.modules, 'subject')} · {plural(c.topics, 'topic')}</span>
            {!c.published && <span className="text-xs font-semibold text-amber-800 mt-1">Draft. Students do not see it yet</span>}
          </button>
        ))}
      </div>
      {!list.length && <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center"><BookOpen className="w-7 h-7 text-slate-400 mx-auto mb-2" /><div className="text-sm font-bold text-slate-800">{data.courses.length ? 'No course matches.' : 'No courses yet'}</div>{!data.courses.length && <p className="text-xs text-slate-600 mt-1">{data.canEdit ? 'Create courses with their subjects and topics under Courses & Tests. They appear here by themselves.' : 'Courses appear here when the training team publishes them.'}</p>}</div>}
    </div>
  );
}

function Course({ place, setPlace, canAdd, canEdit, onBank, onBack }) {
  const [c, setC] = useState(null);
  const [extra, setExtra] = useState({}); // bank questions by topic id
  const [box, setBox] = useState(null); // topic whose test is open
  const [error, setError] = useState('');
  const id = place.courseId;
  const load = useCallback(async () => {
    try {
      const [course, more] = await Promise.all([getBuilderCourse(id), getCourseBankCounts(id)]);
      setC(course); setExtra(more); setError('');
    } catch (e) { setError(errOf(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const back = <Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />All courses</Btn>;
  if (!c) return <div className="space-y-3">{back}{error ? <><Note>{error}</Note><Btn onClick={load}>Try again</Btn></> : <Loading />}</div>;

  const open = new Set(place.open || c.modules.slice(0, 1).map((m) => m.id));
  const toggle = (mid) => { if (open.has(mid)) open.delete(mid); else open.add(mid); setPlace({ ...place, open: [...open] }); };
  const topics = c.modules.flatMap((m) => m.topics);
  const total = topics.reduce((n, t) => n + (extra[t.id]?.count || 0), 0);
  const go = (m, t, action) => onBank({ course: c.name, subject: m.name, topic: t.name, repeated: Boolean(extra[t.id]?.repeated), action });
  return (
    <div className="space-y-4 text-slate-800">
      {back}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
        <div className="min-w-0"><h3 className="text-lg font-black text-slate-900 break-words">{c.name}</h3><p className="text-xs text-slate-600 mt-1">{plural(c.modules.length, 'subject')} · {plural(topics.length, 'topic')} · {plural(total, 'question')} in the Question Bank</p></div>
      </div>
      <Note>{error}</Note>
      {!c.modules.length && <p className="text-sm text-slate-600">This course has no subjects yet. Add them under Courses & Tests.</p>}
      {c.modules.map((m) => {
        const isOpen = open.has(m.id);
        const n = m.topics.reduce((k, t) => k + (extra[t.id]?.count || 0), 0);
        return (
          <section key={m.id} className={`bg-white border rounded-2xl ${isOpen ? 'border-teal-300' : 'border-slate-200'}`}>
            <button type="button" aria-expanded={isOpen} onClick={() => toggle(m.id)} className="w-full flex items-center gap-2.5 px-4 py-3 text-left cursor-pointer">
              {isOpen ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
              <span className="flex-1 min-w-0 text-sm font-extrabold text-slate-900 break-words">{m.name}</span>
              <span className="text-xs text-slate-600 shrink-0">{plural(m.topics.length, 'topic')} · {plural(n, 'question')}</span>
            </button>
            {isOpen && (
              <ul className="border-t border-slate-100 divide-y divide-slate-100">
                {m.topics.map((t) => {
                  const x = extra[t.id];
                  const has = t.test?.questions || 0;
                  return (
                    <li key={t.id} className="flex flex-wrap items-center gap-2 pl-10 pr-4 py-2.5">
                      <div className="flex-1 min-w-[180px]">
                        <div className="text-sm font-semibold text-slate-900 break-words">{t.name}</div>
                        <div className="text-xs text-slate-600">{x?.count ? plural(x.count, 'question') : 'No questions yet'} · {has ? `${has} in the topic test` : 'topic test is empty'}</div>
                      </div>
                      <Btn aria-label={`View bank questions of ${t.name}`} disabled={!x?.count} onClick={() => go(m, t, 'view')}><FileQuestion className="w-4 h-4" />View</Btn>
                      {canAdd && <><Btn aria-label={`Add question to ${t.name}`} onClick={() => go(m, t, 'add')}><Plus className="w-4 h-4" />Add</Btn><Btn aria-label={`Bulk upload to ${t.name}`} onClick={() => go(m, t, 'upload')}><Upload className="w-4 h-4" />Bulk upload</Btn></>}
                      <Btn aria-label={`Test of ${t.name}`} disabled={!t.test || (!canEdit && !has)} onClick={() => setBox(t)}>Topic test</Btn>
                    </li>
                  );
                })}
                {!m.topics.length && <li className="pl-10 pr-4 py-3 text-xs text-slate-600">No topics yet</li>}
              </ul>
            )}
          </section>
        );
      })}
      {box && <TopicWindow topic={box} start="test" canEdit={canEdit} onClose={() => { setBox(null); load(); }} />}
    </div>
  );
}
