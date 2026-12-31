import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, Download, Edit3, LayoutGrid, ListChecks, Plus, RefreshCw, Search, Send, Table2, Trash2, AlertCircle, Clock } from 'lucide-react';
import { getAllCourseSyllabi, saveCourseSyllabus, publishCourseSyllabus, allocateCurrentSyllabi } from '../services/api';
import { COURSE_CATEGORIES } from '../constants/courses';
import SyllabusAllocation from './syllabus/SyllabusAllocation';
import SyllabusSections, { DayTag, groupModules, moduleName } from './syllabus/SyllabusSections';
import SyllabusMaster from './syllabus/SyllabusMaster';

/**
 * Course Syllabus — pick a course, check its modules section by section, publish.
 * Department Head / Trainer Managers / TLs (and Admin) edit and publish; everyone else sees
 * published syllabi only. The server decides who may edit (canEdit on each record).
 */
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const fmt = (d) => { if (!d) return ''; const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const inputCls = 'px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';
const STATUS = {
  none: { label: 'No syllabus yet', cls: 'text-slate-600', dot: 'bg-slate-300' },
  draft: { label: 'Not published', cls: 'text-amber-800', dot: 'bg-amber-500' },
  changed: { label: 'Changes not published', cls: 'text-sky-800', dot: 'bg-sky-500' },
  published: { label: 'Published', cls: 'text-emerald-700', dot: 'bg-emerald-600' }
};

export default function CourseSyllabusBoard({ courseOptions = [], readOnly = false, roleType = '' }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState('');
  const [filter, setFilter] = useState('all'); // all | todo | published | none
  const [q, setQ] = useState('');
  const [view, setView] = useState('courses'); // courses | table | master
  const [masterDirty, setMasterDirty] = useState(false);
  const [edit, setEdit] = useState(null); // [{ name, topics }] while editing, else null
  const [openTopics, setOpenTopics] = useState({});
  const [newCourse, setNewCourse] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const flash = (text, bad = false) => { setToast({ text, bad }); setTimeout(() => setToast(null), bad ? 7000 : 5000); };

  const load = useCallback(async () => {
    try { const data = await getAllCourseSyllabi({ overview: 1 }); setList(Array.isArray(data) ? data : []); setError(''); }
    catch (e) { setError(errOf(e, 'Could not load the syllabi')); setList((l) => l || []); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const canEdit = !readOnly && (list || []).some((c) => c.canEdit);
  const canAllocate = canEdit && (list || []).some((c) => c.canAllocate);
  const mine = useMemo(() => new Set(courseOptions.map(keyOf)), [courseOptions]);

  const rows = useMemo(() => {
    const normMods = (arr) => (arr || []).filter((m) => m?.name).map((m) => ({ ...m, topics: Array.isArray(m.topics) ? m.topics : [] }));
    const sig = (mods) => mods.map((m) => `${m.name}\t${(m.topics || []).join('|')}\t${m.day || ''}\t${m.hours || ''}`).join('\n');
    const out = (list || []).map((c) => {
      const publishedMods = normMods(c.modules);
      const draftMods = canEdit && Array.isArray(c.draftModules) ? normMods(c.draftModules) : publishedMods;
      const published = publishedMods.map((m) => m.name);
      const draft = draftMods.map((m) => m.name);
      const same = sig(draftMods) === sig(publishedMods);
      return {
        key: c.courseKey || keyOf(c.course), course: c.course, published, draft, publishedMods, draftMods, batches: c.batchCount || 0,
        status: published.length ? (same ? 'published' : 'changed') : draft.length ? 'draft' : 'none',
        at: c.publishedAt, by: c.publishedBy, trainers: c.allocatedTo || []
      };
    }).filter((r) => canEdit || r.published.length);
    if (canEdit && picked && !out.some((r) => r.key === keyOf(picked))) {
      out.push({ key: keyOf(picked), course: picked, published: [], draft: [], publishedMods: [], draftMods: [], batches: 0, status: 'none', trainers: [] });
    }
    // Courses with running batches first (for a trainer: the courses of their own batches)
    const first = (r) => (canEdit ? r.batches : mine.has(r.key) ? 1 : 0);
    return out.sort((a, b) => first(b) - first(a) || a.course.localeCompare(b.course));
  }, [list, canEdit, picked, mine]);

  const inFilter = (r, f) => f === 'all' || (f === 'todo' ? ['draft', 'changed'].includes(r.status) : r.status === f);
  const needle = q.trim().toLowerCase();
  const hit = (s) => String(s).toLowerCase().includes(needle);
  const shown = rows.filter((r) => inFilter(r, filter) && (!needle || hit(r.course) || r.draftMods.some((m) => hit(m.name) || m.topics.some(hit))));
  const sel = rows.find((r) => r.key === keyOf(picked)) || shown[0] || null;
  const modList = edit || sel?.draftMods || [];
  const names = useMemo(() => modList.map((m) => m.name), [modList]);
  const groups = useMemo(() => groupModules(names), [names]);
  const sigMods = (mods) => (mods || []).map((m) => `${m.name}\t${(m.topics || []).join('|')}`).join('\n');
  const dirty = Boolean(edit && sel && sigMods(edit) !== sigMods(sel.draftMods));
  const added = sel ? sel.draft.filter((n) => !sel.published.some((p) => p.toLowerCase() === n.toLowerCase())) : [];
  const removed = sel ? sel.published.filter((n) => !sel.draft.some((p) => p.toLowerCase() === n.toLowerCase())) : [];
  const matches = needle && !edit ? names.filter(hit) : [];

  const open = (course) => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    setEdit(null); setPicked(course); setView('courses');
  };

  // ---- editing (nothing is saved until "Save draft") ----
  const change = (fn) => setEdit((prev) => fn(prev.map((m) => ({ ...m, topics: [...(m.topics || [])] }))));
  const taken = (name, except = -1) => names.some((n, i) => i !== except && n.trim().toLowerCase() === name.trim().toLowerCase());
  const rename = (item, section, title) => {
    if (!title.trim() || title.trim() === item.title) return;
    const name = moduleName(section, title).slice(0, 160);
    if (taken(name, item.index)) { flash('That module is already in this syllabus.', true); return; }
    change((l) => { l[item.index].name = name; return l; });
  };
  const moveItem = (group, pos, dir) => change((l) => {
    const a = group.items[pos].index, b = group.items[pos + dir].index;
    [l[a], l[b]] = [l[b], l[a]];
    return l;
  });
  const addTo = (section, title, group) => {
    const name = moduleName(section, title).slice(0, 160);
    if (!title.trim()) return false;
    if (taken(name)) { flash('That module is already in this syllabus.', true); return false; }
    const at = group ? group.items[group.items.length - 1].index + 1 : names.length;
    change((l) => { l.splice(at, 0, { name, topics: [], ...(l.some((m) => m.track) ? { track: 'day', hours: 2, days: 1 } : {}) }); return l; });
    return true;
  };
  const addTopic = (modIdx, topicTitle) => {
    const clean = String(topicTitle || '').trim().slice(0, 160);
    if (!clean) return false;
    const existing = modList[modIdx]?.topics || [];
    if (existing.some((t) => t.trim().toLowerCase() === clean.toLowerCase())) {
      flash('That topic is already in this module.', true);
      return false;
    }
    change((l) => { l[modIdx].topics.push(clean); return l; });
    return true;
  };
  const renameTopic = (modIdx, topicIdx, nextTitle) => {
    const clean = String(nextTitle || '').trim().slice(0, 160);
    const cur = modList[modIdx]?.topics?.[topicIdx];
    if (!clean || clean === cur) return;
    if ((modList[modIdx]?.topics || []).some((t, i) => i !== topicIdx && t.trim().toLowerCase() === clean.toLowerCase())) {
      flash('That topic is already in this module.', true);
      return;
    }
    change((l) => { l[modIdx].topics[topicIdx] = clean; return l; });
  };
  const removeTopic = (modIdx, topicIdx) => change((l) => {
    l[modIdx].topics.splice(topicIdx, 1);
    return l;
  });

  const save = async () => {
    setBusy(true);
    try {
      await saveCourseSyllabus({ course: sel.course, modules: edit.map((m) => ({ ...m, topics: m.topics || [] })), userRole: roleType || undefined });
      setPicked(sel.course); await load(); setEdit(null);
      flash('Draft saved. Trainers and students will see it after you publish.');
    } catch (e) { flash(errOf(e, 'Could not save the draft'), true); }
    setBusy(false);
  };
  const publish = async () => {
    setBusy(true);
    try {
      const doc = await publishCourseSyllabus({ course: sel.course, modules: sel.draftMods.map((m) => ({ ...m, topics: m.topics || [] })) });
      const a = doc?.applied || {};
      setPicked(sel.course); setConfirming(false); await load();
      flash(`${sel.course} is published to ${plural(a.batches || 0, 'batch', 'batches')} and ${plural(a.students || 0, 'student')}.`);
    } catch (e) { setConfirming(false); flash(errOf(e, 'Could not publish the syllabus'), true); }
    setBusy(false);
  };

  const allocateCurrent = async () => {
    if (!window.confirm('Allocate every published syllabus to the trainers who are teaching that course now? Trainers already allocated stay as they are.')) return;
    setBusy(true);
    try {
      const r = await allocateCurrentSyllabi();
      await load();
      flash(r.trainers ? `${plural(r.courses, 'syllabus', 'syllabi')} allocated to ${plural(r.trainers, 'trainer')}.` : 'All trainers teaching now already have their syllabus.');
    } catch (e) { flash(errOf(e, 'Could not allocate the syllabi'), true); }
    setBusy(false);
  };

  const download = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Course', 'Module No.', 'Module', 'Topics', 'Status', 'Last published', 'Published by']];
    rows.forEach((r) => (r.draftMods.length ? r.draftMods : [{ name: '', topics: [] }]).forEach((m, i) => lines.push([r.course, m.name ? i + 1 : '', m.name, (m.topics || []).join('; '), STATUS[r.status].label, fmt(r.at), r.by || ''])));
    const blob = new Blob(['\ufeff' + lines.map((l) => l.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'Course_Syllabus_All_Courses.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (!list) return <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">Loading syllabi…</div>;

  // Courses that have a syllabus or batches, then the rest of the portal's course list
  const courseChoices = [...rows.map((r) => r.course), ...COURSE_CATEGORIES.flatMap((cat) => cat.courses).filter((c) => !rows.some((r) => r.key === keyOf(c.code) || r.key === keyOf(c.name))).map((c) => c.code)];
  const FILTERS = [['all', 'All courses'], ['todo', 'Waiting to publish'], ['published', 'Published'], ['none', 'No syllabus yet']];
  const batchText = (r) => (r.batches ? plural(r.batches, 'running batch', 'running batches') : 'No running batches');

  return (
    <div className="space-y-4 text-slate-900 font-montserrat">
      {toast && <div role="status" className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] max-w-[92vw] px-4 py-3 rounded-xl text-sm font-semibold text-white shadow-lg ${toast.bad ? 'bg-rose-700' : 'bg-slate-900'}`}>{toast.text}</div>}
      {error && <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">{error}<button type="button" onClick={load} className="font-bold underline cursor-pointer">Try again</button></div>}

      {/* Filters and tools */}
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && view !== 'master' && FILTERS.map(([k, label]) => {
          const n = rows.filter((r) => inFilter(r, k)).length;
          return (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); if (sel && !rows.some((r) => r.key === sel.key && inFilter(r, k)) && !edit) setPicked(''); }}
              className={`px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer ${filter === k ? 'bg-teal-700 border-teal-700 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-teal-400'}`}>
              {label} <span className={filter === k ? 'text-teal-100' : 'text-slate-500'}>{n}</span>
            </button>
          );
        })}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70" role="group" aria-label="Change view">
            {[['courses', 'Courses', LayoutGrid], ['table', 'Table', Table2], ...(canEdit ? [['master', 'Course Master', ListChecks]] : [])].map(([k, label, Icon]) => (
              <button key={k} type="button" onClick={() => { if (k === view) return; if ((dirty || masterDirty) && !window.confirm('You have unsaved changes. Leave without saving?')) return; setEdit(null); setView(k); }} aria-pressed={view === k}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${view === k ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}><Icon className="w-3.5 h-3.5" />{label}</button>
            ))}
          </div>
          {canAllocate && <button type="button" disabled={busy} onClick={allocateCurrent} className="px-3 py-2 rounded-lg border border-teal-300 bg-teal-50 text-xs font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-50 cursor-pointer">Allocate to current trainers</button>}
          <button type="button" onClick={load} title="Refresh" aria-label="Refresh" className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"><RefreshCw className="w-4 h-4" /></button>
          <button type="button" onClick={download} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"><Download className="w-3.5 h-3.5" />Download sheet</button>
        </div>
      </div>

      {view === 'master' ? (
        <SyllabusMaster courseChoices={courseChoices} onSent={load} onDirty={setMasterDirty} onOpenCourse={(c) => { setFilter('all'); setQ(''); setEdit(null); setPicked(c); setView('courses'); }} />
      ) : view === 'table' ? (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-auto max-h-[560px]">
          <table className="w-full text-sm min-w-[680px]">
            <thead className="sticky top-0 bg-sky-50 text-left text-xs text-slate-600"><tr>
              <th className="px-4 py-3 font-bold">Course</th><th className="px-4 py-3 font-bold">Status</th><th className="px-4 py-3 font-bold text-right">Modules</th>{canEdit && <th className="px-4 py-3 font-bold text-right">Running batches</th>}{canEdit && <th className="px-4 py-3 font-bold text-right">Trainers allocated</th>}<th className="px-4 py-3 font-bold">Last published</th><th className="px-4 py-3" />
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.key} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-bold">{r.course}</td>
                  <td className={`px-4 py-3 font-semibold ${STATUS[r.status].cls}`}><span className={`inline-block w-2 h-2 rounded-full mr-2 ${STATUS[r.status].dot}`} />{STATUS[r.status].label}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.draft.length}</td>{canEdit && <td className="px-4 py-3 text-right tabular-nums">{r.batches}</td>}{canEdit && <td className="px-4 py-3 text-right tabular-nums">{r.trainers.length}</td>}
                  <td className="px-4 py-3 text-slate-600">{r.published.length ? [fmt(r.at), r.by].filter(Boolean).join(' by ') : 'Never'}</td>
                  <td className="px-4 py-3 text-right"><button type="button" onClick={() => open(r.course)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-teal-800 hover:bg-teal-50 cursor-pointer">Open</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-600">No courses here.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-4 items-start">
          {/* 1. Pick a course */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 lg:sticky lg:top-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search course or module" placeholder="Search course or module" className={`${inputCls} w-full !pl-9`} />
            </div>
            <div className="mt-2 max-h-56 lg:max-h-[440px] overflow-y-auto space-y-1">
              {shown.map((r) => {
                const on = sel?.key === r.key;
                return (
                  <button key={r.key} type="button" aria-pressed={on} onClick={() => { if (!on) open(r.course); }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border cursor-pointer ${on ? 'bg-teal-50 border-teal-300' : 'border-transparent hover:bg-slate-50'}`}>
                    <span className="block text-sm font-bold leading-snug">{r.course}</span>
                    <span className={`flex items-center gap-1.5 mt-1 text-xs font-semibold ${STATUS[r.status].cls}`}><span className={`w-2 h-2 rounded-full shrink-0 ${STATUS[r.status].dot}`} />{STATUS[r.status].label}</span>
                    <span className="block mt-0.5 text-xs text-slate-600">{plural(r.draft.length, 'module')}{canEdit && r.batches ? `, ${batchText(r)}` : ''}{!canEdit && mine.has(r.key) ? ', your batch' : ''}</span>
                  </button>
                );
              })}
              {!shown.length && <p className="px-3 py-6 text-sm text-slate-600 text-center">{needle ? `Nothing matches "${q}".` : canEdit ? 'No courses here.' : roleType === 'trainer' ? 'No syllabus is allocated to you yet. Ask your Trainer Manager or the Head of Training.' : 'No syllabus has been published yet.'}</p>}
            </div>
            {canEdit && (
              <div className="mt-2 pt-3 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="syllabus-new-course">Add a syllabus for another course</label>
                <select id="syllabus-new-course" value={newCourse} onChange={(e) => { if (e.target.value) { setFilter('all'); setQ(''); open(e.target.value); } setNewCourse(''); }} className={`${inputCls} w-full`}>
                  <option value="">Select course</option>
                  {COURSE_CATEGORIES.map((cat) => {
                    const free = cat.courses.filter((c) => !rows.some((r) => r.key === keyOf(c.code) || r.key === keyOf(c.name)));
                    return free.length ? <optgroup key={cat.category} label={cat.title}>{free.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</optgroup> : null;
                  })}
                </select>
              </div>
            )}
          </div>

          {/* 2. Check the modules · 3. Publish */}
          {sel ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-extrabold leading-snug">{sel.course}</h3>
                  <p className="text-sm text-slate-600 mt-0.5">{plural(names.length, 'module')}{groups.length > 1 ? ` in ${groups.length} sections` : ''}{canEdit ? `. ${batchText(sel)}` : ''}</p>
                </div>
                {canEdit && !edit && <button type="button" onClick={() => setEdit(sel.draftMods.map((m) => ({ ...m, topics: [...(m.topics || [])] })))} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"><Edit3 className="w-4 h-4" />Edit modules</button>}
              </div>

              {canEdit && !edit && sel.status !== 'none' && (
                <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${{ draft: 'bg-amber-50 border-amber-200', changed: 'bg-sky-50 border-sky-200', published: 'bg-emerald-50 border-emerald-200' }[sel.status]}`}>
                  {sel.status === 'published' ? <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" /> : sel.status === 'draft' ? <AlertCircle className="w-5 h-5 text-amber-700 shrink-0" /> : <Clock className="w-5 h-5 text-sky-700 shrink-0" />}
                  <div className="flex-1 min-w-[200px]">
                    <div className="text-sm font-bold">{{ draft: 'Not published yet', changed: 'Your latest changes are not published', published: 'Published' }[sel.status]}</div>
                    <div className="text-sm text-slate-700">
                      {sel.status === 'draft' && 'Trainers and students cannot see this syllabus.'}
                      {sel.status === 'changed' && `Trainers and students still see the old version. ${added.length} added, ${removed.length} removed${!added.length && !removed.length ? ' (order changed)' : ''}.`}
                      {sel.status === 'published' && `Students and allocated trainers see this syllabus${sel.at ? ` since ${fmt(sel.at)}` : ''}${sel.by ? `. Published by ${sel.by}` : ''}.`}
                    </div>
                  </div>
                  {sel.status !== 'published' && <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold cursor-pointer"><Send className="w-4 h-4" />Publish syllabus</button>}
                </div>
              )}

              {canEdit && !edit && sel.published.length > 0 && (
                <SyllabusAllocation key={`alloc-${sel.key}`} course={sel.course} allocatedTo={sel.trainers} canAllocate={canAllocate} onSaved={load} flash={flash} />
              )}

              {matches.length > 0 && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                  <div className="text-sm font-bold">{plural(matches.length, 'module matches', 'modules match')} "{q.trim()}"</div>
                  <ul className="mt-1 text-sm text-slate-700 space-y-0.5 max-h-40 overflow-y-auto">{matches.map((m) => <li key={m}>{names.indexOf(m) + 1}. {m}</li>)}</ul>
                </div>
              )}

              {!names.length && !edit && <p className="py-6 text-center text-sm text-slate-600">{canEdit ? 'This course has no modules yet. Click "Edit modules" to add them.' : 'No modules yet.'}</p>}

              {edit ? (
                <>
                  <p className="text-sm text-slate-600">Click a module name to change it. Nothing changes for trainers or students until you save and publish.</p>
                  <SyllabusSections key={`edit-${sel.key}`} groups={groups}
                    renderItem={(item, g) => {
                      const pos = g.items.indexOf(item);
                      const icon = 'p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-default';
                      const modObj = modList[item.index] || { name: item.name, topics: [] };
                      const topics = modObj.topics || [];
                      const tKey = `edit-${sel.key}-${item.index}`;
                      const isTopicsOpen = Boolean(openTopics[tKey]);
                      return (
                        <div className="py-1.5">
                          <div className="flex items-center gap-2">
                            <span className="w-7 text-right text-xs font-semibold text-slate-500 tabular-nums shrink-0">{item.index + 1}</span>
                            <input key={item.name} defaultValue={item.title} aria-label={`Module ${item.index + 1}`} maxLength={150} onBlur={(e) => { rename(item, g.section, e.target.value); if (!e.target.value.trim()) e.target.value = item.title; }} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none text-sm bg-transparent focus:bg-white" />
                            <button type="button" onClick={() => setOpenTopics((p) => ({ ...p, [tKey]: !p[tKey] }))}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-200 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                              <span>{topics.length} {topics.length === 1 ? 'topic' : 'topics'}</span>
                              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isTopicsOpen ? 'rotate-180' : ''}`} />
                            </button>
                            <button type="button" className={icon} disabled={pos === 0} onClick={() => moveItem(g, pos, -1)} aria-label="Move up" title="Move up"><ArrowUp className="w-4 h-4" /></button>
                            <button type="button" className={icon} disabled={pos === g.items.length - 1} onClick={() => moveItem(g, pos, 1)} aria-label="Move down" title="Move down"><ArrowDown className="w-4 h-4" /></button>
                            <button type="button" className={`${icon} hover:!text-rose-700 hover:!bg-rose-50`} onClick={() => change((l) => l.filter((_, i) => i !== item.index))} aria-label="Remove module" title="Remove module"><Trash2 className="w-4 h-4" /></button>
                          </div>
                          {isTopicsOpen && (
                            <div className="ml-9 mt-2 mb-1 pl-3 border-l-2 border-teal-200 space-y-1.5">
                              {topics.map((tp, ti) => (
                                <div key={`${ti}-${tp}`} className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-semibold text-slate-400 w-5 text-right tabular-nums">{ti + 1}.</span>
                                  <input
                                    defaultValue={tp}
                                    aria-label={`Topic ${ti + 1}`}
                                    maxLength={150}
                                    onBlur={(e) => { renameTopic(item.index, ti, e.target.value); if (!e.target.value.trim()) e.target.value = tp; }}
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                                    className="flex-1 min-w-0 px-2 py-1 rounded border border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none text-xs bg-slate-50/70 focus:bg-white"
                                  />
                                  <button type="button" onClick={() => removeTopic(item.index, ti)} className="p-1 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer" title="Remove topic"><Trash2 className="w-3.5 h-3.5" /></button>
                                </div>
                              ))}
                              <AddTopic onAdd={(t) => addTopic(item.index, t)} />
                            </div>
                          )}
                        </div>
                      );
                    }}
                    renderFooter={(g) => <AddModule label={`Add a module to ${g.section}`} onAdd={(t) => addTo(g.section, t, g)} />} />
                  <AddSection onAdd={(s, t) => addTo(s, t, groups.find((g) => g.section.toLowerCase() === s.toLowerCase()))} />
                  <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-2 bg-white border border-slate-200 shadow-md rounded-xl px-4 py-3">
                    <span className="mr-auto text-sm font-semibold text-slate-700">{dirty ? 'You have unsaved changes' : 'No changes yet'}</span>
                    <button type="button" disabled={busy} onClick={() => { if (!dirty || window.confirm('Discard your changes?')) setEdit(null); }} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
                    <button type="button" disabled={busy} onClick={() => (dirty ? save() : flash('There are no changes to save.'))} className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold disabled:opacity-40 cursor-pointer disabled:cursor-default">{busy ? 'Saving…' : 'Save draft'}</button>
                  </div>
                </>
              ) : (
                <SyllabusSections key={`view-${sel.key}`} groups={groups} columns
                  renderItem={(item) => {
                    const modObj = modList[item.index] || { name: item.name, topics: [] };
                    const topics = modObj.topics || [];
                    const tKey = `view-${sel.key}-${item.index}`;
                    const isTopicsOpen = Boolean(openTopics[tKey]);
                    return (
                      <div className="py-1.5 text-sm">
                        <div className="flex items-start gap-3">
                          <span className="w-7 text-right text-xs leading-5 font-semibold text-slate-500 tabular-nums shrink-0">{item.index + 1}</span>
                          <div className="flex-1 min-w-0">
                            <div className="leading-5 text-slate-800 font-medium">{item.title}</div>
                            <DayTag m={modObj} />
                            {topics.length > 0 && (
                              <div className="mt-1">
                                <button
                                  type="button"
                                  aria-expanded={isTopicsOpen}
                                  onClick={() => setOpenTopics((p) => ({ ...p, [tKey]: !p[tKey] }))}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-200 text-xs font-semibold text-slate-600 hover:text-teal-800 cursor-pointer transition-colors"
                                >
                                  <span>{topics.length} {topics.length === 1 ? 'topic' : 'topics'}</span>
                                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isTopicsOpen ? 'rotate-180' : ''}`} />
                                </button>
                                {isTopicsOpen && (
                                  <ul className="mt-1.5 pl-2.5 border-l-2 border-teal-200 space-y-1 text-xs text-slate-600">
                                    {topics.map((tp, ti) => (
                                      <li key={ti} className="leading-snug">{ti + 1}. {tp}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }} />
              )}
            </div>
          ) : <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">Pick a course to see its syllabus.</div>}
        </div>
      )}

      {confirming && sel && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="publish-title">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
            <h3 id="publish-title" className="text-lg font-extrabold">Publish {sel.course}?</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-700 list-disc pl-5">
              <li>{sel.batches ? `${plural(sel.batches, 'running batch gets', 'running batches get')} these ${sel.draft.length} modules.` : `No batch is running now. New batches will get these ${sel.draft.length} modules.`}</li>
              <li>Students see it in My Syllabus. Trainers see it only when it is allocated to them.</li>
              <li>Modules already marked done stay done if the name is the same.</li>
            </ul>
            {removed.length > 0 && <p className="mt-3 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{plural(removed.length, 'module')} from the published version will be removed. Any "done" marks on {removed.length === 1 ? 'it' : 'them'} are lost.</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
              <button type="button" autoFocus disabled={busy} onClick={publish} className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold disabled:opacity-50 cursor-pointer">{busy ? 'Publishing…' : 'Publish syllabus'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AddTopic({ onAdd }) {
  const [v, setV] = useState('');
  return (
    <div className="flex gap-1.5 pt-1">
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (onAdd(v)) setV(''); } }}
        aria-label="Add topic"
        placeholder="Add a topic under this module"
        maxLength={150}
        className="flex-1 min-w-0 px-2.5 py-1 rounded-md border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 bg-white"
      />
      <button
        type="button"
        disabled={!v.trim()}
        onClick={() => { if (onAdd(v)) setV(''); }}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold disabled:opacity-40 cursor-pointer disabled:cursor-default"
      >
        <Plus className="w-3 h-3" />Add topic
      </button>
    </div>
  );
}

function AddModule({ label, onAdd }) {
  const [v, setV] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (onAdd(v)) setV(''); }} className="flex gap-2 py-2">
      <input value={v} onChange={(e) => setV(e.target.value)} aria-label={label} placeholder={label} maxLength={110} className={`${inputCls} flex-1 min-w-0`} />
      <button type="submit" disabled={!v.trim()} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-sm font-bold disabled:opacity-40 cursor-pointer disabled:cursor-default"><Plus className="w-4 h-4" />Add</button>
    </form>
  );
}

function AddSection({ onAdd }) {
  const [s, setS] = useState('');
  const [t, setT] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (onAdd(s.trim(), t)) { setS(''); setT(''); } }} className="rounded-xl border border-dashed border-slate-300 p-4">
      <div className="text-sm font-bold mb-2">Add a new section</div>
      <div className="flex flex-wrap gap-2">
        <input value={s} onChange={(e) => setS(e.target.value)} aria-label="Section name" placeholder="Section name, e.g. Anatomy" maxLength={45} className={`${inputCls} flex-1 min-w-[160px]`} />
        <input value={t} onChange={(e) => setT(e.target.value)} aria-label="First module" placeholder="First module, e.g. Digestive System" maxLength={110} className={`${inputCls} flex-1 min-w-[180px]`} />
        <button type="submit" disabled={s.trim().length < 2 || !t.trim()} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-sm font-bold disabled:opacity-40 cursor-pointer disabled:cursor-default"><Plus className="w-4 h-4" />Add section</button>
      </div>
    </form>
  );
}
