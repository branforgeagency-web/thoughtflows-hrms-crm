import React, { useCallback, useEffect, useState } from 'react';
import { ListChecks, Clock, FileQuestion, Trophy, PlayCircle, RotateCcw, RefreshCw, AlertCircle, CheckCircle2, Lock, Flame, Target } from 'lucide-react';
import { getMyTestSeries } from '../services/api';

// Student Portal → Test Series. The test packages this student is enrolled in;
// each test opens in the existing online test screen (StudentOnlineTest)
// through onOpenTest(testId). Mocks can be retaken from the result screen.
export default function StudentTestSeries({ onOpenTest, refreshKey = 0, hideEmpty = false }) {
  const [series, setSeries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await getMyTestSeries();
      const list = Array.isArray(data) ? data : [];
      setSeries(list);
      setActiveId((prev) => (list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
      setError('');
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  if (loading) return <div className="py-12 text-center text-xs text-slate-500"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[#0d9488]" />Loading test series…</div>;
  if (error) return <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex gap-2"><AlertCircle className="w-4 h-4" />{error}</div>;
  if (!series.length && hideEmpty) return null; // the page shows the student's course tests instead
  if (!series.length) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center">
        <ListChecks className="w-8 h-8 text-slate-300 mx-auto mb-2" />
        <div className="text-sm font-bold text-slate-700">No test packages yet</div>
        <p className="text-xs text-slate-500 mt-1">Your test packages appear here when they open by your fee payment, or when your trainer enrols you.</p>
      </div>
    );
  }

  const active = series.find((s) => s.id === activeId) || series[0];
  // Titles of the package; a package with one open title shows its tests directly
  const titles = active.titles || [];
  const showTitles = titles.length > 1;
  const groups = showTitles ? titles.map((x, i) => ({ ...x, tests: active.tests.filter((t) => t.titleNo === i) })) : [{ title: '', locked: false, tests: active.tests }];
  const allTests = series.flatMap((s) => s.tests || []);
  const scoredTests = allTests.filter((t) => t.bestScore != null && t.totalMarks > 0);
  const avgPct = scoredTests.length
    ? Math.round(scoredTests.reduce((sum, t) => sum + (t.bestScore / t.totalMarks) * 100, 0) / scoredTests.length)
    : 0;
  const totalDone = series.reduce((sum, s) => sum + (s.done || 0), 0);
  const passPctOf = (t) => (t.totalMarks > 0 && typeof t.passMark === 'number' ? Math.round((t.passMark / t.totalMarks) * 100) : 70);
  const weakCount = scoredTests.filter((t) => (t.bestScore / t.totalMarks) * 100 < passPctOf(t)).length;

  return (
    <div className="space-y-4">
      {/* Practice Streak & Merit Eligibility Strip (SRS Section 5) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1"><Flame className="w-3.5 h-3.5 text-amber-500" />Tests Completed</div>
          <div className="text-xl font-black text-slate-900 mt-1">{totalDone}</div>
          <div className="text-[10px] text-slate-500">Keep daily practice active</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1"><Target className="w-3.5 h-3.5 text-[#0d9488]" />Overall Accuracy</div>
          <div className="text-xl font-black text-[#0d9488] mt-1">{scoredTests.length ? `${avgPct}%` : '—'}</div>
          <div className="text-[10px] text-slate-500">Target 70%+ to pass</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1"><Trophy className="w-3.5 h-3.5 text-indigo-600" />Merit Eligible (85%+)</div>
          <div className="text-xl font-black text-indigo-700 mt-1">{scoredTests.filter((t) => (t.bestScore / t.totalMarks) * 100 >= 85).length}</div>
          <div className="text-[10px] text-slate-500">Earns bonus TF Points</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5">
          <div className="text-[10px] font-bold uppercase text-slate-400">Weak Topics</div>
          <div className="text-xl font-black text-amber-600 mt-1">{weakCount}</div>
          <div className="text-[10px] text-slate-500">Below pass mark</div>
        </div>
      </div>
      {series.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {series.map((s) => (
            <button key={s.id} type="button" onClick={() => setActiveId(s.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border ${s.id === active.id ? 'bg-[#0f212d] text-white border-[#0f212d]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>
              {s.name} <span className="opacity-70">· {s.done}/{s.total}</span>
            </button>
          ))}
        </div>
      )}

      <div className="bg-[#0f212d] rounded-2xl p-5 sm:p-6 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">{active.name}</h2>
            {active.courses?.length > 0 && <div className="text-[11px] font-semibold text-[#8ccbd6] mt-0.5">{active.courses.join(', ')}</div>}
            {active.description && <p className="text-xs text-slate-300 mt-1 max-w-2xl">{active.description}</p>}
          </div>
          <div className="text-right flex-shrink-0">
            <div className="text-2xl font-extrabold">{active.done}<span className="text-sm text-slate-400">/{active.total}</span></div>
            <div className="text-[10px] uppercase tracking-wider text-[#5aa8b7] font-bold">tests taken</div>
          </div>
        </div>
        <div className="mt-3 h-1.5 rounded-full bg-[#1b3446] overflow-hidden">
          <div className="h-full bg-[#14b8a6]" style={{ width: `${active.total ? Math.round((active.done / active.total) * 100) : 0}%` }} />
        </div>
      </div>

      {active.limited && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-start gap-2">
          <Lock className="w-4 h-4 flex-shrink-0" />You have a part of this package. The locked titles open as soon as your course fee is fully paid.
        </div>
      )}

      {groups.map((g, gi) => (
      <section key={gi} className="space-y-3">
      {showTitles && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <h3 className={`text-sm font-extrabold flex items-center gap-1.5 ${g.locked ? 'text-slate-500' : 'text-slate-900'}`}>{g.locked && <Lock className="w-3.5 h-3.5" />}{g.title}</h3>
          <span className="text-[11px] font-semibold text-slate-500">{g.locked ? `${g.count} test${g.count === 1 ? '' : 's'} · opens after full payment` : `${g.tests.filter((t) => t.taken).length}/${g.tests.length} taken`}</span>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {g.tests.map((t, i) => {
          const passed = t.bestScore != null && t.bestScore >= t.passMark;
          return (
            <div key={t.id} className={`rounded-2xl border p-4 flex flex-col gap-3 ${t.locked ? 'bg-slate-50 border-dashed border-slate-300' : 'bg-white border-slate-200'}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    {t.level > 0 ? <span className={`px-1.5 py-0.5 rounded-md normal-case tracking-normal font-extrabold ${t.level === 1 ? 'bg-emerald-50 text-emerald-700' : t.level === 2 ? 'bg-sky-50 text-sky-700' : 'bg-violet-50 text-violet-700'}`}>Level {t.level} · {t.levelName}</span> : `Test ${i + 1}`}
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">{t.name}</div>
                  {t.topic && <div className="text-[11px] text-slate-500">{t.topic}</div>}
                </div>
                {t.bestScore != null && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${passed ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                    {passed ? <CheckCircle2 className="w-3 h-3" /> : <Trophy className="w-3 h-3" />}Best {t.bestScore}/{t.totalMarks}
                  </span>
                )}
              </div>
              {(t.openDate || t.closeDate) && (
                <div className={`text-[11px] font-semibold ${t.availability === 'open' ? 'text-slate-500' : t.availability === 'upcoming' ? 'text-amber-700' : 'text-rose-600'}`}>
                  {t.availability === 'upcoming' ? `Opens ${t.openDate.replace('T', ' ')}` : t.availability === 'closed' ? `Closed on ${t.closeDate.replace('T', ' ')}` : t.closeDate ? `Open till ${t.closeDate.replace('T', ' ')}` : ''}
                </div>
              )}
              {t.taken && t.resultHidden && <div className="text-[11px] text-slate-500">Submitted · result not published yet</div>}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1"><FileQuestion className="w-3.5 h-3.5 text-slate-400" />{t.questionCount} questions</span>
                <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-slate-400" />{t.durationMin} min</span>
                <span>{t.totalMarks} marks · pass {t.passMark}</span>
                {t.attemptsTaken > 0 && <span>{t.attemptsTaken} attempt{t.attemptsTaken === 1 ? '' : 's'}</span>}
              </div>
              {t.locked && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-white border border-slate-200 text-[11px] font-semibold text-slate-600">
                  <Lock className="w-3.5 h-3.5 mt-0.5 text-slate-400 flex-shrink-0" />{t.lockReason}
                </div>
              )}
              {t.locked ? (
                <button type="button" disabled className="mt-auto w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 bg-slate-200 text-slate-500 cursor-not-allowed">
                  <Lock className="w-4 h-4" />Locked
                </button>
              ) : (
              <button type="button" onClick={() => onOpenTest?.(t.id)}
                disabled={t.state === 'not_started' && t.availability !== 'open'}
                className={`mt-auto disabled:opacity-50 disabled:cursor-not-allowed w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
                  t.state === 'in_progress' ? 'bg-amber-500 hover:bg-amber-600 text-white'
                    : t.state === 'submitted' ? 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50'
                      : 'bg-[#009688] hover:bg-[#00897b] text-white'}`}>
                {t.state === 'in_progress' ? <><PlayCircle className="w-4 h-4" />Continue test</>
                  : t.state === 'submitted' ? <><RotateCcw className="w-4 h-4" />{t.resultHidden ? 'View submission' : t.availability === 'open' && t.canRetake !== false ? 'View result · retake' : 'View result'}</>
                    : t.availability === 'upcoming' ? <><Clock className="w-4 h-4" />Not open yet</>
                      : t.availability === 'closed' ? <>Closed</>
                        : <><PlayCircle className="w-4 h-4" />Start test</>}
              </button>
              )}
            </div>
          );
        })}
      </div>
      </section>
      ))}

      {/* Weak-Topic Identification & Accuracy Breakdown (SRS Section 5) */}
      {scoredTests.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Accuracy by Exam & Topic</h3>
              <p className="text-[11px] text-slate-500">Amber bars are below the 70% pass target — revise and retake those first.</p>
            </div>
          </div>
          <div className="space-y-2.5">
            {scoredTests
              .map((t) => ({ name: t.topic || t.name, pct: Math.round((t.bestScore / t.totalMarks) * 100), passPct: passPctOf(t) }))
              .sort((a, b) => a.pct - b.pct)
              .map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <span className="col-span-5 sm:col-span-4 font-semibold text-slate-700 truncate">{row.name}</span>
                  <div className="col-span-5 sm:col-span-6 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full rounded-full ${row.pct < row.passPct ? 'bg-amber-500' : 'bg-[#0d9488]'}`} style={{ width: `${row.pct}%` }} />
                  </div>
                  <span className={`col-span-2 text-right font-extrabold ${row.pct < row.passPct ? 'text-amber-700' : 'text-emerald-700'}`}>{row.pct}%</span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
