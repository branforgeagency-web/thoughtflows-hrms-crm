import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Plus, Trash2, ArrowUp, ArrowDown, RefreshCw, ShieldCheck, Eye, Lock, ChevronDown, Edit3, Search, Download, Table2, LayoutGrid } from 'lucide-react';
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
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-y-auto max-h-[420px] bg-white shadow-xs">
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

      {/* All courses and their modules — course picker or compact table */}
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

// "Anatomy – Urinary System" → section "Anatomy", title "Urinary System". Modules without a
// section are collected, so a long syllabus reads as a few short groups.
function groupModules(names) {
  const groups = [];
  const add = (section, item) => {
    const g = groups.find((x) => x.section === section);
    if (g) g.items.push(item); else groups.push({ section, items: [item] });
  };
  names.forEach((name, i) => {
    const m = name.match(/^(.{2,50}?)\s+[\u2013\u2014]\s+(.+)$/);
    if (m) add(m[1].trim(), { no: i + 1, title: m[2].trim(), name });
    else if (/^live chart coding/i.test(name)) add('Live Chart Coding', { no: i + 1, title: name, name });
    else if (/^(mock|practice|final)\b|\b(revision|interview|exam)\b/i.test(name)) add('Revision & Exams', { no: i + 1, title: name, name });
    else add('Other topics', { no: i + 1, title: name, name });
  });
  // Few modules, or names that do not really form sections: one plain list
  if (names.length <= 8 || groups.length === 1 || groups.length > names.length / 2) {
    return [{ section: 'All modules', items: names.map((name, i) => ({ no: i + 1, title: name, name })) }];
  }
  return groups;
}

