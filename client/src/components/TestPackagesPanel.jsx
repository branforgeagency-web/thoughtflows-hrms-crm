import React, { useEffect, useMemo, useState } from 'react';
import {
  Package, Plus, Pencil, Trash2, Users, X, Loader2, AlertCircle, CheckCircle2, ArrowLeft, Search,
  Download, RefreshCw, UserPlus, MinusCircle, Layers, Power
} from 'lucide-react';
import {
  getTestPackages, createTestPackage, updateTestPackage, deleteTestPackage, getTestPackageStudents, assignTestPackage
} from '../services/api';

// Test Series → Packages. Combine several test series into one package and assign
// the package to students. A student in an Active package gets every Published
// series in it, even when it is not their own course.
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

export default function TestPackagesPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState(null); // { initial? }
  const [assignFor, setAssignFor] = useState(null); // package
  const [q, setQ] = useState('');

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 3000); };
  const load = async () => {
    try { setData(await getTestPackages()); setError(''); } catch (e) { setError(errOf(e)); }
  };
  useEffect(() => { load(); }, []);

  const canManage = Boolean(data?.canManage);
  const packages = (data?.packages || []).filter((p) => !q.trim() || `${p.name} ${p.series.map((s) => s.name).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));

  const remove = async (p) => {
    if (!window.confirm(`Delete package "${p.name}"? ${p.studentCount} student(s) will lose the test series they got through it (their own course's series stay).`)) return;
    try { await deleteTestPackage(p.id); flash('Package deleted'); load(); } catch (e) { setError(errOf(e)); }
  };
  const toggle = async (p) => {
    try {
      await updateTestPackage(p.id, { status: p.status === 'Active' ? 'Inactive' : 'Active' });
      flash(p.status === 'Active' ? 'Package deactivated — students no longer get it' : '✓ Package active');
      load();
    } catch (e) { setError(errOf(e)); }
  };

  if (assignFor) return <PackageStudentsPage pkg={assignFor} onBack={() => { setAssignFor(null); load(); }} />;

  return (
    <div className="space-y-4">
      {toast && <div className="fixed bottom-5 right-5 z-50 p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg">{toast}</div>}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search packages or test series" className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500" />
        </div>
        <button type="button" onClick={load} title="Refresh" className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><RefreshCw className="w-4 h-4" /></button>
        {canManage && (
          <button type="button" onClick={() => setForm({})} className="ml-auto inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-xs font-bold">
            <Plus className="w-4 h-4" />Create Package
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex gap-2"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}</div>}
      {!data && !error && <div className="py-12 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-teal-600" />Loading packages…</div>}

      {data && !packages.length && (
        <div className="py-14 text-center bg-white rounded-2xl border border-dashed border-slate-300">
          <Package className="w-9 h-9 mx-auto text-slate-300 mb-2" />
          <div className="text-sm font-bold text-slate-700">{q ? 'No package matches your search' : 'No packages yet'}</div>
          <div className="text-xs text-slate-500 mt-1">{canManage ? 'Combine test series into one package, then assign it to students.' : 'Your Head of Trainer / Manager creates packages; you can assign them to your students.'}</div>
          {canManage && !q && <button type="button" onClick={() => setForm({})} className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#009688] text-white text-xs font-bold"><Plus className="w-4 h-4" />Create Package</button>}
        </div>
      )}

      {packages.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[12px] font-bold text-slate-500 uppercase tracking-wide">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Package</th>
                <th className="px-4 py-3">Test series included</th>
                <th className="px-4 py-3">Tests</th>
                <th className="px-4 py-3">Students</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((p, i) => (
                <tr key={p.id} className="border-b border-slate-100 align-top">
                  <td className="px-4 py-3 font-bold text-slate-500">{i + 1}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{p.name}</div>
                    {p.description && <div className="text-[11px] text-slate-500 mt-0.5 max-w-xs">{p.description}</div>}
                    <div className="text-[10.5px] text-slate-400 mt-0.5">Created {fmtDate(p.createdAt)}{p.createdBy ? ` by ${p.createdBy}` : ''}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5 max-w-md">
                      {p.series.map((s) => (
                        <span key={s.id} className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${s.status === 'Published' ? 'bg-teal-50 text-teal-800 border-teal-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`} title={s.status === 'Published' ? '' : 'Draft — students can\'t see it until it is published'}>
                          {s.name}{s.status !== 'Published' ? ' (Draft)' : ''}
                        </span>
                      ))}
                      {!p.series.length && <span className="text-[11px] text-rose-600">No series (deleted)</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-semibold">{p.testCount}</td>
                  <td className="px-4 py-3 font-semibold">{p.studentCount}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${p.status === 'Active' ? 'bg-[#00a65a] text-white' : 'bg-slate-200 text-slate-600'}`}>{p.status}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button type="button" onClick={() => setAssignFor(p)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-xs font-bold"><UserPlus className="w-3.5 h-3.5" />Assign to students</button>
                      {canManage && (
                        <>
                          <button type="button" onClick={() => setForm({ initial: p })} title="Edit package" className="p-2 rounded-lg bg-[#00a65a] hover:bg-[#008d4c] text-white"><Pencil className="w-3.5 h-3.5" /></button>
                          <button type="button" onClick={() => toggle(p)} title={p.status === 'Active' ? 'Deactivate' : 'Activate'} className="p-2 rounded-lg bg-slate-600 hover:bg-slate-700 text-white"><Power className="w-3.5 h-3.5" /></button>
                          <button type="button" onClick={() => remove(p)} title="Delete package" className="p-2 rounded-lg bg-[#dd4b39] hover:bg-[#d73925] text-white"><Trash2 className="w-3.5 h-3.5" /></button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <PackageForm
          initial={form.initial}
          series={data?.series || []}
          onClose={() => setForm(null)}
          onSaved={(msg) => { setForm(null); flash(msg); load(); }}
        />
      )}
    </div>
  );
}

// Create / edit: name, description, tick the test series to combine
function PackageForm({ initial, series, onClose, onSaved }) {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [picked, setPicked] = useState(initial?.seriesIds || []);
  const [status, setStatus] = useState(initial?.status || 'Active');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const list = series.filter((s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()));
  const totalTests = series.filter((s) => picked.includes(s.id)).reduce((n, s) => n + s.testCount, 0);
  const allShown = list.length > 0 && list.every((s) => picked.includes(s.id));

  const save = async () => {
    if (!name.trim()) { setError('Enter a package name.'); return; }
    if (!picked.length) { setError('Tick at least one test series.'); return; }
    setBusy(true); setError('');
    try {
      const body = { name: name.trim(), description, seriesIds: picked, status };
      if (initial?.id) await updateTestPackage(initial.id, body); else await createTestPackage(body);
      onSaved(initial?.id ? '✓ Package updated' : '✓ Package created — now assign it to students');
    } catch (e) { setError(errOf(e)); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto" onClick={busy ? undefined : onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl my-8 text-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-extrabold flex items-center gap-2"><Package className="w-5 h-5 text-teal-600" />{initial?.id ? 'Edit package' : 'Create package'}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          {error && <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}
          <label className="block">
            <span className="text-xs font-bold text-slate-600">Package name *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CPC Complete Test Package" className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:bg-white" />
          </label>
          <label className="block">
            <span className="text-xs font-bold text-slate-600">Description</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Optional" className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:bg-white" />
          </label>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-bold text-slate-600">Test series in this package * <span className="font-semibold text-teal-700">· {picked.length} series · {totalTests} tests</span></span>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                <input type="checkbox" className="accent-teal-600" checked={allShown} disabled={!list.length}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...new Set([...p, ...list.map((s) => s.id)])] : p.filter((id) => !list.some((s) => s.id === id))))} />
                Select all{q ? ' shown' : ''}
              </label>
            </div>
            <div className="relative mb-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search test series" className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm" />
            </div>
            <div className="border border-slate-200 rounded-xl max-h-[45vh] overflow-y-auto divide-y divide-slate-100">
              {!list.length && <div className="py-8 text-center text-xs text-slate-500">No test series found.</div>}
              {list.map((s) => (
                <label key={s.id} className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-slate-50 ${picked.includes(s.id) ? 'bg-teal-50/50' : ''}`}>
                  <input type="checkbox" className="w-4 h-4 accent-teal-600" checked={picked.includes(s.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500">{s.testCount} test{s.testCount === 1 ? '' : 's'}{s.courses?.length ? ` · ${s.courses.join(', ')}` : ''}</div>
                  </div>
                  {s.status !== 'Published' && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200" title="Students see it only after it is published">Draft</span>}
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-teal-600 w-4 h-4" checked={status === 'Active'} onChange={(e) => setStatus(e.target.checked ? 'Active' : 'Inactive')} />
            <span className="font-semibold text-slate-700">Active</span>
            <span className="text-xs text-slate-500">— students assigned to this package can see its test series</span>
          </label>
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-200">
          <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold bg-[#009688] hover:bg-[#00897b] text-white disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}{initial?.id ? 'Save package' : 'Create package'}
          </button>
        </div>
      </div>
    </div>
  );
}

const th = 'px-3 py-3 text-left text-[13px] font-bold text-slate-800 whitespace-nowrap';
const td = 'px-3 py-3 text-[13px] text-slate-700 align-middle';

// Students list for one package: tick students → Assign / Remove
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
    rows.map((s, i) => [i + 1, s.studentId, s.name, s.email, s.phone, s.course, s.batch, fmtDate(s.regDate), s.packages, s.assigned ? 'Assigned' : 'Not assigned']));

  return (
    <div className="space-y-4 text-slate-900">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50" title="Back to packages"><ArrowLeft className="w-4 h-4" /></button>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-slate-800 flex items-center gap-2"><Package className="w-5 h-5 text-teal-600" />Assign Package — {pkg.name}</h2>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {(data?.package?.series || pkg.series || []).map((s) => <span key={s.id} className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">{s.name}</span>)}
          </div>
        </div>
      </div>
      {data?.package?.status === 'Inactive' && <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">This package is Inactive — assigned students won't get its test series until it is activated.</div>}

      <div className="bg-white rounded-lg border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <span className="text-lg text-slate-800">Students List</span>
          <button type="button" disabled={busy || !toAssign.length} onClick={() => act(toAssign, 'assign')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#3c8dbc] hover:bg-[#367fa9] text-white text-sm font-semibold disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}Assign Selected{toAssign.length ? ` (${toAssign.length})` : ''}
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
            <option value="assigned">Assigned ({assignedCount})</option>
            <option value="not_assigned">Not assigned ({students.length - assignedCount})</option>
          </select>
          <span className="ml-auto px-3 py-1.5 rounded bg-[#00a65a] text-white text-xs font-bold"><Users className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />Assigned: {assignedCount}</span>
        </div>

        {error && <div className="mx-4 mt-3 p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5"><AlertCircle className="w-4 h-4" />{error}</div>}
        {result && (
          <div className={`mx-4 mt-3 p-3 rounded text-xs border ${result.skipped?.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
            <div className="font-bold flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />
              {result.action === 'remove' ? `Removed from ${result.removed} student(s).` : `Assigned to ${result.assigned} student(s)${result.alreadyAssigned ? ` · ${result.alreadyAssigned} already had it` : ''}.`}
              {result.skipped?.length ? ` ${result.skipped.length} skipped.` : ''}
            </div>
          </div>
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
                    ? <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-[#00a65a] text-white" title={s.assignedBy ? `By ${s.assignedBy} · ${fmtDate(s.assignedAt)}` : ''}>Assigned</span>
                    : <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-700">Not assigned</span>}</td>
                  <td className={td}>
                    {s.assigned ? (
                      <button type="button" disabled={busy} onClick={() => act([s.studentId], 'remove')} title="Remove package" className="inline-flex items-center justify-center w-9 h-8 rounded-md text-white bg-[#dd4b39] hover:bg-[#d73925] disabled:opacity-40"><MinusCircle className="w-4 h-4" /></button>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => act([s.studentId], 'assign')} title="Assign package" className="inline-flex items-center justify-center w-9 h-8 rounded-md text-white bg-[#00c0ef] hover:bg-[#00acd6] disabled:opacity-40"><UserPlus className="w-4 h-4" /></button>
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
