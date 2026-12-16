import React, { useEffect, useMemo, useState } from 'react';
import { X, Send, Users, Search, CheckCircle2, AlertCircle, Layers, BookOpen } from 'lucide-react';
import { getQuestionShareStudents, shareQuestionBankToStudents } from '../services/api';

const LEVELS = [
  { value: 1, label: 'Level 1 · Class Practice' },
  { value: 2, label: 'Level 2 · Exam 1' },
  { value: 3, label: 'Level 3 · Exam 2' }
];

export default function ShareQuestionsModal({ questionIds = [], onClose, onShared }) {
  const [course, setCourse] = useState('');
  const [courses, setCourses] = useState([]);
  const [level, setLevel] = useState(1);
  const [students, setStudents] = useState([]);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    getQuestionShareStudents({ course: course || undefined, level })
      .then((res) => {
        if (!alive) return;
        const cList = Array.isArray(res?.courses) ? res.courses : [];
        setCourses(cList);
        if (!course && cList.length) {
          setCourse(cList[0]);
          return;
        }
        const sList = Array.isArray(res?.students) ? res.students : [];
        setStudents(sList);
        setSelectedStudents((prev) => prev.filter((id) => sList.some((s) => s.studentId === id)));
      })
      .catch((e) => { if (alive) setError(e?.response?.data?.error || e?.message || 'Failed to load students'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [course, level]);

  const visibleStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) =>
      [s.name, s.studentId, s.batch, s.branch, s.course].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [students, search]);

  const allVisiblePicked = visibleStudents.length > 0 && visibleStudents.every((s) => selectedStudents.includes(s.studentId));

  const toggleAllVisible = () => {
    if (allVisiblePicked) {
      const visSet = new Set(visibleStudents.map((s) => s.studentId));
      setSelectedStudents((prev) => prev.filter((id) => !visSet.has(id)));
    } else {
      setSelectedStudents((prev) => [...new Set([...prev, ...visibleStudents.map((s) => s.studentId)])]);
    }
  };

  const handleShare = async (e) => {
    e.preventDefault();
    setError('');
    if (!course) { setError('Please select a course.'); return; }
    if (!selectedStudents.length) { setError('Please select at least one student.'); return; }
    setSubmitting(true);
    try {
      await shareQuestionBankToStudents({
        course,
        level,
        questionIds,
        studentIds: selectedStudents,
        title: title.trim(),
        notes: notes.trim()
      });
      setSuccess(`Shared ${questionIds.length} question(s) to ${selectedStudents.length} student(s) for ${course} (Level ${level}).`);
      setTimeout(() => {
        if (onShared) onShared({ count: questionIds.length, students: selectedStudents.length, course, level });
        onClose();
      }, 900);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || 'Failed to share questions');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Share Selected Questions</h3>
              <p className="text-[11px] text-slate-500">
                Only the <b>{questionIds.length}</b> selected question{questionIds.length === 1 ? '' : 's'} will be shared to the chosen students by level
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleShare} className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* Course + Level */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" /> Course *
              </label>
              <select
                value={course}
                onChange={(e) => { setCourse(e.target.value); setSelectedStudents([]); }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              >
                {courses.length === 0 && <option value="">Loading courses…</option>}
                {courses.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" /> Level *
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {LEVELS.map((lv) => (
                  <button
                    key={lv.value}
                    type="button"
                    onClick={() => setLevel(lv.value)}
                    className={`px-2 py-2 rounded-xl text-[11px] font-bold border transition cursor-pointer text-center ${
                      level === lv.value
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    L{lv.value}
                  </button>
                ))}
              </div>
              <div className="text-[10.5px] text-slate-500 mt-1">
                {LEVELS.find((l) => l.value === level)?.label}
              </div>
            </div>
          </div>

          {/* Title & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`Title (default: ${course || 'Course'} — Level ${level})`}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional instructions for students"
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Course-Related Students */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>{course || 'Course'} Students ({selectedStudents.length} selected)</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleAllVisible}
                  className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                >
                  {allVisiblePicked ? 'Unselect shown' : `Select all (${visibleStudents.length})`}
                </button>
              </div>
            </div>

            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student by name, ID, batch or branch…"
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {loading ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading {course} students…</div>
            ) : visibleStudents.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 py-5 px-3 text-center text-xs text-slate-500">
                No students found for {course || 'this course'}.
              </div>
            ) : (
              <div className="max-h-[220px] overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {visibleStudents.map((st) => {
                  const checked = selectedStudents.includes(st.studentId);
                  return (
                    <label
                      key={st.studentId}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer transition ${
                        checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => setSelectedStudents((prev) => (
                            e.target.checked ? [...prev, st.studentId] : prev.filter((id) => id !== st.studentId)
                          ))}
                          className="w-4 h-4 accent-indigo-600 rounded shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{st.name}</div>
                          <div className="text-[10.5px] text-slate-500 truncate">
                            {st.studentId}{st.batch ? ` · ${st.batch}` : ''}{st.branch ? ` · ${st.branch}` : ''}
                          </div>
                        </div>
                      </div>
                      {level > 1 && (
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                          st.previousPassed
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                          {st.previousPassed ? `L${level - 1} Passed (${st.previousScore})` : `L${level - 1} Pending`}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedStudents.length || !course}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-extrabold shadow-xs transition cursor-pointer flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Sharing…' : `Share to ${selectedStudents.length} Student${selectedStudents.length === 1 ? '' : 's'}`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
