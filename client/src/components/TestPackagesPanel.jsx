import React, { useEffect, useMemo, useState } from 'react';
import {
  Package, Plus, Pencil, Trash2, X, Loader2, AlertCircle, CheckCircle2, ArrowLeft, Search,
  Download, UserPlus, MinusCircle, Eye, EyeOff, FileQuestion, ChevronRight, Lock
} from 'lucide-react';
import {
  getTestPackages, createTestPackage, updateTestPackage, deleteTestPackage, getTestPackageStudents, assignTestPackage, updateTestSeries
} from '../services/api';

// Test Series → Packages. A package holds the tests of a course (or of several).
// Students enrolled in a Published package see its tests in their portal; a test that
// is in no published package is not visible to any student.
//   cards → one package (Tests / Students) · Add / Edit: courses on the left, their tests on the right
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const fmtDate = (d) => { if (!d) return '—'; const x = new Date(d); return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function downloadCsv(name, header, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// #009688 / #00695c are turned into the dashboard's blue by styles/trainerTheme.css
const primaryBtn = 'inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-sm font-bold disabled:opacity-50 cursor-pointer';
const plainBtn = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-bold disabled:opacity-50 cursor-pointer';
const field = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-[#00897b]';
const th = 'px-4 py-3 text-left text-xs font-bold text-slate-600 whitespace-nowrap';
const td = 'px-4 py-3 text-[13px] text-slate-700 align-middle';
const CARDS = 12;

const StatusPill = ({ on }) => (
  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${on ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
    <span className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-emerald-600' : 'bg-slate-400'}`} />{on ? 'Published' : 'Unpublished'}
  </span>
);
const Segments = ({ value, onChange, items, label }) => (
  <div role="group" aria-label={label} className="inline-flex p-1 rounded-xl bg-slate-200/60">
    {items.map(([k, l, n]) => (
      <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${value === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{l} <span className="font-semibold text-slate-500">{n}</span></button>
    ))}
  </div>
);
const notReadyText = (t) => (!t.questionCount ? 'No questions yet' : t.status !== 'Active' ? 'Inactive test' : 'Course is a draft');

export default function TestPackagesPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState(null); // { initial? }
  const [open, setOpen] = useState(null); // { id, tab: 'tests' | 'students' }
  const [q, setQ] = useState('');
  const [course, setCourse] = useState('');
  const [status, setStatus] = useState('all');
  const [limit, setLimit] = useState(CARDS);
  const [showLoose, setShowLoose] = useState(false);

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const load = async () => {
    try { setData(await getTestPackages()); setError(''); } catch (e) { setError(errOf(e)); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { setLimit(CARDS); }, [q, course, status]);

  const canManage = Boolean(data?.canManage);
  const all = data?.packages || [];
  const testById = useMemo(() => Object.fromEntries((data?.tests || []).map((t) => [t.id, t])), [data]);
  const needle = q.trim().toLowerCase();
  const matching = all.filter((p) => (!course || p.courses.some((c) => c.id === course))
    && (!needle || `${p.name} ${p.courses.map((c) => c.name).join(' ')}`.toLowerCase().includes(needle)));
  const inStatus = (s) => matching.filter((p) => s === 'all' || (p.status === 'Active') === (s === 'on'));
  const packages = inStatus(status);
  const usedCourses = (data?.courses || []).filter((c) => all.some((p) => p.courses.some((x) => x.id === c.id)));
  const loose = data?.notInPackage || [];

  const act = async (fn, msg) => {
    try { await fn(); flash(msg); await load(); return true; } catch (e) { setError(errOf(e)); return false; }
  };
  const remove = async (p) => {
    if (!window.confirm(`Delete package "${p.name}"? ${many(p.studentCount, 'enrolled student')} will no longer see its tests. The tests and the results already taken are kept.`)) return;
    if (await act(() => deleteTestPackage(p.id), 'Package deleted')) setOpen(null);
  };
  const toggle = (p) => act(() => updateTestPackage(p.id, { status: p.status === 'Active' ? 'Inactive' : 'Active' }),
    p.status === 'Active' ? 'Package unpublished. Its students no longer see it' : '✓ Package published');
  const publishCourse = (c) => {
    if (!window.confirm(`Publish the course "${c.name}"? Its active tests become visible to students enrolled in a published package.`)) return;
    act(() => updateTestSeries(c.id, { status: 'Published' }), `✓ ${c.name} published`);
  };

  const current = open && all.find((p) => p.id === open.id);
  const alert = error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex gap-2"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}</div>;
  // Rendered last, so opening them does not move the page
  const overlays = (
    <>
      {toast && <div role="status" className="fixed bottom-5 right-5 z-[60] p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg">{toast}</div>}
      {form && (
        <PackageForm initial={form.initial} courses={data?.courses || []} tests={data?.tests || []}
          onClose={() => setForm(null)}
          onSaved={async (msg, id) => { setForm(null); flash(msg); await load(); if (id) setOpen({ id, tab: 'students' }); }} />
      )}
    </>
  );

  if (current) {
    const tests = current.testIds.map((id) => testById[id]).filter(Boolean);
    return (
      <div className="space-y-5 text-slate-900">
        {alert}
        <button type="button" onClick={() => setOpen(null)} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"><ArrowLeft className="w-4 h-4" />All packages</button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5"><h2 className="text-xl font-extrabold">{current.name}</h2><StatusPill on={current.status === 'Active'} /></div>
            <p className="text-sm text-slate-600 mt-1">{current.courses.map((c) => c.name).join(', ')} · Added {current.createdBy ? `by ${current.createdBy} ` : ''}on {fmtDate(current.createdAt)}</p>
            {current.description && <p className="text-sm text-slate-600 mt-1">{current.description}</p>}
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setForm({ initial: current })} className={plainBtn}><Pencil className="w-4 h-4" />Edit</button>
              <button type="button" onClick={() => toggle(current)} className={plainBtn}>{current.status === 'Active' ? <><EyeOff className="w-4 h-4" />Unpublish</> : <><Eye className="w-4 h-4" />Publish</>}</button>
              <button type="button" onClick={() => remove(current)} aria-label="Delete package" title="Delete package" className={`${plainBtn} !text-rose-600 hover:bg-rose-50`}><Trash2 className="w-4 h-4" /></button>
            </div>
          )}
        </div>
        <Segments label="Package details" value={open.tab} onChange={(tab) => setOpen({ ...open, tab })} items={[['tests', 'Tests', current.testCount], ['students', 'Students', current.studentCount]]} />
        {open.tab === 'students'
          ? <PackageStudents pkg={current} onChanged={load} />
          : (
            <div className="space-y-5">
              {current.courses.map((c) => (
                <section key={c.id}>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <h3 className="text-sm font-bold">{c.name}</h3>
                    {c.status !== 'Published' && <span className="text-xs font-semibold text-amber-800">Draft course, hidden from students</span>}
                    {c.status !== 'Published' && canManage && <button type="button" onClick={() => publishCourse(c)} className="text-xs font-bold text-[#00695c] hover:underline cursor-pointer">Publish course</button>}
                  </div>
                  <ul className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
                    {tests.filter((t) => t.courseId === c.id).map((t) => (
                      <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                        <FileQuestion className={`w-4 h-4 ${t.ready ? 'text-[#00695c]' : 'text-slate-400'}`} />
                        <span className="flex-1 min-w-[180px] text-sm font-semibold">{t.name}</span>
                        {t.level > 0 && <span className="inline-flex items-center gap-1 text-xs text-slate-600"><Lock className="w-3 h-3" />Level {t.level}, trainer allocates</span>}
                        <span className="text-xs text-slate-600">{many(t.questionCount, 'question')}</span>
                        {!t.ready && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">{notReadyText(t)}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {!tests.length && <div className="py-10 text-center text-sm text-slate-600 bg-white rounded-2xl border border-slate-200">The tests of this package were deleted. Edit the package to pick others.</div>}
            </div>
          )}
        {overlays}
      </div>
    );
  }

  return (
    <div className="space-y-5 text-slate-900">
      {alert}
      {loose.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span className="font-semibold">{many(loose.length, 'test')} {loose.length === 1 ? 'is' : 'are'} not in any published package, so no student can take {loose.length === 1 ? 'it' : 'them'}.</span>
            <button type="button" onClick={() => setShowLoose((v) => !v)} className="font-bold underline cursor-pointer">{showLoose ? 'Hide list' : 'Show list'}</button>
          </div>
          {showLoose && <ul className="mt-2 pl-6 list-disc max-h-48 overflow-y-auto space-y-0.5">{loose.map((t) => <li key={t.id}>{t.name} ({t.course})</li>)}</ul>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Segments label="Status" value={status} onChange={setStatus} items={[['all', 'All', inStatus('all').length], ['on', 'Published', inStatus('on').length], ['off', 'Unpublished', inStatus('off').length]]} />
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search packages" placeholder="Search packages" className={`${field} pl-9`} />
        </div>
        <select aria-label="Course" value={course} onChange={(e) => setCourse(e.target.value)} className={`${field} !w-auto max-w-[220px]`}>
          <option value="">All courses</option>
          {usedCourses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {canManage && <button type="button" onClick={() => setForm({})} className={`${primaryBtn} sm:ml-auto`}><Plus className="w-4 h-4" />Add package</button>}
      </div>

      {!data && !error && <div className="py-14 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#00695c]" />Loading packages…</div>}
      {data && !packages.length && (
        <div className="py-14 px-4 text-center bg-white rounded-2xl border border-slate-200">
          <Package className="w-9 h-9 mx-auto text-slate-300 mb-2" />
          <div className="text-sm font-bold">{all.length ? 'No package matches' : 'No packages yet'}</div>
          {!all.length && <div className="text-xs text-slate-600 mt-1">{canManage ? 'Add a package, pick its tests, then enrol students.' : 'The Head of Trainer or a Manager adds packages. You can then enrol your students.'}</div>}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {packages.slice(0, limit).map((p) => {
          const names = p.testIds.map((id) => testById[id]).filter(Boolean);
          const draft = p.courses.some((c) => c.status !== 'Published');
          return (
            <article key={p.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => setOpen({ id: p.id, tab: 'tests' })} className="text-left text-base font-extrabold leading-snug hover:text-[#00695c] hover:underline cursor-pointer">{p.name}</button>
                <StatusPill on={p.status === 'Active'} />
              </div>
              <p className="text-xs text-slate-600 mt-1">{p.courses.map((c) => c.name).join(', ') || 'No course'}</p>

              <ul className="mt-4 space-y-1.5 text-[13px] text-slate-700">
                {names.slice(0, 3).map((t) => <li key={t.id} className="flex items-center gap-2"><FileQuestion className="w-3.5 h-3.5 flex-shrink-0 text-slate-400" /><span className="truncate">{t.name}</span></li>)}
                {names.length > 3 && <li className="pl-[22px] text-xs text-slate-500">and {names.length - 3} more</li>}
              </ul>
              {p.readyCount < p.testCount && <p className="mt-3 text-xs font-semibold text-amber-800">{draft ? 'Draft course: only' : 'Only'} {p.readyCount} of {many(p.testCount, 'test')} ready for students</p>}

              <div className="mt-auto pt-5 flex items-center justify-between gap-3">
                <button type="button" onClick={() => setOpen({ id: p.id, tab: 'tests' })} className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-[#00695c] cursor-pointer">{many(p.testCount, 'test')}<ChevronRight className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => setOpen({ id: p.id, tab: 'students' })} className={`${p.studentCount ? plainBtn : primaryBtn} !py-2 !text-xs`}><UserPlus className="w-3.5 h-3.5" />{p.studentCount ? many(p.studentCount, 'student') : 'Enrol students'}</button>
              </div>
            </article>
          );
        })}
      </div>
      {packages.length > limit && <div className="text-center"><button type="button" onClick={() => setLimit((n) => n + CARDS)} className={plainBtn}>Show {Math.min(CARDS, packages.length - limit)} more</button></div>}
      {overlays}
    </div>
  );
}

// Add / edit: pick a course on the left, tick its tests on the right. Courses can be mixed.
function PackageForm({ initial, courses, tests, onClose, onSaved }) {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0));
  const [published, setPublished] = useState(initial ? initial.status === 'Active' : true);
  const [picked, setPicked] = useState(initial?.testIds || []);
  const [course, setCourse] = useState(initial?.courses?.[0]?.id || courses.find((c) => tests.some((t) => t.courseId === c.id))?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const withTests = courses.filter((c) => tests.some((t) => t.courseId === c.id));
  const list = tests.filter((t) => t.courseId === course);
  const allShown = list.length > 0 && list.every((t) => picked.includes(t.id));
  const pickedTests = tests.filter((t) => picked.includes(t.id));

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) { setError('Enter a package name.'); return; }
    if (!pickedTests.length) { setError('Tick at least one test.'); return; }
    setBusy(true); setError('');
    try {
      const body = { name: name.trim(), description, sortOrder: Number(sortOrder) || 0, testIds: pickedTests.map((t) => t.id), status: published ? 'Active' : 'Inactive' };
      const r = initial ? await updateTestPackage(initial.id, body) : await createTestPackage(body);
      onSaved(initial ? '✓ Package updated' : '✓ Package added. Now enrol its students', initial ? '' : r?.id);
    } catch (err) { setError(errOf(err)); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3 sm:p-6">
      <form onSubmit={save} role="dialog" aria-modal="true" aria-label={initial ? 'Edit package' : 'Add package'} className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-full flex flex-col text-slate-900 overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5">
          <h3 className="text-lg font-extrabold">{initial ? 'Edit package' : 'Add package'}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_90px] gap-3 text-xs font-bold text-slate-600">
            <label>Package name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CPMA Level 1" className={`${field} mt-1 font-normal`} /></label>
            <label>Description (optional)<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Shown to students" className={`${field} mt-1 font-normal`} /></label>
            <label title="Lower numbers come first in the student's list">Order<input type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className={`${field} mt-1 font-normal`} /></label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[230px_1fr] rounded-2xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 border-b sm:border-b-0 sm:border-r border-slate-200 max-h-36 sm:max-h-80 overflow-y-auto p-2">
              {!withTests.length && <p className="p-3 text-xs text-slate-600">No course has tests yet.</p>}
              {withTests.map((c) => {
                const n = pickedTests.filter((t) => t.courseId === c.id).length;
                return (
                  <button key={c.id} type="button" aria-pressed={course === c.id} onClick={() => setCourse(c.id)} className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-[13px] cursor-pointer ${course === c.id ? 'bg-white border border-slate-200 font-bold' : 'border border-transparent font-medium text-slate-700 hover:bg-white/70'}`}>
                    <span className="min-w-0">{c.name}{c.status !== 'Published' && <span className="block text-[11px] font-semibold text-amber-800">Draft</span>}</span>
                    {n > 0 && <span className="px-2 py-0.5 rounded-full bg-[#009688] text-white text-[11px] font-bold">{n}</span>}
                  </button>
                );
              })}
            </div>
            <div className="max-h-80 overflow-y-auto">
              {list.length > 0 && (
                <label className="sticky top-0 bg-white flex items-center gap-3 px-4 py-3 border-b border-slate-100 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={allShown} onChange={(e) => setPicked((p) => (e.target.checked ? [...new Set([...p, ...list.map((t) => t.id)])] : p.filter((id) => !list.some((t) => t.id === id))))} />
                  Select all {many(list.length, 'test')}
                </label>
              )}
              {list.map((t) => (
                <label key={t.id} className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-slate-50">
                  <input type="checkbox" className="w-4 h-4" checked={picked.includes(t.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))} />
                  <span className="flex-1 min-w-0 text-sm font-semibold">{t.name}<span className="block text-xs font-normal text-slate-600">{many(t.questionCount, 'question')}{t.level ? ` · Level ${t.level}, trainer allocates` : ''}</span></span>
                  {!t.ready && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">{notReadyText(t)}</span>}
                </label>
              ))}
            </div>
          </div>
          {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-t border-slate-200">
          <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer"><input type="checkbox" className="w-4 h-4" checked={published} onChange={(e) => setPublished(e.target.checked)} />Published to enrolled students</label>
          <span className="ml-auto text-xs text-slate-600">{many(pickedTests.length, 'test')} selected</span>
          <button type="button" disabled={busy} onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{initial ? 'Save package' : 'Add package'}</button>
        </div>
      </form>
    </div>
  );
}

// Students of one package: tick students → Enrol / Remove
function PackageStudents({ pkg, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [course, setCourse] = useState('');
  const [batch, setBatch] = useState('');
  const [show, setShow] = useState('all'); // all | assigned | not_assigned
  const [perPage, setPerPage] = useState(10);
  const [pageNo, setPage] = useState(1);
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);

  const load = async () => {
    try { setData(await getTestPackageStudents(pkg.id)); setError(''); } catch (e) { setError(errOf(e)); }
  };
  useEffect(() => { load(); }, [pkg.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1); }, [q, course, batch, show, perPage]);

  const students = data?.students || [];
  const courses = useMemo(() => [...new Set(students.map((s) => s.course).filter(Boolean))].sort(), [students]);
  const batches = useMemo(() => [...new Set(students.filter((s) => !course || s.course === course).map((s) => s.batch).filter(Boolean))].sort(), [students, course]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return students.filter((s) => (!course || s.course === course) && (!batch || s.batch === batch)
      && (!needle || `${s.name} ${s.studentId} ${s.phone} ${s.email}`.toLowerCase().includes(needle))
      && (show === 'all' || (show === 'assigned' && s.assigned) || (show === 'not_assigned' && !s.assigned)));
  }, [students, q, course, batch, show]);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const page = Math.min(pageNo, pages); // the list can get shorter after enrolling
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);
  const byId = useMemo(() => Object.fromEntries(students.map((s) => [s.studentId, s])), [students]);
  const toAssign = picked.filter((id) => byId[id] && !byId[id].assigned);
  const toRemove = picked.filter((id) => byId[id]?.assigned);
  const assignedCount = students.filter((s) => s.assigned).length;
  const pageIds = pageRows.map((s) => s.studentId);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => picked.includes(id));

  const act = async (ids, action) => {
    if (!ids.length) return;
    if (action === 'remove' && !window.confirm(`Remove "${pkg.name}" from ${ids.length} student(s)?`)) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const r = await assignTestPackage(pkg.id, ids, action);
      setResult({ action, ...r });
      setPicked([]);
      await load();
      onChanged?.();
    } catch (e) { setError(errOf(e)); } finally { setBusy(false); }
  };

  const exportList = () => downloadCsv(`${pkg.name.replace(/[^\w-]+/g, '_')}_students.csv`,
    ['#', 'Student ID', 'Student Name', 'Email', 'Mobile', 'Course', 'Batch', 'Reg. Date', 'Packages', 'Package status'],
    rows.map((s, i) => [i + 1, s.studentId, s.name, s.email, s.phone, s.course, s.batch, fmtDate(s.regDate), s.packages, s.assigned ? 'Enrolled' : 'Not enrolled']));

  return (
    <div className="space-y-4">
      {pkg.status !== 'Active' && <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">This package is unpublished. Enrolled students will see its tests once it is published.</div>}
      <div className="flex flex-wrap items-center gap-3">
        <Segments label="Enrolment" value={show} onChange={setShow} items={[['all', 'All', students.length], ['assigned', 'Enrolled', assignedCount], ['not_assigned', 'Not enrolled', students.length - assignedCount]]} />
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" placeholder="Name, email, mobile or ID" className={`${field} pl-9`} />
        </div>
        <select aria-label="Course" value={course} onChange={(e) => { setCourse(e.target.value); setBatch(''); }} className={`${field} !w-auto max-w-[180px]`}>
          <option value="">All courses</option>
          {courses.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)} className={`${field} !w-auto max-w-[180px]`}>
          <option value="">All batches</option>
          {batches.map((b) => <option key={b}>{b}</option>)}
        </select>
        <button type="button" disabled={!rows.length} onClick={exportList} className={`${plainBtn} sm:ml-auto`}><Download className="w-4 h-4" />Export</button>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5"><AlertCircle className="w-4 h-4" />{error}</div>}
      {result && (
        <div role="status" className={`p-3 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${result.skipped?.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
          <CheckCircle2 className="w-4 h-4" />
          {result.action === 'remove' ? `Removed ${many(result.removed, 'student')}.` : `Enrolled ${many(result.assigned, 'student')}.${result.alreadyAssigned ? ` ${result.alreadyAssigned} already enrolled.` : ''}`}
          {result.skipped?.length ? ` ${result.skipped.length} skipped.` : ''}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100 min-h-[60px]">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input type="checkbox" className="w-4 h-4" checked={allOnPage} disabled={!pageIds.length}
              onChange={(e) => setPicked((list) => (e.target.checked ? [...new Set([...list, ...pageIds])] : list.filter((id) => !pageIds.includes(id))))} />
            This page
          </label>
          {rows.length > pageRows.length && <button type="button" onClick={() => setPicked(rows.map((s) => s.studentId))} className="text-xs font-bold text-[#00695c] hover:underline cursor-pointer">Select all {rows.length}</button>}
          {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className="text-xs font-bold text-slate-600 hover:underline cursor-pointer">Clear</button>}
          <div className="ml-auto flex flex-wrap gap-2">
            {toRemove.length > 0 && <button type="button" disabled={busy} onClick={() => act(toRemove, 'remove')} className={`${plainBtn} !py-2 !text-xs !text-rose-600`}><MinusCircle className="w-4 h-4" />Remove {toRemove.length}</button>}
            <button type="button" disabled={busy || !toAssign.length} onClick={() => act(toAssign, 'assign')} className={`${primaryBtn} !py-2 !text-xs`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}Enrol{toAssign.length ? ` ${toAssign.length} selected` : ' selected'}</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px]">
            <thead><tr className="border-b border-slate-100 bg-slate-50">{['', 'Student', 'Contact', 'Course', 'Batch', 'Joined', 'Status', ''].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
            <tbody>
              {!data && !error && <tr><td colSpan={8} className="py-12 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#00695c]" />Loading students…</td></tr>}
              {data && !pageRows.length && <tr><td colSpan={8} className="py-10 text-center text-sm text-slate-600">No students found.</td></tr>}
              {pageRows.map((s) => (
                <tr key={s.studentId} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className={`${td} w-10`}><input type="checkbox" className="w-4 h-4" aria-label={`Select ${s.name}`} checked={picked.includes(s.studentId)}
                    onChange={(e) => setPicked((list) => (e.target.checked ? [...list, s.studentId] : list.filter((x) => x !== s.studentId)))} /></td>
                  <td className={td}><div className="font-bold text-slate-900">{s.name}</div><div className="text-xs text-slate-600">{s.studentId}{s.trainer ? ` · ${s.trainer}` : ''}</div></td>
                  <td className={td}>{s.phone || '—'}<div className="text-xs text-slate-600">{s.email}</div></td>
                  <td className={td}>{s.course || '—'}</td>
                  <td className={td}>{s.batch || '—'}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(s.regDate)}</td>
                  <td className={td} title={s.assigned && s.assignedBy ? `By ${s.assignedBy} on ${fmtDate(s.assignedAt)}` : undefined}>
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${s.assigned ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{s.assigned ? 'Enrolled' : 'Not enrolled'}</span>
                  </td>
                  <td className={`${td} text-right`}>
                    <button type="button" disabled={busy} onClick={() => act([s.studentId], s.assigned ? 'remove' : 'assign')} className={`text-xs font-bold hover:underline cursor-pointer disabled:opacity-50 ${s.assigned ? 'text-rose-600' : 'text-[#00695c]'}`}>{s.assigned ? 'Remove' : 'Enrol'}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 text-xs text-slate-600">
            <label className="flex items-center gap-2">Show
              <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white">{[10, 25, 50].map((n) => <option key={n}>{n}</option>)}</select>
              of {many(rows.length, 'student')}
            </label>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={`${plainBtn} !py-1.5 !text-xs`}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className={`${plainBtn} !py-1.5 !text-xs`}>Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
