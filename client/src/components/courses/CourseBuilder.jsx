import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowDown, ArrowUp, BookOpen, ChevronDown, ChevronRight, Clock, Download, Eye, EyeOff, FileQuestion, FileText, Pencil, Play, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import {
  getBuilderCourses, createBuilderCourse, createCoursesFromPortal, getBuilderCourse, importTrainingSyllabus, addBuilderModules, addBuilderTopics,
  updateBuilderItem, deleteBuilderItem, orderBuilderItems
} from '../../services/api';
import { Btn, IconBtn, Loading, Modal, Note, TIME_MODES, Tabs, errOf, field, plural, resolveDurationMin, testTimeLabel, timeStateOf } from './ui';
import TopicWindow from './TopicWindow';
import CourseStudents from './CourseStudents';
import CourseReports from './CourseReports';

// Admin & Management and the trainer dashboards (Head, Manager, Team Lead) → Tests → Courses & Tests: Course → Subject → Topic → PDFs, videos and test, for any course.
// A subject is a "module" in the API.
// A topic's test is made by the server together with the topic (server: routes/courseBuilder.js).
// A trainer sees published courses and assigns them to own students; the server decides who may edit.
const State = ({ on }) => <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${on ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>{on ? 'Published' : 'Draft'}</span>;
const Empty = ({ title, children }) => <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center"><BookOpen className="w-7 h-7 text-slate-400 mx-auto mb-2" /><div className="text-sm font-bold text-slate-800">{title}</div>{children && <p className="text-xs text-slate-600 mt-1">{children}</p>}</div>;
const SearchBox = ({ value, onChange, label }) => (
  <div className="relative max-w-md"><Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" /><input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} className={`${field} !pl-9`} /></div>
);
const PublishBtn = ({ on, name, ...p }) => (
  <IconBtn label={on ? `Hide ${name} from students` : `Show ${name} to students`} {...p} className={on ? '!text-emerald-700' : ''}>{on ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}</IconBtn>
);

export default function CourseBuilder() {
  const [data, setData] = useState(null);
  const [openId, setOpenId] = useState('');
  const [adding, setAdding] = useState(''); // '' | 'new' | 'portal'
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('courses');
  const [error, setError] = useState('');
  const load = useCallback(() => getBuilderCourses().then((d) => { setData(d); setError(''); }).catch((e) => setError(errOf(e))), []);
  useEffect(() => { load(); }, [load]);

  if (openId) return <CourseEditor id={openId} canEdit={data?.canEdit} onBack={() => { setOpenId(''); load(); }} />;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = (data?.courses || []).filter((c) => words.every((w) => `${c.name} ${c.code}`.toLowerCase().includes(w)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-800">Courses &amp; Tests</h2>
          <p className="text-xs text-slate-600 mt-0.5">{data && !data.canEdit ? 'Published courses with their study materials, videos and tests. Allocate a course to your students and see their progress.' : 'Build any course: subjects, topics, and in every topic study materials, videos and a test. Then allocate the course to students.'}</p>
        </div>
        {data?.canEdit && tab === 'courses' && (
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => setAdding('portal')}><Download className="w-4 h-4" />Add portal courses</Btn>
            <Btn tone="main" onClick={() => setAdding('new')}><Plus className="w-4 h-4" />New course</Btn>
          </div>
        )}
      </div>
      <Tabs label="Courses and tests" value={tab} onChange={setTab} list={[['courses', 'Courses', data?.courses.length], ['reports', 'Student progress and reports']]} />
      {tab === 'reports' && <CourseReports />}
      <Note>{error}</Note>
      {!data && !error && <Loading />}
      {data && tab === 'courses' && (
        <>
          {data.courses.length > 6 && <SearchBox value={q} onChange={setQ} label="Search courses" />}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {list.map((c) => (
              <button key={c.id} type="button" onClick={() => setOpenId(c.id)} className="flex flex-col items-stretch justify-start text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-4 cursor-pointer">
                <div className="flex items-start justify-between gap-2"><span className="text-sm font-extrabold text-slate-900 break-words min-w-0">{c.name}</span><State on={c.published} /></div>
                {c.duration && <div className="text-xs text-slate-600 mt-1">{c.duration}</div>}
                <div className="text-xs text-slate-700 mt-2">{plural(c.modules, 'subject')} · {plural(c.topics, 'topic')}</div>
                <div className="text-xs text-slate-600 mt-0.5">{plural(c.pdfs, 'PDF')} · {plural(c.videos, 'video')} · {plural(c.questions, 'question')}</div>
                {c.students !== null && <div className="text-xs font-semibold text-teal-800 mt-1">{plural(c.students, 'student')} allocated</div>}
              </button>
            ))}
          </div>
          {!list.length && <Empty title={data.courses.length ? 'No course matches.' : 'No courses here yet'}>{data.courses.length ? '' : data.canEdit ? 'Add the courses your portal already has, or create a new one.' : 'Courses appear here when the training team publishes them.'}</Empty>}
        </>
      )}
      {adding === 'new' && <CourseForm onClose={() => setAdding('')} onDone={(r) => { setAdding(''); setOpenId(r.id); }} />}
      {adding === 'portal' && <PortalCourses list={data.portalCourses} onClose={() => setAdding('')} onDone={load} />}
    </div>
  );
}

function CourseForm({ course, onClose, onDone }) {
  const [f, setF] = useState({ name: course?.name || '', code: course?.code || '', description: course?.description || '', duration: course?.duration || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { onDone(await (course ? updateBuilderItem('courses', course.id, f) : createBuilderCourse(f))); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={course ? 'Edit course' : 'New course'} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !f.name.trim()} onClick={save}>{busy ? 'Saving…' : course ? 'Save' : 'Create course'}</Btn></>}>
      <Note>{error}</Note>
      <label className="block text-xs font-bold text-slate-700">Course name<input autoFocus value={f.name} maxLength={160} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${field} mt-1`} /></label>
      <label className="block text-xs font-bold text-slate-700">Duration (optional)<input value={f.duration} maxLength={60} placeholder="For example: 45 days" onChange={(e) => setF({ ...f, duration: e.target.value })} className={`${field} mt-1`} /></label>
      <label className="block text-xs font-bold text-slate-700">Short code (optional)<input value={f.code} maxLength={60} onChange={(e) => setF({ ...f, code: e.target.value })} className={`${field} mt-1`} /></label>
      <label className="block text-xs font-bold text-slate-700">Description for students (optional)<textarea rows={3} value={f.description} maxLength={1000} onChange={(e) => setF({ ...f, description: e.target.value })} className={`${field} mt-1`} /></label>
    </Modal>
  );
}

function PortalCourses({ list: given, onClose, onDone }) {
  const [list] = useState(given); // stays the same while the page behind reloads
  const [picked, setPicked] = useState(new Set());
  const [q, setQ] = useState('');
  const [step, setStep] = useState(null); // courses made so far while saving
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const shown = list.filter((c) => `${c.name} ${c.code} ${c.category}`.toLowerCase().includes(q.trim().toLowerCase()));
  const all = shown.length > 0 && shown.every((c) => picked.has(c.code));
  const toggle = (codes, on) => setPicked((p) => { const n = new Set(p); codes.forEach((c) => (on ? n.add(c) : n.delete(c))); return n; });
  const save = async () => {
    const codes = [...picked];
    const made = [];
    setError(''); setStep(0);
    try {
      for (let i = 0; i < codes.length; i += 10) { made.push(...(await createCoursesFromPortal(codes.slice(i, i + 10))).courses); setStep(made.length); }
      setResult(made);
    } catch (e) { setError(`${made.length ? `${plural(made.length, 'course')} added. ` : ''}${errOf(e)}`); }
    setStep(null); onDone();
  };
  const busy = step !== null;
  if (result) {
    const without = result.filter((c) => !c.topics);
    return (
      <Modal title={`${plural(result.length, 'course')} added`} onClose={onClose} footer={<Btn tone="main" onClick={onClose}>Done</Btn>}>
        {result.length > without.length && <Note tone="ok">{`${plural(result.length - without.length, 'course')} filled from the published training syllabus, with a test for every topic.`}</Note>}
        {without.length > 0 && <Note tone="warn">{`No published training syllabus for: ${without.map((c) => c.name).join(', ')}. Add their subjects and topics here.`}</Note>}
        <p className="text-xs text-slate-600">All are drafts. Check them, then publish.</p>
      </Modal>
    );
  }
  return (
    <Modal title="Add portal courses" sub="Courses from your course fee list. Subjects and topics are copied from the published training syllabus when there is one." onClose={onClose} busy={busy}
      footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !picked.size} onClick={save}>{busy ? `Adding… ${step} of ${picked.size}` : `Add ${plural(picked.size, 'course')}`}</Btn></>}>
      <Note>{error}</Note>
      {!list.length ? <p className="text-sm text-slate-600">Every course of the portal is already here.</p> : (
        <>
          <SearchBox value={q} onChange={setQ} label="Search portal courses" />
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={all} onChange={(e) => toggle(shown.map((c) => c.code), e.target.checked)} className="w-4 h-4 accent-teal-700" />Select all ({shown.length})</label>
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {shown.map((c) => <label key={c.code} className="flex items-start gap-2.5 px-3 py-2 text-sm hover:bg-slate-50 cursor-pointer"><input type="checkbox" checked={picked.has(c.code)} onChange={(e) => toggle([c.code], e.target.checked)} className="w-4 h-4 mt-0.5 accent-teal-700" /><span>{c.name}<span className="block text-xs text-slate-600">{c.category}</span></span></label>)}
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- one course
function CourseEditor({ id, canEdit, onBack }) {
  const [c, setC] = useState(null);
  const [open, setOpen] = useState(new Set()); // ids of open subjects
  const had = useRef(0);
  const [box, setBox] = useState(null); // { type, … } the window that is open
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    const d = await getBuilderCourse(id);
    setC(d);
    if (!had.current) setOpen(new Set(d.modules.slice(0, 1).map((m) => m.id))); // the first subject starts open, also when it was just added
    had.current = d.modules.length;
  }, [id]);
  useEffect(() => { load().catch((e) => setError(errOf(e))); }, [load]);

  const run = async (fn, done = '') => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { const r = await fn(); await load(); setMessage(typeof done === 'function' ? done(r) : done); } catch (e) { setError(errOf(e)); }
    setBusy(false);
  };
  const saved = (text = '') => { setBox(null); run(async () => {}, text); };
  const publish = (kind, item) => run(() => updateBuilderItem(kind, item.id, { published: !item.published }));
  // The server says what a delete would remove; nothing goes before that is confirmed
  const remove = async (kind, item) => {
    setError(''); setMessage('');
    try { await deleteBuilderItem(kind, item.id); return; } catch (e) {
      if (!e?.response?.data?.needsConfirm) { setError(errOf(e)); return; }
      if (!window.confirm(errOf(e))) return;
    }
    if (kind !== 'courses') { run(() => deleteBuilderItem(kind, item.id, true), `"${item.name}" deleted.`); return; }
    setBusy(true);
    try { await deleteBuilderItem(kind, item.id, true); onBack(); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  const move = (kind, parentId, list, i, by) => {
    const ids = list.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    run(() => orderBuilderItems(kind, parentId, ids));
  };
  const toggle = (mid) => setOpen((o) => { const n = new Set(o); if (n.has(mid)) n.delete(mid); else n.add(mid); return n; });

  if (!c) return <div className="space-y-3"><Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />All courses</Btn>{error ? <Note>{error}</Note> : <Loading />}</div>;
  const topics = c.modules.flatMap((m) => m.topics);
  const sum = (fn) => topics.reduce((n, t) => n + fn(t), 0);
  const empty = topics.filter((t) => !t.test?.questions).length;
  const allOpen = c.modules.length > 0 && c.modules.every((m) => open.has(m.id));
  const tools = (kind, parentKind, parentId, list, i, item) => canEdit && (
    <>
      <IconBtn label={`Move ${item.name} up`} disabled={busy || i === 0} onClick={() => move(parentKind, parentId, list, i, -1)}><ArrowUp className="w-4 h-4" /></IconBtn>
      <IconBtn label={`Move ${item.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(parentKind, parentId, list, i, 1)}><ArrowDown className="w-4 h-4" /></IconBtn>
      <PublishBtn on={item.published} name={item.name} disabled={busy} onClick={() => publish(kind, item)} />
      <IconBtn label={`Rename ${item.name}`} disabled={busy} onClick={() => setBox({ type: 'rename', kind, item })}><Pencil className="w-4 h-4" /></IconBtn>
      <IconBtn label={`Delete ${item.name}`} disabled={busy} onClick={() => remove(kind, item)} className="hover:!text-rose-700"><Trash2 className="w-4 h-4" /></IconBtn>
    </>
  );
  const link = 'underline underline-offset-2 cursor-pointer disabled:opacity-50';
  return (
    <div className="space-y-4">
      <Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />All courses</Btn>
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-black text-slate-900 break-words">{c.name}</h2><State on={c.published} /></div>
            <p className="text-xs text-slate-600 mt-1">{c.duration ? `${c.duration} · ` : ''}{plural(c.modules.length, 'subject')} · {plural(topics.length, 'topic')} · {plural(sum((t) => t.pdfs), 'PDF')} · {plural(sum((t) => t.videos), 'video')} · {plural(sum((t) => (t.test?.published && t.test.questions ? 1 : 0)), 'open test')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => setBox({ type: 'preview' })}><Eye className="w-4 h-4" />Preview</Btn>
            <Btn onClick={() => setBox({ type: 'students' })}><Users className="w-4 h-4" />Allocate students</Btn>
            {canEdit && <Btn tone={c.published ? 'light' : 'main'} disabled={busy} onClick={() => publish('courses', c)}>{c.published ? 'Unpublish course' : 'Publish course'}</Btn>}
          </div>
        </div>
        {canEdit && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold">
          <button type="button" onClick={() => setBox({ type: 'course' })} className={`text-teal-800 ${link}`}>Edit course details</button>
          <button type="button" disabled={busy} onClick={() => run(() => importTrainingSyllabus(id), (r) => (r.modules || r.topics ? `Added ${plural(r.modules, 'subject')} and ${plural(r.topics, 'topic')} from the training syllabus.` : 'Everything in the training syllabus is already here.'))} className={`text-teal-800 ${link}`}>Copy missing topics from the training syllabus</button>
          <button type="button" disabled={busy} onClick={() => remove('courses', c)} className={`text-rose-700 ${link}`}>Delete course</button>
        </div>}
        {canEdit && empty > 0 && <Note tone="warn">{`${plural(empty, 'test')} without questions. Students see these topics, but a test opens only after you add questions.`}</Note>}
      </div>
      <Note>{error}</Note><Note tone="ok">{message}</Note>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {canEdit && <Btn tone="main" onClick={() => setBox({ type: 'add', kind: 'modules', parentId: id, where: c.name })}><Plus className="w-4 h-4" />Add subjects</Btn>}
        {c.modules.length > 1 && <button type="button" onClick={() => setOpen(new Set(allOpen ? [] : c.modules.map((m) => m.id)))} className={`text-xs font-bold text-teal-800 ${link}`}>{allOpen ? 'Close all subjects' : 'Open all subjects'}</button>}
      </div>
      {!c.modules.length && <Empty title="No subjects yet">{canEdit ? 'Add subjects, then topics under each subject. Every topic gets study materials, videos and its own test.' : ''}</Empty>}

      {c.modules.map((m, i) => {
        const isOpen = open.has(m.id);
        return (
          <section key={m.id} className={`bg-white border rounded-2xl ${isOpen ? 'border-teal-300' : 'border-slate-200'}`}>
            <div className="flex flex-wrap items-center gap-1 px-3 py-2.5">
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(m.id)} className="flex-1 min-w-[120px] flex items-center gap-2 text-left cursor-pointer">
                {isOpen ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
                <span className="min-w-0"><span className={`text-sm font-extrabold break-words ${m.published ? 'text-slate-900' : 'text-slate-500'}`}>{m.name}</span><span className="block text-xs text-slate-600">{plural(m.topics.length, 'topic')}{m.published ? '' : ' · hidden from students'}</span></span>
              </button>
              {tools('modules', 'courses', id, c.modules, i, m)}
            </div>
            {isOpen && (
              <div className="border-t border-slate-100 pb-3">
                <ul className="divide-y divide-slate-100">
                  {m.topics.map((t, k) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-1 pl-9 pr-3 py-2">
                      <div className="flex-1 min-w-[160px]">
                        <div className={`text-sm font-semibold break-words ${t.published ? 'text-slate-900' : 'text-slate-500'}`}>{t.name}</div>
                        <div className="text-xs text-slate-600">{t.published ? '' : 'Topic hidden · '}{t.test?.published ? '' : 'Test hidden · '}{t.test?.questions ? `${testTimeLabel(t.test)} · pass ${t.test.passPct}%` : <><span className="text-amber-800 font-semibold">Test has no questions yet</span>{t.test && t.test.durationMin !== 0 ? ` · ${testTimeLabel(t.test)}` : ''}</>}</div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Btn aria-label={`Study materials of ${t.name}`} onClick={() => setBox({ type: 'topic', topic: t, start: 'pdf' })}><FileText className="w-4 h-4" />{plural(t.pdfs, 'PDF')}</Btn>
                        <Btn aria-label={`Videos of ${t.name}`} onClick={() => setBox({ type: 'topic', topic: t, start: 'video' })}><Play className="w-4 h-4" />{plural(t.videos, 'video')}</Btn>
                        <Btn aria-label={`Test of ${t.name}`} onClick={() => setBox({ type: 'topic', topic: t, start: 'test' })} disabled={!t.test || (!canEdit && !t.test.questions)}><FileQuestion className="w-4 h-4" />{t.test?.questions ? plural(t.test.questions, 'question') : canEdit ? 'Add questions' : 'No questions'}</Btn>
                        {canEdit && t.test && <Btn aria-label={`Set time for ${t.name}`} onClick={() => setBox({ type: 'time', topic: t })}><Clock className="w-4 h-4" />Set time</Btn>}
                        {canEdit && t.test && <Btn aria-label={`Bulk upload questions to ${t.name}`} onClick={() => setBox({ type: 'topic', topic: t, start: 'test', upload: true })}><Upload className="w-4 h-4" />Bulk upload</Btn>}
                      </div>
                      {tools('topics', 'modules', m.id, m.topics, k, t)}
                    </li>
                  ))}
                </ul>
                {canEdit && <div className="pl-9 pr-3 pt-3"><Btn onClick={() => setBox({ type: 'add', kind: 'topics', parentId: m.id, where: m.name })}><Plus className="w-4 h-4" />Add topics</Btn></div>}
              </div>
            )}
          </section>
        );
      })}

      {box?.type === 'add' && <AddNames {...box} onClose={() => setBox(null)} onDone={(r) => { if (box.kind === 'topics') setOpen((o) => new Set(o).add(box.parentId)); saved(`${plural(r.added, box.kind === 'modules' ? 'subject' : 'topic')} added${box.kind === 'topics' ? ', each with its own test' : ''}.${r.existing ? ` ${r.existing} already there.` : ''}`); }} />}
      {box?.type === 'rename' && <Rename {...box} onClose={() => setBox(null)} onDone={() => saved()} />}
      {box?.type === 'course' && <CourseForm course={c} onClose={() => setBox(null)} onDone={() => saved()} />}
      {box?.type === 'preview' && <Preview course={c} onClose={() => setBox(null)} />}
      {box?.type === 'students' && <CourseStudents course={c} onClose={() => setBox(null)} />}
      {box?.type === 'time' && <TestTimeModal topic={box.topic} onClose={() => setBox(null)} onDone={() => saved('Test time updated.')} />}
      {box?.type === 'topic' && <TopicWindow topic={box.topic} start={box.start} upload={box.upload} canEdit={canEdit} onClose={() => (canEdit ? saved() : setBox(null))} />}
    </div>
  );
}