// Every course with its modules. Two views, both short: "Courses" (pick a course, then a
// section) and "Table" (one row per course). Downloadable as a sheet (Excel / Google Sheets).
function AllSyllabiTable({ list, current, isManager, onOpen }) {
  const [q, setQ] = useState('');
  const [view, setView] = useState('courses'); // 'courses' | 'table'
  const [picked, setPicked] = useState('');
  const [section, setSection] = useState('');
  const fmt = (d) => { if (!d) return '—'; const x = new Date(d); return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const rows = useMemo(() => list.map((c) => {
    const published = (c.modules || []).map((m) => m.name).filter(Boolean);
    const draft = (c.draftModules || []).map((m) => m.name).filter(Boolean);
    // Not published yet: show the draft so the view is never empty for a configured course
    const modules = published.length ? published : draft;
    const status = !published.length ? 'Draft' : c.hasUnpublishedChanges ? 'Changes not published' : 'Published';
    return { course: c.course, modules, groups: groupModules(modules), status, at: c.publishedAt, by: c.publishedBy };
  }), [list]);
  const needle = q.trim().toLowerCase();
  const hit = (s) => s.toLowerCase().includes(needle);
  const shown = rows.filter((r) => !needle || hit(r.course) || r.modules.some(hit));
  const totalModules = rows.reduce((n, r) => n + r.modules.length, 0);

  const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const sel = shown.find((r) => same(r.course, picked)) || shown.find((r) => same(r.course, current)) || shown[0] || null;
  const group = sel ? sel.groups.find((g) => g.section === section) || sel.groups[0] : null;
  const matches = sel && needle ? sel.groups.flatMap((g) => g.items).filter((m) => hit(m.name)).sort((a, b) => a.no - b.no) : [];
  const items = matches.length ? matches : group?.items || [];

  const pick = (course, sec = '') => { setPicked(course); setSection(sec); };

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
  const dot = (st) => (st === 'Published' ? 'bg-emerald-500' : st === 'Draft' ? 'bg-amber-400' : 'bg-sky-500');
  const openBtn = (course) => (
    <button type="button" onClick={() => onOpen(course)}
      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50 shrink-0">
      {isManager ? <><Edit3 className="w-3 h-3" />Edit</> : <><Eye className="w-3 h-3" />Open</>}
    </button>
  );
  const none = <div className="px-3 py-10 text-center text-xs text-slate-500 border border-slate-200 rounded-xl">No course or module matches "{q}".</div>;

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
        <div className="inline-flex p-0.5 rounded-lg bg-slate-100" role="group" aria-label="Change view">
          {[['courses', 'Courses', LayoutGrid], ['table', 'Table', Table2]].map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => setView(k)} aria-pressed={view === k}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold ${view === k ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>
        <button type="button" onClick={download} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f766e] hover:bg-[#115e59] text-white text-xs font-bold">
          <Download className="w-3.5 h-3.5" />Download sheet
        </button>
      </div>

      {!shown.length ? none : view === 'courses' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] border border-slate-200 rounded-xl overflow-hidden lg:h-[460px]">
          {/* Courses */}
          <div className="max-h-44 lg:max-h-none overflow-y-auto bg-slate-50 border-b lg:border-b-0 lg:border-r border-slate-200 p-2 space-y-1">
            {shown.map((r) => {
              const on = sel && r.course === sel.course;
              return (
                <button key={r.course} type="button" onClick={() => pick(r.course)} aria-pressed={on} title={r.status}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs ${on ? 'bg-teal-700 text-white' : 'text-slate-800 hover:bg-white'}`}>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dot(r.status)}`} />
                  <span className="flex-1 min-w-0 font-bold leading-snug">{r.course}</span>
                  <span className={`text-[11px] font-bold shrink-0 ${on ? 'text-teal-50' : 'text-slate-500'}`}>{r.modules.length}</span>
                </button>
              );
            })}
          </div>

          {/* Modules of the picked course, one section at a time */}
          <div className="flex flex-col min-w-0 min-h-0 bg-white">
            <div className="p-3.5 border-b border-slate-100 space-y-3">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-extrabold text-slate-900">{sel.course}</div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[11px] text-slate-500">
                    <span className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold ${chip(sel.status)}`}>{sel.status}</span>
                    <span>{sel.modules.length} modules</span>
                    {sel.at && <span>Published {fmt(sel.at)}{sel.by ? ` by ${sel.by}` : ''}</span>}
                  </div>
                </div>
                {openBtn(sel.course)}
              </div>
              {matches.length > 0 ? (
                <div className="text-xs font-bold text-slate-700">{matches.length} {matches.length === 1 ? 'module matches' : 'modules match'} "{q.trim()}"</div>
              ) : sel.groups.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {sel.groups.map((g) => {
                    const on = g === group;
                    return (
                      <button key={g.section} type="button" onClick={() => pick(sel.course, g.section)} aria-pressed={on}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${on ? 'bg-teal-50 border-teal-600 text-teal-800' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'}`}>
                        {g.section} <span className={on ? 'text-teal-600' : 'text-slate-400'}>{g.items.length}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex-1 min-h-0 max-h-96 lg:max-h-none overflow-y-auto p-3.5">
              {!items.length ? <div className="text-xs text-slate-500">No modules yet</div> : (
                <ol className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-4 gap-y-1">
                  {items.map((m) => (
                    <li key={m.no} className="flex gap-2.5 py-1.5 text-xs">
                      <span className="shrink-0 w-7 h-5 rounded bg-teal-50 text-teal-700 text-[10.5px] font-bold flex items-center justify-center">{m.no}</span>
                      <span className="text-slate-800 leading-5">{matches.length ? m.name : m.title}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-auto max-h-[460px]">
          <table className="w-full text-xs min-w-[760px]">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 text-left text-[11px] font-bold text-slate-600">
                <th className="px-3 py-2.5 w-56">Course</th>
                <th className="px-3 py-2.5">Sections (click one to see its modules)</th>
                <th className="px-3 py-2.5 w-20 text-center">Modules</th>
                <th className="px-3 py-2.5 w-44">Status</th>
                <th className="px-3 py-2.5 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.course} className={`border-t border-slate-100 align-top ${same(r.course, current) ? 'bg-teal-50/50' : 'bg-white'}`}>
                  <td className="px-3 py-2.5 font-bold text-slate-900">{r.course}</td>
                  <td className="px-3 py-2.5">
                    {!r.modules.length ? <span className="text-slate-400">No modules yet</span> : (
                      <div className="flex flex-wrap gap-1">
                        {r.groups.map((g) => (
                          <button key={g.section} type="button" onClick={() => { pick(r.course, g.section); setView('courses'); }}
                            className="px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:border-teal-600 hover:text-teal-800">
                            {g.section} <span className="text-slate-400">{g.items.length}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-center font-extrabold text-slate-900">{r.modules.length}</td>
                  <td className="px-3 py-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded-full border text-[10.5px] font-bold ${chip(r.status)}`}>{r.status}</span>
                    {r.at && <div className="text-[10.5px] text-slate-500 mt-1">{fmt(r.at)}{r.by ? ` · ${r.by}` : ''}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right">{openBtn(r.course)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {isManager && <p className="text-[10.5px] text-slate-500">"Draft" = saved but never published · "Changes not published" = you see here what trainers see now; open the course to publish your latest changes.</p>}
    </div>
  );
}
