import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Package, Plus, Pencil, Trash2, Users, X, Loader2, AlertCircle, CheckCircle2, ArrowLeft, Search,
  Download, RefreshCw, UserPlus, MinusCircle, Layers, ChevronDown, Eye, EyeOff
} from 'lucide-react';
import {
  getTestPackages, createTestPackage, updateTestPackage, deleteTestPackage, getTestPackageStudents, assignTestPackage, updateTestSeries
} from '../services/api';

// Test Series → Packages. A package holds the tests of a course (or of several).
// Students enrolled in a Published package see its tests in their portal; a test that
// is in no published package is not visible to any student.
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const fmtDate = (d) => { if (!d) return '—'; const x = new Date(d); return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };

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

const th = 'px-3 py-3 text-left text-[13px] font-bold text-slate-800 whitespace-nowrap';
const td = 'px-3 py-3 text-[13px] text-slate-700 align-middle';
const pageBtn = 'px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40';

export default function TestPackagesPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState(null); // { initial? }
  const [enrolFor, setEnrolFor] = useState(null); // package
  const [q, setQ] = useState('');
  const [course, setCourse] = useState('');
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const [menu, setMenu] = useState(null); // { id, style }
  const [showLoose, setShowLoose] = useState(false);
  const menuRef = useRef(null);

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const load = async () => {
    try { setData(await getTestPackages()); setError(''); } catch (e) { setError(errOf(e)); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { setPage(1); }, [q, course, perPage]);
  useEffect(() => {
    if (!menu) return undefined;
    const outside = (e) => { if (!menuRef.current?.contains(e.target)) setMenu(null); };
    const close = () => setMenu(null);
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  const canManage = Boolean(data?.canManage);
  const needle = q.trim().toLowerCase();
  const packages = (data?.packages || []).filter((p) => (!course || p.courses.some((c) => c.id === course))
    && (!needle || `${p.name} ${p.courses.map((c) => c.name).join(' ')}`.toLowerCase().includes(needle)));
  const pages = Math.max(1, Math.ceil(packages.length / perPage));
  const cur = Math.min(page, pages);
  const rows = packages.slice((cur - 1) * perPage, cur * perPage);
  const loose = data?.notInPackage || [];

  const act = async (fn, msg) => {
    try { await fn(); flash(msg); await load(); } catch (e) { setError(errOf(e)); }
  };
  const remove = (p) => {
    if (!window.confirm(`Delete package "${p.name}"? ${p.studentCount} enrolled student(s) will no longer see its tests. The tests and results already taken are kept.`)) return;
    act(() => deleteTestPackage(p.id), 'Package deleted');
  };
  const toggle = (p) => act(() => updateTestPackage(p.id, { status: p.status === 'Active' ? 'Inactive' : 'Active' }),
    p.status === 'Active' ? 'Package unpublished. Its students no longer see it' : '✓ Package published');
  const publishCourse = (c) => {
    if (!window.confirm(`Publish the course "${c.name}"? Its active tests become visible to students enrolled in a published package.`)) return;
    act(() => updateTestSeries(c.id, { status: 'Published' }), `✓ ${c.name} published`);
  };
  const openMenu = (p, e) => {
    if (menu?.id === p.id) { setMenu(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const up = r.bottom + 190 > window.innerHeight;
    setMenu({ id: p.id, style: { right: window.innerWidth - r.right, ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) } });
  };

  if (enrolFor) return <PackageStudentsPage pkg={enrolFor} onBack={() => { setEnrolFor(null); load(); }} />;

  return (
    <div className="space-y-4">
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg">{toast}</div>}
      {error && <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex gap-2"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}</div>}

      {loose.length > 0 && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span className="font-semibold">{loose.length} test{loose.length === 1 ? ' is' : 's are'} not in any published package, so no student can take {loose.length === 1 ? 'it' : 'them'}.</span>
            <button type="button" onClick={() => setShowLoose((v) => !v)} className="font-bold underline cursor-pointer">{showLoose ? 'Hide list' : 'Show list'}</button>
          </div>
          {showLoose && <ul className="mt-2 pl-6 list-disc max-h-48 overflow-y-auto space-y-0.5">{loose.map((t) => <li key={t.id}>{t.name} <span className="text-amber-800">({t.course})</span></li>)}</ul>}
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <span className="text-lg text-slate-800">Package List</span>
          <button type="button" onClick={load} title="Refresh" aria-label="Refresh" className="p-2 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"><RefreshCw className="w-4 h-4" /></button>
          <div className="relative ml-auto w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Packages" className="w-full pl-9 pr-3 py-2 rounded border border-slate-300 text-sm focus:outline-none focus:border-[#3c8dbc]" />
          </div>
          {canManage && <button type="button" onClick={() => setForm({})} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-sm font-semibold"><Plus className="w-4 h-4" />Add Package</button>}
        </div>
        <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700">Show
            <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm font-normal">
              {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <select aria-label="Course" value={course} onChange={(e) => setCourse(e.target.value)} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm min-w-[220px]">
            <option value="">Select Course</option>
            {(data?.courses || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        <div className="p-4 overflow-x-auto">
          <table className="w-full border border-slate-100 min-w-[980px]">
            <thead>
              <tr className="border-b-2 border-slate-200">
                {['#', 'Package', 'Course', 'No of Test Series', 'Enrolled Students', 'Sort', 'Created Date', 'Status', 'Action'].map((h) => <th key={h} className={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {!data && !error && <tr><td colSpan={9} className="py-12 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#3c8dbc]" />Loading packages…</td></tr>}
              {data && !rows.length && (
                <tr><td colSpan={9} className="py-12 text-center">
                  <Package className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  <div className="text-sm font-bold text-slate-700">{q || course ? 'No package matches' : 'No packages yet'}</div>
                  {!q && !course && <div className="text-xs text-slate-500 mt-1">{canManage ? 'Add a package, pick its tests, then enrol students.' : 'The Head of Trainer or a Manager creates packages. You can then enrol your students.'}</div>}
                </td></tr>
              )}
              {rows.map((p, i) => (
                <tr key={p.id} className={`${i % 2 ? 'bg-white' : 'bg-slate-50/70'} border-b border-slate-100`}>
                  <td className={`${td} font-bold`}>{(cur - 1) * perPage + i + 1}</td>
                  <td className={`${td} text-slate-900 font-medium max-w-[320px]`}>{p.name}</td>
                  <td className={td}>
                    {!p.courses.length && '—'}
                    {p.courses.map((c) => (
                      <div key={c.id}>{c.name}
                        {c.status !== 'Published' && (canManage
                          ? <button type="button" onClick={() => publishCourse(c)} title="Students cannot see a Draft course's tests" className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold hover:bg-amber-200 cursor-pointer">Draft · Publish course</button>
                          : <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">Draft</span>)}
                      </div>
                    ))}
                  </td>
                  <td className={td}>{p.testCount}{p.readyCount < p.testCount && <div className="text-[11px] font-semibold text-amber-800" title="Not ready: no questions, inactive, or in a Draft course">{p.readyCount} ready for students</div>}</td>
                  <td className={td}><button type="button" onClick={() => setEnrolFor(p)} className="text-[#2f7199] hover:underline font-semibold cursor-pointer">view ({p.studentCount})</button></td>
                  <td className={td}>{p.sortOrder}</td>
                  <td className={`${td} whitespace-nowrap`} title={p.createdBy ? `By ${p.createdBy}` : ''}>{fmtDate(p.createdAt)}</td>
                  <td className={td}><span className={`px-2 py-0.5 rounded text-[11px] font-bold ${p.status === 'Active' ? 'bg-[#00804a] text-white' : 'bg-slate-200 text-slate-700'}`}>{p.status === 'Active' ? 'Published' : 'Unpublished'}</span></td>
                  <td className={td}>
                    <div ref={menu?.id === p.id ? menuRef : null}>
                      <button type="button" aria-haspopup="menu" aria-expanded={menu?.id === p.id} onClick={(e) => openMenu(p, e)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#f39c12] hover:bg-[#e08e0b] text-slate-900 text-xs font-bold cursor-pointer"><ChevronDown className="w-3.5 h-3.5" />Action</button>
                      {menu?.id === p.id && (
                        <div role="menu" style={menu.style} className="fixed z-50 w-48 bg-white border border-slate-200 rounded-lg shadow-xl py-1">
                          {[
                            { label: 'Enrol students', icon: UserPlus, on: () => setEnrolFor(p) },
                            canManage && { label: 'Edit package', icon: Pencil, on: () => setForm({ initial: p }) },
                            canManage && { label: p.status === 'Active' ? 'Unpublish' : 'Publish', icon: p.status === 'Active' ? EyeOff : Eye, on: () => toggle(p) },
                            canManage && { label: 'Delete', icon: Trash2, on: () => remove(p), danger: true }
                          ].filter(Boolean).map((m) => {
                            const Icon = m.icon;
                            return <button key={m.label} role="menuitem" type="button" onClick={() => { setMenu(null); m.on(); }} className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-slate-50 cursor-pointer ${m.danger ? 'text-rose-600' : 'text-slate-700'}`}><Icon className="w-4 h-4" />{m.label}</button>;
                          })}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {packages.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-slate-600">
              <span>Showing {(cur - 1) * perPage + 1}–{Math.min(cur * perPage, packages.length)} of {packages.length} packages</span>
              <div className="flex items-center gap-1">
                <button type="button" disabled={cur <= 1} onClick={() => setPage(cur - 1)} className={pageBtn}>Previous</button>
                <span className="px-2">Page {cur} of {pages}</span>
                <button type="button" disabled={cur >= pages} onClick={() => setPage(cur + 1)} className={pageBtn}>Next</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {form && (
        <PackageForm initial={form.initial} courses={data?.courses || []} tests={data?.tests || []}
          onClose={() => setForm(null)} onSaved={(msg) => { setForm(null); flash(msg); load(); }} />
      )}
    </div>
  );
}

// Create / edit: name, course → tick its tests, sort, publish. Tests of several courses can be mixed.
function PackageForm({ initial, courses, tests, onClose, onSaved }) {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0));
  const [published, setPublished] = useState(initial ? initial.status === 'Active' : true);
  const [picked, setPicked] = useState(initial?.testIds || []);
  const [course, setCourse] = useState(initial?.courses?.[0]?.id || '');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const courseName = Object.fromEntries(courses.map((c) => [c.id, c.name]));
  const needle = q.trim().toLowerCase();
  const list = tests.filter((t) => (needle ? `${t.name} ${t.testCode} ${courseName[t.courseId]}`.toLowerCase().includes(needle) && (!course || t.courseId === course) : t.courseId === course));
  const allShown = list.length > 0 && list.every((t) => picked.includes(t.id));
  const pickedTests = tests.filter((t) => picked.includes(t.id));
  const countIn = (id) => pickedTests.filter((t) => t.courseId === id).length;

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) { setError('Enter a package name.'); return; }
    if (!picked.length) { setError('Choose a course and tick at least one test.'); return; }
    setBusy(true); setError('');
    try {
      const body = { name: name.trim(), description, sortOrder: Number(sortOrder) || 0, testIds: picked, status: published ? 'Active' : 'Inactive' };
      if (initial) await updateTestPackage(initial.id, body); else await createTestPackage(body);
      onSaved(initial ? '✓ Package updated' : '✓ Package added. Now enrol students from its Action menu');
    } catch (err) { setError(errOf(err)); setBusy(false); }
  };
  const inp = 'mt-1 w-full px-3 py-2 rounded border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#3c8dbc]';

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto">
      <form onSubmit={save} role="dialog" aria-modal="true" aria-label={initial ? 'Edit package' : 'Add package'} className="bg-white rounded-xl shadow-xl w-full max-w-2xl my-8 text-slate-900">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold">{initial ? 'Edit Package' : 'Add Package'}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
            <label className="block text-xs font-bold text-slate-600">Package name *<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CPMA LEVEL 1" className={`${inp} font-normal`} /></label>
            <label className="block text-xs font-bold text-slate-600">Sort<input type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} title="Lower numbers come first in the student's list" className={`${inp} font-normal`} /></label>
          </div>
          <label className="block text-xs font-bold text-slate-600">Description (shown to students)<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={`${inp} font-normal`} /></label>

          <div>
            <div className="text-xs font-bold text-slate-600 mb-1">Tests in this package * <span className="text-[#2f7199]">({pickedTests.length} selected)</span></div>
            <div className="flex flex-wrap gap-2 mb-2">
              <select aria-label="Course" value={course} onChange={(e) => setCourse(e.target.value)} className="flex-1 min-w-[200px] px-3 py-2 rounded border border-slate-300 bg-white text-sm">
                <option value="">Select Course</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status !== 'Published' ? ' (Draft)' : ''}{countIn(c.id) ? ` · ${countIn(c.id)} selected` : ''}</option>)}
              </select>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tests" className="flex-1 min-w-[160px] px-3 py-2 rounded border border-slate-300 text-sm" />
            </div>
            <div className="border border-slate-200 rounded max-h-[40vh] overflow-y-auto divide-y divide-slate-100">
              {!list.length && <div className="py-8 text-center text-xs text-slate-500">{course || needle ? 'No tests found.' : 'Select a course to see its tests.'}</div>}
              {list.length > 0 && (
                <label className="flex items-center gap-3 px-3 py-2 bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={allShown} onChange={(e) => setPicked((p) => (e.target.checked ? [...new Set([...p, ...list.map((t) => t.id)])] : p.filter((id) => !list.some((t) => t.id === id))))} />
                  Select all {list.length}
                </label>
              )}
              {list.map((t) => (
                <label key={t.id} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-slate-50">
                  <input type="checkbox" className="w-4 h-4" checked={picked.includes(t.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold">{t.name}</span>
                    <span className="block text-[11px] text-slate-500">{courseName[t.courseId]} · {t.questionCount} question{t.questionCount === 1 ? '' : 's'}{t.level ? ` · Level ${t.level}, trainer allocates it` : ''}</span>
                  </span>
                  {!t.ready && <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-900">{!t.questionCount ? 'No questions' : t.status !== 'Active' ? 'Inactive' : 'Draft course'}</span>}
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" className="w-4 h-4" checked={published} onChange={(e) => setPublished(e.target.checked)} />
            <span className="font-semibold">Published</span><span className="text-xs text-slate-500">Enrolled students can see it</span>
          </label>
          {error && <div role="alert" className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-200">
          <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded text-sm font-bold bg-[#3c8dbc] hover:bg-[#367fa9] text-white disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}{initial ? 'Save package' : 'Add package'}
          </button>
        </div>
      </form>
    </div>
  );
}

// Enrolled students of one package: tick students → Enrol / Remove
function PackageStudentsPage({ pkg, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [course, setCourse] = useState('');
  const [batch, setBatch] = useState('');
  const [show, setShow] = useState('all'); // all | assigned | not_assigned
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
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
    } catch (e) { setError(errOf(e)); } finally { setBusy(false); }
  };

  const exportList = () => downloadCsv(`${pkg.name.replace(/[^\w-]+/g, '_')}_students.csv`,
    ['#', 'Student ID', 'Student Name', 'Email', 'Mobile', 'Course', 'Batch', 'Reg. Date', 'Packages', 'Package status'],
    rows.map((s, i) => [i + 1, s.studentId, s.name, s.email, s.phone, s.course, s.batch, fmtDate(s.regDate), s.packages, s.assigned ? 'Enrolled' : 'Not enrolled']));

  return (
    <div className="space-y-4 text-slate-900">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50" title="Back to packages"><ArrowLeft className="w-4 h-4" /></button>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-slate-800 flex items-center gap-2"><Package className="w-5 h-5 text-teal-600" />Enrolled Students — {pkg.name}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{pkg.courses.map((c) => c.name).join(', ')} · {pkg.testCount} test{pkg.testCount === 1 ? '' : 's'}</p>
        </div>
      </div>
      {data?.package?.status === 'Inactive' && <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">This package is unpublished. Enrolled students will see its tests once it is published.</div>}

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <span className="text-lg text-slate-800">Students List</span>
          <button type="button" disabled={busy || !toAssign.length} onClick={() => act(toAssign, 'assign')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-sm font-semibold disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}Enrol Selected{toAssign.length ? ` (${toAssign.length})` : ''}
          </button>
          <button type="button" disabled={busy || !toRemove.length} onClick={() => act(toRemove, 'remove')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#dd4b39] hover:bg-[#d73925] text-white text-sm font-semibold disabled:opacity-50">
            <MinusCircle className="w-4 h-4" />Remove Selected{toRemove.length ? ` (${toRemove.length})` : ''}
          </button>
          <button type="button" disabled={!rows.length} onClick={exportList} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#00a65a] hover:bg-[#008d4c] text-white text-sm font-semibold disabled:opacity-50">
            <Download className="w-4 h-4" />Export Students
          </button>
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, mobile, ID" className="w-full pl-9 pr-3 py-2 rounded border border-slate-300 text-sm focus:outline-none focus:border-[#3c8dbc]" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700">Show
            <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm font-normal">
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <select value={course} onChange={(e) => { setCourse(e.target.value); setBatch(''); }} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm">
            <option value="">All courses</option>
            {courses.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={batch} onChange={(e) => setBatch(e.target.value)} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm">
            <option value="">All batches</option>
            {batches.map((b) => <option key={b}>{b}</option>)}
          </select>
          <select value={show} onChange={(e) => setShow(e.target.value)} className="px-3 py-2 rounded border border-slate-300 bg-white text-sm">
            <option value="all">All students ({students.length})</option>
            <option value="assigned">Enrolled ({assignedCount})</option>
            <option value="not_assigned">Not enrolled ({students.length - assignedCount})</option>
          </select>
          <span className="ml-auto px-3 py-1.5 rounded bg-[#00a65a] text-white text-xs font-bold"><Users className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />Enrolled: {assignedCount}</span>
        </div>

        {error && <div className="mx-4 mt-3 p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5"><AlertCircle className="w-4 h-4" />{error}</div>}
        {result && (
          <div className={`mx-4 mt-3 p-3 rounded text-xs border ${result.skipped?.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
            <div className="font-bold flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />
              {result.action === 'remove' ? `Removed from ${result.removed} student(s).` : `Enrolled ${result.assigned} student(s)${result.alreadyAssigned ? ` · ${result.alreadyAssigned} already enrolled` : ''}.`}
              {result.skipped?.length ? ` ${result.skipped.length} skipped.` : ''}
            </div>
          </div>
        )}

        {rows.length > pageRows.length && (
          <button type="button" onClick={() => setPicked(rows.map((s) => s.studentId))} className="mx-4 mt-3 text-xs font-bold text-[#2f7199] hover:underline cursor-pointer">Select all {rows.length} students in this list</button>
        )}
        <div className="p-4 overflow-x-auto">
          <table className="w-full border border-slate-100 min-w-[1000px]">
            <thead>
              <tr className="border-b-2 border-slate-200">
                <th className={th}>#</th>
                <th className={th}><input type="checkbox" className="w-4 h-4" checked={allOnPage} disabled={!pageIds.length}
                  onChange={(e) => setPicked((list) => (e.target.checked ? [...new Set([...list, ...pageIds])] : list.filter((id) => !pageIds.includes(id))))} /></th>
                <th className={th}>Student Name</th>
                <th className={th}>Email</th>
                <th className={th}>Mobile</th>
                <th className={th}>Course</th>
                <th className={th}>Batch</th>
                <th className={th}>Packages</th>
                <th className={th}>Reg. Date</th>
                <th className={th}>Status</th>
                <th className={th}>Action</th>
              </tr>
            </thead>
            <tbody>
              {!data && !error && <tr><td colSpan={11} className="py-12 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#3c8dbc]" />Loading students…</td></tr>}
              {data && !pageRows.length && <tr><td colSpan={11} className="py-10 text-center text-sm text-slate-500">No students found.</td></tr>}
              {pageRows.map((s, i) => (
                <tr key={s.studentId} className={(i % 2 ? 'bg-slate-50/70' : 'bg-white') + ' border-b border-slate-100'}>
                  <td className={`${td} font-bold`}>{(page - 1) * perPage + i + 1}</td>
                  <td className={td}><input type="checkbox" className="w-4 h-4" checked={picked.includes(s.studentId)}
                    onChange={(e) => setPicked((list) => (e.target.checked ? [...list, s.studentId] : list.filter((x) => x !== s.studentId)))} /></td>
                  <td className={td}>
                    <div className="font-medium text-slate-900">{s.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{s.studentId}{s.trainer ? <span className="font-sans"> · {s.trainer}</span> : ''}</div>
                  </td>
                  <td className={td}>{s.email || '—'}</td>
                  <td className={td}>{s.phone || '—'}</td>
                  <td className={td}>{s.course || '—'}</td>
                  <td className={td}>{s.batch || '—'}</td>
                  <td className={td}>{s.packages}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(s.regDate)}</td>
                  <td className={td}>{s.assigned
                    ? <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-[#00a65a] text-white" title={s.assignedBy ? `By ${s.assignedBy} · ${fmtDate(s.assignedAt)}` : ''}>Enrolled</span>
                    : <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-700">Not enrolled</span>}</td>
                  <td className={td}>
                    {s.assigned ? (
                      <button type="button" disabled={busy} onClick={() => act([s.studentId], 'remove')} title="Remove from package" className="inline-flex items-center justify-center w-9 h-8 rounded-md text-white bg-[#dd4b39] hover:bg-[#d73925] disabled:opacity-40"><MinusCircle className="w-4 h-4" /></button>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => act([s.studentId], 'assign')} title="Enrol" className="inline-flex items-center justify-center w-9 h-8 rounded-md text-white bg-[#00c0ef] hover:bg-[#00acd6] disabled:opacity-40"><UserPlus className="w-4 h-4" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-slate-600">
              <span>Showing {(page - 1) * perPage + 1}–{Math.min(page * perPage, rows.length)} of {rows.length} students{picked.length ? ` · ${picked.length} selected` : ''}</span>
              <div className="flex items-center gap-1">
                <button type="button" disabled={page <= 1} onClick={() => setPage(1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">First</button>
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Previous</button>
                <span className="px-2">Page {page} of {pages}</span>
                <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Next</button>
                <button type="button" disabled={page >= pages} onClick={() => setPage(pages)} className="px-2.5 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-40">Last</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