function AddNames({ kind, parentId, where, onClose, onDone }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const n = text.split('\n').filter((x) => x.trim()).length;
  const save = async () => {
    setBusy(true); setError('');
    try { onDone(await (kind === 'modules' ? addBuilderModules : addBuilderTopics)(parentId, text)); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={kind === 'modules' ? 'Add subjects' : 'Add topics'} sub={`In ${where}. One name per line, to add many at once.${kind === 'topics' ? ' Each topic gets its own test, named after it.' : ''}`} onClose={onClose} busy={busy}
      footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !n} onClick={save}>{busy ? 'Adding…' : n > 1 ? `Add ${n}` : 'Add'}</Btn></>}>
      <Note>{error}</Note>
      <textarea autoFocus rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="Names, one per line" className={field} />
    </Modal>
  );
}

function Rename({ kind, item, onClose, onDone }) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e?.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true); setError('');
    try { await updateBuilderItem(kind, item.id, { name }); onDone(); } catch (x) { setError(errOf(x)); setBusy(false); }
  };
  return (
    <Modal title={kind === 'topics' ? 'Rename topic' : 'Rename subject'} sub={kind === 'topics' ? 'Its test is renamed too.' : ''} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !name.trim()} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
      <Note>{error}</Note>
      <form onSubmit={save}><input autoFocus value={name} maxLength={160} onChange={(e) => setName(e.target.value)} aria-label="Name" className={field} /></form>
    </Modal>
  );
}

