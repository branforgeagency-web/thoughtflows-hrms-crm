import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowDown, ArrowUp, BookOpen, ChevronDown, ChevronRight, Clock, Copy, Download, Eye, EyeOff, FileQuestion, FileText, FolderInput, Package, Pencil, Play, Plus, Search, Trash2, Upload, Users, X } from 'lucide-react';
import {
  getBuilderCourses, createBuilderCourse, createCoursesFromPortal, getBuilderCourse, importTrainingSyllabus, addBuilderModules, addBuilderTopics,
  updateBuilderItem, deleteBuilderItem, orderBuilderItems, duplicateBuilderItem, saveCoursePackage, deleteCoursePackage, moveCoursesToPackage
} from '../../services/api';
import { Btn, IconBtn, Loading, Modal, Note, TIME_MODES, Tabs, errOf, field, plural, resolveDurationMin, testTimeLabel, timeStateOf } from './ui';
import TopicWindow from './TopicWindow';
import CourseStudents from './CourseStudents';
import CourseReports from './CourseReports';

// Admin & Management and the trainer dashboards (Head, Manager, Team Lead) → Tests → Courses & Tests: Package → Course → Subject → Topic → PDFs, videos and test, for any course.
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

const NO_PACKAGE = 'none'; // courses made before packages
export default function CourseBuilder() {
  const [data, setData] = useState(null);
  const [packId, setPackId] = useState(''); // open package
  const [openId, setOpenId] = useState(''); // open course
  const [box, setBox] = useState(''); // '' | 'package' | 'editPackage' | 'new' | 'portal' | 'move'
  const [editing, setEditing] = useState(null); // package edited from its card
  const [copying, setCopying] = useState(null); // course being duplicated
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('courses');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(() => getBuilderCourses().then((d) => { setData(d); setError(''); }).catch((e) => setError(errOf(e))), []);
  useEffect(() => { load(); }, [load]);

  const packs = data?.packages || [];
  const loose = (data?.courses || []).filter((c) => !c.packageId);
  const pack = packId === NO_PACKAGE ? { id: NO_PACKAGE, name: 'Not in a package' } : packs.find((p) => p.id === packId);
  const inside = (id) => (id === NO_PACKAGE ? loose : (data?.courses || []).filter((c) => c.packageId === id));
  const canEdit = Boolean(data?.canEdit);
  const enter = (id) => { setPackId(id); setQ(''); setError(''); setMessage(''); };
  const done = (text) => { setBox(''); setMessage(text); load(); };

  if (openId) return <CourseEditor feeCourses={data?.feeCourses || []} id={openId} canEdit={canEdit} packs={packs} courses={data?.courses || []} packId={pack && pack.id !== NO_PACKAGE ? pack.id : ''} backTo={pack?.name || 'All packages'} onBack={() => { setOpenId(''); load(); }} />;

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text) => words.every((w) => text.toLowerCase().includes(w));
  const label = (c) => `${c.name} ${c.code}`;

  if (pack) {
    const own = inside(pack.id);
    const list = own.filter((c) => hit(label(c)));
    const real = pack.id !== NO_PACKAGE;
    const others = data.courses.filter((c) => c.packageId !== pack.id);
    const removePack = async () => {
      if (!window.confirm(`Delete the package "${pack.name}"?`)) return;
      try { await deleteCoursePackage(pack.id); enter(''); setMessage(`"${pack.name}" deleted.`); load(); } catch (e) { setError(errOf(e)); }
    };
    return (
      <div className="space-y-4">
        <Btn onClick={() => enter('')}><ArrowLeft className="w-4 h-4" />All packages</Btn>
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-slate-900 break-words">{pack.name}</h2>
            {real ? pack.description && <p className="text-xs text-slate-600 mt-1 whitespace-pre-line">{pack.description}</p> : <p className="text-xs text-slate-600 mt-1">These courses were made before packages. Click Edit name to make this a package with all of them, or open another package and use &ldquo;Move courses here&rdquo;. Students keep them as they are.</p>}
            <p className="text-xs text-slate-600 mt-1">{plural(own.length, 'course')}</p>
            {canEdit && <div className="flex flex-wrap gap-2 mt-3">
              <Btn onClick={() => setBox('editPackage')}><Pencil className="w-4 h-4" />Edit name</Btn>
              {real && !own.length && <Btn tone="danger" onClick={removePack}><Trash2 className="w-4 h-4" />Delete package</Btn>}
            </div>}
          </div>
          {canEdit && real && (
            <div className="flex flex-wrap gap-2">
              {others.length > 0 && <Btn onClick={() => setBox('move')}><FolderInput className="w-4 h-4" />Move courses here</Btn>}
              <Btn onClick={() => setBox('portal')}><Download className="w-4 h-4" />Add portal courses</Btn>
              <Btn tone="main" onClick={() => setBox('new')}><Plus className="w-4 h-4" />New course</Btn>
            </div>
          )}
        </div>
        <Note>{error}</Note><Note tone="ok">{message}</Note>
        {own.length > 6 && <SearchBox value={q} onChange={setQ} label="Search courses" />}
        <CourseCards list={list} onOpen={(id) => { setMessage(''); setOpenId(id); }} onCopy={canEdit ? setCopying : null} />
        {copying && <Duplicate kind="courses" item={copying} packs={packs} packId={real ? pack.id : ''} onClose={() => setCopying(null)} onDone={(text) => { setCopying(null); done(text); }} />}
        {!list.length && <Empty title={own.length ? 'No course matches.' : 'No courses in this package yet'}>{!own.length && canEdit && real ? 'Create a course such as CCS here, then add its subjects, topics and tests.' : ''}</Empty>}
        {box === 'new' && <CourseForm feeCourses={data.feeCourses} packageId={pack.id} packageName={pack.name} onClose={() => setBox('')} onDone={(r) => { setBox(''); setMessage(''); setOpenId(r.id); }} />}
        {box === 'portal' && <PortalCourses packageId={pack.id} packageName={pack.name} list={data.portalCourses} onClose={() => setBox('')} onDone={load} />}
        {box === 'move' && <MoveCourses pack={pack} courses={others} packs={packs} onClose={() => setBox('')} onDone={(r) => done(`${plural(r.moved, 'course')} moved to ${pack.name}.`)} />}
        {box === 'editPackage' && <PackageForm pack={pack} onClose={() => setBox('')} onDone={async (r) => { setBox(''); await load(); if (r.id) enter(r.id); setMessage('Package saved.'); }} />}
      </div>
    );
  }

  // A search also finds a package by the courses inside it
  const shown = [...packs, ...(loose.length ? [{ id: NO_PACKAGE, name: 'Not in a package' }] : [])].filter((p) => hit(`${p.name} ${inside(p.id).map(label).join(' ')}`));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-800">Courses &amp; Tests</h2>
          <p className="text-xs text-slate-600 mt-0.5">{data && !canEdit ? 'Published courses with their study materials, videos and tests. Students get them automatically by the fee they paid. Open a course to see their progress.' : 'First create a package. Inside it create the courses, such as CCS, and in each course its subjects, topics and tests.'}</p>
        </div>
        {canEdit && tab === 'courses' && <Btn tone="main" onClick={() => setBox('package')}><Plus className="w-4 h-4" />New package</Btn>}
      </div>
      <Tabs label="Courses and tests" value={tab} onChange={setTab} list={[['courses', 'Packages', data ? packs.length : undefined], ['reports', 'Student progress and reports']]} />
      {tab === 'reports' && <CourseReports />}
      <Note>{error}</Note>
      {!data && !error && <Loading />}
      {data && tab === 'courses' && (
        <>
          <Note tone="ok">{message}</Note>
          {data.courses.length > 6 && <SearchBox value={q} onChange={setQ} label="Search packages and courses" />}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {shown.map((p) => {
              const own = inside(p.id);
              const live = own.filter((c) => c.published).length;
              return (
                <div key={p.id} className="relative flex">
                <button type="button" onClick={() => enter(p.id)} className={`flex-1 min-w-0 flex flex-col items-stretch justify-start text-left border hover:border-teal-600 rounded-2xl p-4 cursor-pointer ${p.id === NO_PACKAGE ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
                  <span className={`flex items-start gap-2 ${canEdit ? 'pr-28 min-h-8' : ''}`}><Package className="w-5 h-5 text-teal-700 shrink-0" /><span className="text-sm font-extrabold text-slate-900 break-words min-w-0">{p.name}</span></span>
                  {p.description && <span className="text-xs text-slate-600 mt-1 line-clamp-2">{p.description}</span>}
                  <span className="text-xs text-slate-700 mt-2">{plural(own.length, 'course')}{canEdit && own.length ? ` · ${live} published` : ''}</span>
                  {own.length > 0 && <span className="text-xs text-slate-600 mt-0.5 break-words">{own.slice(0, 4).map((c) => c.name).join(', ')}{own.length > 4 ? ` and ${own.length - 4} more` : ''}</span>}
                </button>
                {canEdit && <Btn aria-label={`Edit name of ${p.name}`} onClick={() => setEditing(p)} className="absolute top-3 right-3 !px-2.5 !py-1.5"><Pencil className="w-3.5 h-3.5" />Edit name</Btn>}
                </div>
              );
            })}
          </div>
          {!shown.length && <Empty title={words.length ? 'Nothing matches.' : 'No packages yet'}>{words.length ? '' : canEdit ? 'Create a package, for example Inpatient. Then create its courses inside it.' : 'Courses appear here when the training team publishes them.'}</Empty>}
        </>
      )}
      {editing && <PackageForm pack={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); done('Package saved.'); }} />}
      {box === 'package' && <PackageForm onClose={() => setBox('')} onDone={async (r) => { setBox(''); await load(); enter(r.id); }} />}
    </div>
  );
}

const CourseCards = ({ list, onOpen, onCopy }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
    {list.map((c) => (
      <div key={c.id} className="relative flex">
      <button type="button" onClick={() => onOpen(c.id)} className="flex-1 min-w-0 flex flex-col items-stretch justify-start text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-4 cursor-pointer">
        <div className="flex items-start justify-between gap-2"><span className="text-sm font-extrabold text-slate-900 break-words min-w-0">{c.name}</span><State on={c.published} /></div>
        {c.duration && <div className="text-xs text-slate-600 mt-1">{c.duration}</div>}
        <div className="text-xs text-slate-700 mt-2">{plural(c.modules, 'subject')} · {plural(c.topics, 'topic')}</div>
        <div className="text-xs text-slate-600 mt-0.5">{plural(c.pdfs, 'PDF')} · {plural(c.videos, 'video')} · {plural(c.questions, 'question')}</div>
        {c.students !== null && <div className="text-xs font-semibold text-teal-800 mt-1">{plural(c.students, 'student')}</div>}
      </button>
      {onCopy && <IconBtn label={`Duplicate ${c.name}`} onClick={() => onCopy(c)} className="absolute bottom-3 right-3"><Copy className="w-4 h-4" /></IconBtn>}
      </div>
    ))}
  </div>
);

// A copy of a course, subject or topic, placed where it is needed
const COPY_WORDS = { courses: 'course', modules: 'subject', topics: 'topic' };
function Duplicate({ kind, item, packs, packId, courses = [], courseId, moduleId, onClose, onDone }) {
  const [typed, setTyped] = useState(null); // null = the suggested name
  const [to, setTo] = useState({ pack: packId || '', course: courseId || '', module: moduleId || '' });
  const [subjects, setSubjects] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (kind !== 'topics' || !to.course) return undefined;
    let on = true;
    setSubjects(null);
    getBuilderCourse(to.course).then((c) => { if (on) setSubjects(c.modules); }).catch((e) => { if (on) setError(errOf(e)); });
    return () => { on = false; };
  }, [kind, to.course]);
  const word = COPY_WORDS[kind];
  const target = kind === 'courses' ? to.pack : kind === 'modules' ? to.course : to.module;
  // The same name is free in another course or subject; a course name can be used only once
  const same = kind === 'courses' || target === (kind === 'modules' ? courseId : moduleId);
  const name = typed ?? (same ? `${item.name} (copy)` : item.name);
  const where = kind === 'courses' ? packs.find((p) => p.id === to.pack)?.name : [courses.find((c) => c.id === to.course)?.name, kind === 'topics' && subjects?.find((m) => m.id === to.module)?.name].filter(Boolean).join(', ');
  const save = async () => {
    setBusy(true); setError('');
    try {
      const r = await duplicateBuilderItem(kind, item.id, { name, to: target });
      onDone(`"${name.trim()}" created in ${where}.${kind === 'courses' ? ' It is a draft without students. Publish it when it is ready.' : r.hidden ? ' It is hidden from students until you show it.' : ''}`);
    } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  const select = (label, value, list, onChange) => <label className="block text-xs font-bold text-slate-700">{label}<select value={value} onChange={(e) => onChange(e.target.value)} className={`${field} mt-1`}><option value="">Choose</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>;
  return (
    <Modal title={`Duplicate ${word}: ${item.name}`} sub="Copies everything inside: topics, tests with questions, PDFs and videos. Students and results are not copied." onClose={onClose} busy={busy}
      footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !name.trim() || !target} onClick={save}>{busy ? 'Copying…' : 'Duplicate'}</Btn></>}>
      <Note>{error}</Note>
      {kind === 'courses' ? select('Put the copy in package', to.pack, packs, (v) => setTo({ ...to, pack: v }))
        : select('Put the copy in course', to.course, courses, (v) => setTo({ ...to, course: v, module: '' }))}
      {kind === 'courses' && !packs.length && <Note tone="warn">Create a package first.</Note>}
      {kind === 'topics' && to.course && (subjects ? select('Subject', to.module, subjects, (v) => setTo({ ...to, module: v })) : <p className="text-xs text-slate-600">Loading subjects…</p>)}
      <label className="block text-xs font-bold text-slate-700">Name of the copy<input value={name} maxLength={160} onChange={(e) => setTyped(e.target.value)} className={`${field} mt-1`} /></label>
    </Modal>
  );
}

function PackageForm({ pack, onClose, onDone }) {
  const loose = pack?.id === NO_PACKAGE; // naming it makes a real package of its courses
  const [f, setF] = useState({ name: loose ? '' : pack?.name || '', description: pack?.description || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { await onDone(await (loose ? saveCoursePackage('', { ...f, adopt: true }) : saveCoursePackage(pack?.id, f))); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={pack ? 'Edit package name' : 'New package'} sub={loose ? 'It becomes a package with all the courses in it now.' : pack ? '' : 'The courses are created inside the package.'} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !f.name.trim()} onClick={save}>{busy ? 'Saving…' : pack ? 'Save' : 'Create package'}</Btn></>}>
      <Note>{error}</Note>
      <label className="block text-xs font-bold text-slate-700">Package name<input autoFocus value={f.name} maxLength={100} placeholder="For example: Inpatient" onChange={(e) => setF({ ...f, name: e.target.value })} className={`${field} mt-1`} /></label>
      <label className="block text-xs font-bold text-slate-700">Description (optional)<textarea rows={2} value={f.description} maxLength={500} onChange={(e) => setF({ ...f, description: e.target.value })} className={`${field} mt-1`} /></label>
    </Modal>
  );
}

function MoveCourses({ pack, courses, packs, onClose, onDone }) {
  const [picked, setPicked] = useState(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const where = (c) => packs.find((p) => p.id === c.packageId)?.name;
  // Those without a package first
  const list = [...courses].sort((a, b) => Number(Boolean(a.packageId)) - Number(Boolean(b.packageId))).filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(q.trim().toLowerCase()));
  const save = async () => {
    setBusy(true); setError('');
    try { onDone(await moveCoursesToPackage(pack.id, [...picked])); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={`Move courses to ${pack.name}`} sub="Subjects, tests, students and results move along with the course." onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !picked.size} onClick={save}>{busy ? 'Moving…' : `Move ${plural(picked.size, 'course')}`}</Btn></>}>
      <Note>{error}</Note>
      {courses.length > 6 && <SearchBox value={q} onChange={setQ} label="Search courses" />}
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto">
        {list.map((c) => <label key={c.id} className="flex items-start gap-2.5 px-3 py-2 text-sm hover:bg-slate-50 cursor-pointer"><input type="checkbox" checked={picked.has(c.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} className="w-4 h-4 mt-0.5 accent-teal-700" /><span>{c.name}<span className="block text-xs text-slate-600">{where(c) ? `Now in ${where(c)}` : 'Not in a package'}</span></span></label>)}
        {!list.length && <p className="px-3 py-4 text-sm text-slate-600">No course matches.</p>}
      </div>
    </Modal>
  );
}

function CourseForm({ feeCourses = [], course, packageId, packageName, onClose, onDone }) {
  const [f, setF] = useState({ name: course?.name || '', code: course?.code || '', description: course?.description || '', duration: course?.duration || '', forCourses: course?.forCourses || [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { onDone(await (course ? updateBuilderItem('courses', course.id, f) : createBuilderCourse({ ...f, packageId }))); } catch (e) { setError(errOf(e)); setBusy(false); }
  };
  return (
    <Modal title={course ? 'Edit course' : 'New course'} sub={course ? '' : `In the package ${packageName}`} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !f.name.trim()} onClick={save}>{busy ? 'Saving…' : course ? 'Save' : 'Create course'}</Btn></>}>
      <Note>{error}</Note>
      <label className="block text-xs font-bold text-slate-700">Course name<input autoFocus value={f.name} maxLength={160} placeholder="For example: CCS" onChange={(e) => setF({ ...f, name: e.target.value })} className={`${field} mt-1`} /></label>
      <label className="block text-xs font-bold text-slate-700">Duration (optional)<input value={f.duration} maxLength={60} placeholder="For example: 45 days" onChange={(e) => setF({ ...f, duration: e.target.value })} className={`${field} mt-1`} /></label>
      <label className="block text-xs font-bold text-slate-700">Short code (optional)<input value={f.code} maxLength={60} onChange={(e) => setF({ ...f, code: e.target.value })} className={`${field} mt-1`} /></label>
      <div className="text-xs font-bold text-slate-700">Students who get it by their fees
        <p className="font-normal text-slate-600 mt-0.5">{f.forCourses.length ? 'Students admitted to these courses:' : 'Students admitted to the course with this same name. Choose the courses here when the name is different.'}</p>
        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
          {f.forCourses.map((x) => <span key={x} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-900">{x}<button type="button" aria-label={`Remove ${x}`} onClick={() => setF({ ...f, forCourses: f.forCourses.filter((y) => y !== x) })} className="p-0.5 rounded hover:bg-teal-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button></span>)}
          <select value="" aria-label="Add an admitted course" onChange={(e) => e.target.value && setF({ ...f, forCourses: [...f.forCourses, e.target.value] })} className={`${field} !w-auto max-w-full`}><option value="">Add a course</option>{feeCourses.filter((x) => !f.forCourses.includes(x.code)).map((x) => <option key={x.code} value={x.code}>{x.code}</option>)}</select>
        </div>
      </div>
      <label className="block text-xs font-bold text-slate-700">Description for students (optional)<textarea rows={3} value={f.description} maxLength={1000} onChange={(e) => setF({ ...f, description: e.target.value })} className={`${field} mt-1`} /></label>
    </Modal>
  );
}

function PortalCourses({ packageId, packageName, list: given, onClose, onDone }) {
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
      for (let i = 0; i < codes.length; i += 10) { made.push(...(await createCoursesFromPortal(packageId, codes.slice(i, i + 10))).courses); setStep(made.length); }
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
    <Modal title={`Add portal courses to ${packageName}`} sub="Courses from your course fee list. Subjects and topics are copied from the published training syllabus when there is one." onClose={onClose} busy={busy}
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
function CourseEditor({ feeCourses, id, canEdit, packs, courses, packId, backTo, onBack }) {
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

  if (!c) return <div className="space-y-3"><Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />{backTo}</Btn>{error ? <Note>{error}</Note> : <Loading />}</div>;
  const topics = c.modules.flatMap((m) => m.topics);
  const sum = (fn) => topics.reduce((n, t) => n + fn(t), 0);
  const empty = topics.filter((t) => !t.test?.questions).length;
  const allOpen = c.modules.length > 0 && c.modules.every((m) => open.has(m.id));
  const tools = (kind, parentKind, parentId, list, i, item) => canEdit && (
    <>
      <IconBtn label={`Move ${item.name} up`} disabled={busy || i === 0} onClick={() => move(parentKind, parentId, list, i, -1)}><ArrowUp className="w-4 h-4" /></IconBtn>
      <IconBtn label={`Move ${item.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(parentKind, parentId, list, i, 1)}><ArrowDown className="w-4 h-4" /></IconBtn>
      <PublishBtn on={item.published} name={item.name} disabled={busy} onClick={() => publish(kind, item)} />
      <IconBtn label={`Edit ${item.name}`} disabled={busy} onClick={() => setBox({ type: 'rename', kind, item })}><Pencil className="w-4 h-4" /></IconBtn>
      <IconBtn label={`Duplicate ${item.name}`} disabled={busy} onClick={() => setBox({ type: 'copy', kind, item, moduleId: kind === 'topics' ? parentId : '' })}><Copy className="w-4 h-4" /></IconBtn>
      <IconBtn label={`Delete ${item.name}`} disabled={busy} onClick={() => remove(kind, item)} className="hover:!text-rose-700"><Trash2 className="w-4 h-4" /></IconBtn>
    </>
  );
  const link = 'underline underline-offset-2 cursor-pointer disabled:opacity-50';
  return (
    <div className="space-y-4">
      <Btn onClick={onBack}><ArrowLeft className="w-4 h-4" />{backTo}</Btn>
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-black text-slate-900 break-words">{c.name}</h2><State on={c.published} /></div>
            <p className="text-xs text-slate-600 mt-1">{c.duration ? `${c.duration} · ` : ''}{plural(c.modules.length, 'subject')} · {plural(topics.length, 'topic')} · {plural(sum((t) => t.pdfs), 'PDF')} · {plural(sum((t) => t.videos), 'video')} · {plural(sum((t) => (t.test?.published && t.test.questions ? 1 : 0)), 'open test')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => setBox({ type: 'preview' })}><Eye className="w-4 h-4" />Preview</Btn>
            <Btn onClick={() => setBox({ type: 'students' })}><Users className="w-4 h-4" />Students</Btn>
            {canEdit && <Btn tone={c.published ? 'light' : 'main'} disabled={busy} onClick={() => publish('courses', c)}>{c.published ? 'Unpublish course' : 'Publish course'}</Btn>}
          </div>
        </div>
        {canEdit && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold">
          <button type="button" onClick={() => setBox({ type: 'course' })} className={`text-teal-800 ${link}`}>Edit course details</button>
          <button type="button" onClick={() => setBox({ type: 'copy', kind: 'courses', item: c })} className={`text-teal-800 ${link}`}>Duplicate course</button>
          <button type="button" disabled={busy} onClick={() => run(() => importTrainingSyllabus(id), (r) => (r.modules || r.topics ? `Added ${plural(r.modules, 'subject')} and ${plural(r.topics, 'topic')} from the training syllabus.` : 'Everything in the training syllabus is already here.'))} className={`text-teal-800 ${link}`}>Copy missing topics from the training syllabus</button>
          <button type="button" disabled={busy} onClick={() => remove('courses', c)} className={`text-rose-700 ${link}`}>Delete course</button>
        </div>}
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">{c.feeOn ? <><b>Opens by the fee paid.</b> {c.folders.map((x) => `${x.label} ${x.need}%`).join(' · ')}. Topics outside these folders open at 100%.</> : <><b>No exam folders yet.</b> This course is given automatically only when the fee is fully paid. Add topics named Class Practice, Assessment Level 1 and so on to open it in steps.</>} Given to students of: {c.givenTo.join(', ')}.</div>
        {!c.published && <Note tone="warn">Students cannot see this course yet: it is a draft. Click Publish course.</Note>}
        {c.audience && (c.audience.students ? (
          <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700"><b>{plural(c.audience.students, 'student')} of this course:</b> {[`${c.audience.open} ${c.published ? 'can open it now' : 'can open it once it is published'}`, c.audience.less ? `${c.audience.less} paid less than ${c.feeMin}%, they see it locked` : '', c.audience.noFee ? `${c.audience.noFee} have no course fee entered, so it stays locked. Enter their course fee in the fee desk` : ''].filter(Boolean).join(' · ')}.</div>
        ) : <Note tone="warn">{`No student matches this course (looked for: ${c.givenTo.join(', ')}). ${canEdit ? 'Click Edit course details and choose the admitted courses it is for.' : 'Ask the training head to choose the admitted courses it is for.'}`}</Note>)}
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
                        <div className="text-xs text-slate-600">{c.feeOn && <><b className={t.folderName ? 'text-teal-800' : 'text-amber-800'}>{t.folderName || 'No exam folder'}, from {t.opensAt}%</b> · </>}{t.published ? '' : 'Topic hidden · '}{t.test?.published ? '' : 'Test hidden · '}{t.test?.questions ? `${testTimeLabel(t.test)} · pass ${t.test.passPct}%` : <><span className="text-amber-800 font-semibold">Test has no questions yet</span>{t.test && t.test.durationMin !== 0 ? ` · ${testTimeLabel(t.test)}` : ''}</>}</div>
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
                {canEdit && <div className="pl-9 pr-3 pt-3 flex flex-wrap gap-2"><Btn onClick={() => setBox({ type: 'add', kind: 'topics', parentId: m.id, where: m.name })}><Plus className="w-4 h-4" />Add topics</Btn>{c.folders.some((x) => !m.topics.some((t) => t.folderName === x.label)) && <Btn disabled={busy} onClick={() => run(() => addBuilderTopics(m.id, c.folders.filter((x) => !m.topics.some((t) => t.folderName === x.label)).map((x) => x.label).join('\n')), (r) => `${plural(r.added, 'exam folder')} added to ${m.name}.`)}><Plus className="w-4 h-4" />Add exam folders</Btn>}</div>}
              </div>
            )}
          </section>
        );
      })}

      {box?.type === 'add' && <AddNames {...box} onClose={() => setBox(null)} onDone={(r) => { if (box.kind === 'topics') setOpen((o) => new Set(o).add(box.parentId)); saved(`${plural(r.added, box.kind === 'modules' ? 'subject' : 'topic')} added${box.kind === 'topics' ? ', each with its own test' : ''}.${r.existing ? ` ${r.existing} already there.` : ''}`); }} />}
      {box?.type === 'rename' && <Rename folders={c.folders} {...box} onClose={() => setBox(null)} onDone={() => saved()} />}
      {box?.type === 'copy' && <Duplicate kind={box.kind} item={box.item} packs={packs} packId={packId} courses={courses} courseId={id} moduleId={box.moduleId} onClose={() => setBox(null)} onDone={saved} />}
      {box?.type === 'course' && <CourseForm feeCourses={feeCourses} course={c} onClose={() => setBox(null)} onDone={() => saved()} />}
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

function Rename({ folders = [], kind, item, onClose, onDone }) {
  const [name, setName] = useState(item.name);
  const [folder, setFolder] = useState(item.folder || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e?.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true); setError('');
    try { await updateBuilderItem(kind, item.id, { name, folder }); onDone(); } catch (x) { setError(errOf(x)); setBusy(false); }
  };
  return (
    <Modal title={kind === 'topics' ? 'Edit topic' : 'Edit subject'} sub={kind === 'topics' ? 'Its test is renamed too.' : ''} onClose={onClose} busy={busy} footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn tone="main" disabled={busy || !name.trim()} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
      <Note>{error}</Note>
      <form onSubmit={save}><input autoFocus value={name} maxLength={160} onChange={(e) => setName(e.target.value)} aria-label="Name" className={field} /></form>
      <label className="block text-xs font-bold text-slate-700">Exam folder<select value={folder} onChange={(e) => setFolder(e.target.value)} className={`${field} mt-1`}><option value="">By its name</option>{folders.map((x) => <option key={x.key} value={x.key}>{x.label} (opens at {x.need}% of the fee)</option>)}</select></label>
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
