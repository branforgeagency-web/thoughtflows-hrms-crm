import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Plus, Trash2, ArrowUp, ArrowDown, RefreshCw, ShieldCheck, Eye, Lock, ChevronDown, Edit3, Search, Download, Table2 } from 'lucide-react';
import { getCourseSyllabus, getAllCourseSyllabi, saveCourseSyllabus, publishCourseSyllabus } from '../services/api';
import { COURSE_CATEGORIES, ALL_COURSES, TRAINER_COURSES } from '../constants/courses';

/**
 * CourseSyllabusBoard
 * 
 * Department Head, Trainer Managers, and Trainer TLs have permission to add, edit, reorder, save, and publish the course syllabus.
 * The resulting syllabus is visible (read-only) for Trainers.
 */
const errOf = (e, fb) => e?.response?.data?.error || e?.message || fb;
const inputCls = 'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white';

export default function CourseSyllabusBoard({
  courseOptions = [],
  currentUser = null,
  roleType = '',
  readOnly = false
}) {
  const [course, setCourse] = useState('CPC');
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [modules, setModules] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newModule, setNewModule] = useState('');
  const [toast, setToast] = useState('');
  const [existingCourses, setExistingCourses] = useState([]);
  const [meta, setMeta] = useState(null); // { status, publishedAt, publishedBy, publishedVersion, hasUnpublishedChanges, canEdit, published[] }
  const [publishing, setPublishing] = useState(false);

  // Compute all unique standard course names
  const allStandardCourseNames = useMemo(() => {
    const list = [];
    COURSE_CATEGORIES.forEach((cat) => {
      cat.courses.forEach((c) => {
        if (!list.includes(c.name)) list.push(c.name);
        if (c.code && !list.includes(c.code)) list.push(c.code);
      });
    });
    return list;
  }, []);

  // Additional custom courses found in DB that aren't in standard categories
  const extraCourses = useMemo(() => {
    return existingCourses
      .map((c) => c.course)
      .filter((name) => name && !allStandardCourseNames.includes(name));
  }, [existingCourses, allStandardCourseNames]);

  // Edit rights: the server says (Department Head / Trainer Manager / Trainer TL / Admin); the role check is only a fallback before it answers
  const isManager = Boolean(
    readOnly !== true && (typeof meta?.canEdit === 'boolean' ? meta.canEdit : (
      roleType === 'manager' ||
      roleType === 'head' ||
      roleType === 'tl' ||
      currentUser?.trainerRole === 'manager' ||
      currentUser?.trainerRole === 'head' ||
      currentUser?.trainerRole === 'tl' ||
      /trainer manager|training manager|training team lead|trainer team lead|team lead|trainer tl|training tl|department head of training|head of trainer|trainer head|training head|training team manager/i.test(currentUser?.role || '') ||
      String(currentUser?.email || '').toLowerCase().includes('.manager@') ||
      ['admin', 'leadership'].includes(currentUser?.department)
    ))
  );

  const flash = (m, ms = 3500) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const refreshExisting = useCallback(() => {
    getAllCourseSyllabi()
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        setExistingCourses(arr);
        setCourse((prev) => prev || (arr.length > 0 ? arr[0].course : 'CPC'));
      })
      .catch(() => {
        setCourse((prev) => prev || 'CPC');
      });
  }, []);

  useEffect(() => { refreshExisting(); }, [refreshExisting]);

  const loadCourse = useCallback(async (c) => {
    const name = String(c || '').trim();
    if (!name) { setModules([]); setDirty(false); return; }
    setLoading(true);
    try {
      const doc = await getCourseSyllabus(name);
      // Editors work on the draft; everyone else sees the published syllabus
      const list = doc?.canEdit && Array.isArray(doc?.draftModules) ? doc.draftModules : (doc?.modules || []);
      setModules(list.map((m) => ({ name: m.name })));
      setMeta({ ...doc, published: (doc?.modules || []).map((m) => m.name) });
      setDirty(false);
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not load this course')}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadCourse(course); }, [course, loadCourse]);

  const editModules = (fn) => {
    if (!isManager) return;
    setModules((prev) => fn([...prev]));
    setDirty(true);
  };

  const addModule = (e) => {
    e.preventDefault();
    if (!isManager) {
      flash('⚠ Only Department Head, Trainer Managers, and TLs can add syllabus modules.');
      return;
    }
    const name = newModule.trim();
    if (!name) return;
    if (modules.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
      flash('That module is already in the list');
      return;
    }
    editModules((list) => [...list, { name }]);
    setNewModule('');
  };

  const move = (i, dir) => {
    if (!isManager) return;
    editModules((list) => {
      const j = i + dir;
      if (j < 0 || j >= list.length) return list;
      [list[i], list[j]] = [list[j], list[i]];
      return list;
    });
  };

  const save = async () => {
    if (!isManager) {
      flash('⚠ Only Department Head, Trainer Managers, and TLs can save or update the syllabus.');
      return;
    }
    const name = course.trim();
    if (!name) { flash('Pick or type a course first'); return; }
    setSaving(true);
    try {
      const doc = await saveCourseSyllabus({ course: name, modules, userRole: roleType || currentUser?.trainerRole || undefined });
      setModules((doc?.draftModules || doc?.modules || []).map((m) => ({ name: m.name })));
      setMeta({ ...doc, published: (doc?.modules || []).map((m) => m.name) });
      setDirty(false);
      flash('✓ Draft saved — trainers still see the published syllabus until you click Publish');
      refreshExisting();
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not save the syllabus')}`, 5000);
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    const name = course.trim();
    if (!name || !modules.length) { flash('Add at least one module first'); return; }
    if (!window.confirm(`Publish the ${modules.length}-module syllabus for ${name}?\n\nEvery batch of this course gets this syllabus, students' progress % is recalculated and the batch trainers are notified. Progress already marked on modules with the same name is kept.`)) return;
    setPublishing(true);
    try {
      const doc = await publishCourseSyllabus({ course: name, modules });
      setModules((doc?.modules || []).map((m) => ({ name: m.name })));
      setMeta({ ...doc, published: (doc?.modules || []).map((m) => m.name) });
      setDirty(false);
      const a = doc?.applied || {};
      flash(`✓ Published to ${a.batches || 0} batch${a.batches === 1 ? '' : 'es'} · ${a.students || 0} students updated · ${a.trainersNotified || 0} trainer${a.trainersNotified === 1 ? '' : 's'} notified`, 6000);
      refreshExisting();
    } catch (e) {
      flash(`⚠ ${errOf(e, 'Could not publish the syllabus')}`, 5000);
    } finally {
      setPublishing(false);
    }
  };
  const unpublished = Boolean(dirty || meta?.hasUnpublishedChanges);

  return (
    <div className="bg-white border border-slate-200/90 rounded-3xl p-6 shadow-xs space-y-5 text-slate-900">
      {toast && (
        <div className="p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-between animate-in fade-in">
          <span>{toast}</span>
          <button onClick={() => setToast('')} className="text-slate-400 hover:text-white text-xs ml-2">✕</button>
        </div>
      )}

      {/* Header */}
      <div id="course-syllabus-top" className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-teal-600" />
            <span>Course Syllabus Master Curriculum</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {isManager
              ? 'As Department Head, Trainer Manager, or TL, you can add and configure the official syllabus for all courses. Trainers have view-only access.'
              : 'Official master syllabus configured by Department Head, Trainer Managers, and TLs. Trainers have view-only access.'}
          </p>
        </div>

        {isManager ? (
          <span className="text-[11px] font-mono font-bold bg-teal-50 text-teal-700 border border-teal-200 px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-xs">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
            <span>Full Edit Access · Head / Manager / TL</span>
          </span>
        ) : (
          <span className="text-[11px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-xs">
            <Eye className="w-3.5 h-3.5 text-blue-600" />
            <span>View-Only Mode · Trainers Only View</span>
          </span>
        )}
      </div>

      {/* Course Selection Dropdown */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider font-mono">
            Select Course from All Programmes
          </label>
          {isManager && (
            <button
              type="button"
              onClick={() => setIsCustomMode(!isCustomMode)}
              className="text-[11px] font-bold text-teal-700 hover:text-teal-900 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{isCustomMode ? '← Choose from Course List' : '+ Type Custom Course'}</span>
            </button>
          )}
        </div>

        <div className="flex gap-2">
          {isCustomMode ? (
            <input
              type="text"
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              placeholder="Type new course name (e.g. Specialty Cardiology Coding)..."
              className={inputCls}
              autoFocus
            />
          ) : (
            <div className="flex-1 relative">
              <select
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 font-bold focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600/20 bg-white cursor-pointer shadow-2xs appearance-none pr-9"
              >
                <option value="">— Select a Course from Academy Programmes —</option>

                {/* If custom or typed course not in standard list, show it */}
                {course && !allStandardCourseNames.includes(course) && (
                  <option value={course}>Current: {course}</option>
                )}

                {COURSE_CATEGORIES.map((cat) => (
                  <optgroup key={cat.category} label={`📚 ${cat.title}`}>
                    {cat.courses.map((c) => {
                      const optVal = c.name;
                      return (
                        <option key={c.code} value={optVal}>
                          {c.code !== c.name ? `${c.code} — ${c.name}` : c.name}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}

                {extraCourses.length > 0 && (
                  <optgroup label="📋 Other Courses with Syllabus">
                    {extraCourses.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </optgroup>
                )}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500">
                <ChevronDown className="w-4 h-4" />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => loadCourse(course)}
            className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0 cursor-pointer transition-colors"
            title="Reload Syllabus"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {existingCourses.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] font-bold text-slate-400 font-mono uppercase">Quick Select:</span>
            {existingCourses.map((c) => {
              const isSelected = course.toLowerCase() === (c.course || '').toLowerCase();
              return (
                <button
                  key={`quick-${c.courseKey || c.course}`}
                  type="button"
                  onClick={() => setCourse(c.course)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {c.course}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Syllabus Content */}
      {!course.trim() ? (
        <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
          Pick or type a course above to view its syllabus.
        </div>
      ) : loading ? (
        <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
          Loading course syllabus…
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700 px-1">
            <span>Course: <strong className="text-teal-700 font-extrabold">{course}</strong></span>
            <span className="bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full font-mono text-[11px]">
              {modules.length} {modules.length === 1 ? 'Module' : 'Modules'} Configured
            </span>
            {meta && (meta.published || []).length > 0 && (
              <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold">
                ✓ Published{meta.publishedVersion ? ` v${meta.publishedVersion}` : ''}{meta.publishedAt ? ` · ${new Date(meta.publishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}{meta.publishedBy ? ` · ${meta.publishedBy}` : ''}
              </span>
            )}
            {isManager && unpublished && (
              <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold">
                {(meta?.published || []).length ? 'Draft has unpublished changes' : 'Draft — not published yet'}
              </span>
            )}
          </div>

          {modules.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 bg-amber-50/50 rounded-2xl border border-amber-200/60">
              No syllabus modules have been added for <strong>{course}</strong> yet.
              {isManager && ' Use the input below to add the first module in teaching order.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden bg-white shadow-xs">
              {modules.map((m, i) => (
                <div key={`${m.name}-${i}`} className="flex items-center gap-3 px-3.5 py-3 text-xs hover:bg-slate-50/60 transition-colors">
                  <span className="w-6 h-6 rounded-lg bg-teal-100 text-teal-800 font-bold flex items-center justify-center text-[11px] shrink-0 font-mono">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0 font-semibold text-slate-900 truncate">
                    {m.name}
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                    Module {i + 1}
                  </span>
                  {isManager && (
                    <div className="flex items-center gap-1 shrink-0 ml-2">
                      <button
                        onClick={() => move(i, -1)}
                        disabled={i === 0}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-20 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => move(i, 1)}
                        disabled={i === modules.length - 1}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-20 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => editModules((list) => list.filter((_, k) => k !== i))}
                        className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer ml-1"
                        title="Remove module"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Head / Manager / TL: Add & Save Controls */}
          {isManager ? (
            <div className="space-y-3 pt-2">
              <form onSubmit={addModule} className="flex gap-2">
                <input
                  value={newModule}
                  onChange={(e) => setNewModule(e.target.value)}
                  placeholder="Type new module title (e.g. CPT Surgery — Integumentary System)…"
                  className={inputCls}
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-sm cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Module</span>
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  onClick={save}
                  disabled={!dirty || saving}
                  className="py-2.5 rounded-xl bg-white border border-teal-700 text-teal-800 hover:bg-teal-50 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
                >
                  {saving ? 'Saving draft…' : dirty ? 'Save draft' : '✓ Draft saved'}
                </button>
                <button
                  onClick={publish}
                  disabled={publishing || !modules.length || !unpublished}
                  className="py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-md shadow-teal-700/20 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
                >
                  {publishing ? 'Publishing…' : unpublished ? `Publish to all ${course} batches` : '✓ Published & up to date'}
                </button>
              </div>
              <p className="text-[10.5px] text-slate-500">Save draft keeps your changes private. <b>Publish</b> sends this syllabus to every batch of the course — trainers mark each module done as they teach it, and the batch's students are marked with it.</p>
            </div>
          ) : (
            <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center gap-2.5 text-xs text-slate-600 mt-2">
              <Lock className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                Only the <strong>Department Head, Trainer Managers, and TLs</strong> make and publish the course syllabus. Trainers have view-only access.
              </span>
            </div>
          )}
        </div>
      )}

      {/* All courses and their modules — one clear table */}
      {existingCourses.length > 0 && (
        <AllSyllabiTable
          list={existingCourses}
          current={course}
          isManager={isManager}
          onOpen={(name) => {
            setIsCustomMode(false);
            setCourse(name);
            setTimeout(() => document.getElementById('course-syllabus-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
          }}
        />
      )}
    </div>
  );
}

// Every course with its modules in order, status and last publish — searchable,
// expandable, and downloadable as a sheet (opens in Excel / Google Sheets).
function AllSyllabiTable({ list, current, isManager, onOpen }) {
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(true);
  const fmt = (d) => { if (!d) return '—'; const x = new Date(d); return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const rows = useMemo(() => list.map((c) => {
    const published = (c.modules || []).map((m) => m.name).filter(Boolean);
    const draft = (c.draftModules || []).map((m) => m.name).filter(Boolean);
    // Not published yet: show the draft so the table is never empty for a configured course
    const modules = published.length ? published : draft;
    const status = !published.length ? 'Draft' : c.hasUnpublishedChanges ? 'Changes not published' : 'Published';
    return { course: c.course, modules, status, at: c.publishedAt, by: c.publishedBy };
  }), [list]);
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => !needle || r.course.toLowerCase().includes(needle) || r.modules.some((m) => m.toLowerCase().includes(needle)));
  const totalModules = rows.reduce((n, r) => n + r.modules.length, 0);

  const download = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Course', 'Module No.', 'Module', 'Status', 'Last published', 'Published by']];
    rows.forEach((r) => (r.modules.length ? r.modules : ['']).forEach((m, i) => lines.push([r.course, m ? i + 1 : '', m, r.status, fmt(r.at), r.by || ''])));
    const blob = new Blob(['\ufeff' + lines.map((l) => l.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Course_Syllabus_All_Courses.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const chip = (st) => (st === 'Published'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : st === 'Draft' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-sky-50 text-sky-800 border-sky-200');

  return (
    <div className="pt-5 border-t border-slate-100 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 mr-auto">
          <Table2 className="w-4 h-4 text-teal-600" />
          <h4 className="text-sm font-extrabold text-slate-900">All Courses &amp; Modules</h4>
          <span className="text-[11px] text-slate-500">{rows.length} courses · {totalModules} modules</span>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search course or module"
            className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-56 focus:outline-none focus:border-teal-500" />
        </div>
        <button type="button" onClick={() => setShowAll((v) => !v)} className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">
          {showAll ? 'Show counts only' : 'Show all modules'}
        </button>
        <button type="button" onClick={download} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white text-xs font-bold">
          <Download className="w-3.5 h-3.5" />Download sheet
        </button>
      </div>

      <div className="border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-xs min-w-[760px]">
          <thead>
            <tr className="bg-slate-50 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wide">
              <th className="px-3 py-2.5 w-10">#</th>
              <th className="px-3 py-2.5 w-56">Course</th>
              <th className="px-3 py-2.5">Modules (in teaching order)</th>
              <th className="px-3 py-2.5 w-20 text-center">Modules</th>
              <th className="px-3 py-2.5 w-36">Status</th>
              <th className="px-3 py-2.5 w-24"></th>
            </tr>
          </thead>
          <tbody>
            {!shown.length && <tr><td colSpan={6} className="px-3 py-8 text-center text-slate-500">No course or module matches "{q}".</td></tr>}
            {shown.map((r, i) => {
              const isCurrent = String(current || '').toLowerCase() === String(r.course || '').toLowerCase();
              return (
                <tr key={r.course} className={`border-t border-slate-100 align-top ${isCurrent ? 'bg-teal-50/50' : i % 2 ? 'bg-slate-50/40' : 'bg-white'}`}>
                  <td className="px-3 py-3 font-bold text-slate-500">{i + 1}</td>
                  <td className="px-3 py-3">
                    <div className="font-bold text-slate-900">{r.course}</div>
                    {r.at && <div className="text-[10.5px] text-slate-400 mt-0.5">Published {fmt(r.at)}{r.by ? ` · ${r.by}` : ''}</div>}
                  </td>
                  <td className="px-3 py-3">
                    {!r.modules.length ? <span className="text-slate-400">No modules yet</span> : showAll ? (
                      <ol className="space-y-1">
                        {r.modules.map((m, k) => (
                          <li key={k} className="flex gap-2">
                            <span className="shrink-0 w-6 h-5 rounded bg-teal-50 text-teal-700 text-[10px] font-bold flex items-center justify-center">{k + 1}</span>
                            <span className={`text-slate-800 ${needle && m.toLowerCase().includes(needle) ? 'bg-yellow-100 rounded px-0.5' : ''}`}>{m}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <span className="text-slate-600">{r.modules.slice(0, 3).join(' · ')}{r.modules.length > 3 ? ` · +${r.modules.length - 3} more` : ''}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center font-extrabold text-slate-900">{r.modules.length}</td>
                  <td className="px-3 py-3"><span className={`inline-block px-2 py-0.5 rounded-full border text-[10.5px] font-bold ${chip(r.status)}`}>{r.status}</span></td>
                  <td className="px-3 py-3 text-right">
                    <button type="button" onClick={() => onOpen(r.course)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50">
                      {isManager ? <><Edit3 className="w-3 h-3" />Edit</> : <><Eye className="w-3 h-3" />Open</>}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {isManager && <p className="text-[10.5px] text-slate-500">"Draft" = saved but never published · "Changes not published" = the table shows what trainers see now; open the course to publish your latest changes.</p>}
    </div>
  );
}