// The syllabus as a student with this course sees it
function Preview({ course, onClose }) {
  const modules = course.modules.filter((m) => m.published).map((m) => ({ ...m, topics: m.topics.filter((t) => t.published) }));
  return (
    <Modal title={course.name} sub="Preview: what students with this course see" onClose={onClose} wide footer={<Btn tone="main" onClick={onClose}>Close</Btn>}>
      {!course.published && <Note tone="warn">This course is a draft. Students see it only after you publish it.</Note>}
      {course.description && <p className="text-sm text-slate-700 whitespace-pre-line">{course.description}</p>}
      {!modules.length && <p className="text-sm text-slate-600">There is nothing to show in this course yet.</p>}
      {modules.map((m) => (
        <div key={m.id}>
          <h4 className="text-sm font-extrabold text-slate-900">{m.name}</h4>
          <ul className="mt-1 border border-slate-200 rounded-xl divide-y divide-slate-100">
            {m.topics.map((t) => <li key={t.id} className="flex justify-between gap-3 px-3 py-2 text-sm"><span className="break-words min-w-0">{t.name}</span><span className="text-xs text-slate-600 shrink-0">{[t.pdfs ? plural(t.pdfs, 'PDF') : '', t.videos ? plural(t.videos, 'video') : '', t.test?.published && t.test.questions ? `Test: ${plural(t.test.questions, 'question')}, ${testTimeLabel(t.test)}` : 'Test not open yet'].filter(Boolean).join(' · ')}</span></li>)}
            {!m.topics.length && <li className="px-3 py-2 text-xs text-slate-600">No topics</li>}
          </ul>
        </div>
      ))}
    </Modal>
  );
}

function TestTimeModal({ topic, onClose, onDone }) {
  const [f, setF] = useState(() => timeStateOf(topic.test?.durationMin || 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    const durationMin = resolveDurationMin(f.timeMode, f.durationMin);
    if (durationMin === null) { setError('Enter a time between 1 and 300 minutes.'); return; }
    setBusy(true); setError('');
    try { await updateBuilderItem('tests', topic.test.id, { durationMin }); onDone(); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={`Set test time · ${topic.name}`} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
      <Note>{error}</Note>
      <div className="space-y-2">
        {TIME_MODES.map(([k, label]) => (
          <label key={k} className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer text-sm font-semibold ${f.timeMode === k ? 'border-teal-600 bg-teal-50/50 text-slate-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
            <input type="radio" name="timeMode" value={k} checked={f.timeMode === k} onChange={() => setF({ ...f, timeMode: k })} className="w-4 h-4 accent-teal-700" />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {f.timeMode === 'custom' && (
        <label className="block text-xs font-bold text-slate-700">Minutes (1 to 300)
          <input type="number" autoFocus min="1" max="300" value={f.durationMin} placeholder="For example: 30" onChange={(e) => setF({ ...f, durationMin: e.target.value })} className={`${field} mt-1 !w-40`} />
        </label>
      )}
    </Modal>
  );
}
