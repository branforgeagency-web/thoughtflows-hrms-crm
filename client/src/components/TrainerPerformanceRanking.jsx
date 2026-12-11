import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Trophy, RefreshCw, Settings2, ChevronDown, ChevronUp, Info, X, Presentation, Award, Mic, ClipboardCheck, Briefcase } from 'lucide-react';
import { getTrainerPerformanceRanking, saveTrainerPerformancePolicy, onDataUpdate } from '../services/api';

// Trainer Scorecard & Ranking — performance score (0–100) from five metrics:
//   demos conducted · students certified · mock interviews attended ·
//   assessment scores · students placed.
// Each metric blends contribution (count vs the best trainer) and success rate
// (share of the trainer's own students); weights are set by the Head of Trainer.

const METRIC_META = {
  demos: { label: 'Demos conducted', short: 'Demos', icon: Presentation, color: 'text-sky-600', bar: 'bg-sky-500' },
  certified: { label: 'Students certified', short: 'Certified', icon: Award, color: 'text-amber-600', bar: 'bg-amber-500' },
  mock: { label: 'Mock interviews attended', short: 'Mock interviews', icon: Mic, color: 'text-violet-600', bar: 'bg-violet-500' },
  assessment: { label: 'Assessment scores', short: 'Assessments', icon: ClipboardCheck, color: 'text-teal-600', bar: 'bg-teal-500' },
  placed: { label: 'Students placed', short: 'Placed', icon: Briefcase, color: 'text-emerald-600', bar: 'bg-emerald-500' }
};
const ORDER = ['demos', 'certified', 'mock', 'assessment', 'placed'];
const pad = (n) => String(n).padStart(2, '0');
const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const initials = (n = '') => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const scoreTone = (s) => (s >= 75 ? 'text-emerald-600' : s >= 50 ? 'text-teal-600' : s >= 30 ? 'text-amber-600' : 'text-rose-600');
const medal = (rank) => (rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : null);

// What each metric cell shows
const metricText = (r, m) => {
  const x = r.metrics?.[m];
  if (!x) return '—';
  if (m === 'demos') return `${r.demos}${r.demoCandidates ? ` · ${r.demoCandidates} cand.` : ''}`;
  if (m === 'certified') return `${r.certified}${r.examWritten ? ` / ${r.examWritten} wrote` : ''}`;
  if (m === 'mock') return `${r.mockAttended} / ${r.students}`;
  if (m === 'assessment') return r.assessmentAvg === null || r.assessmentAvg === undefined ? '—' : `${r.assessmentAvg}% · ${r.assessed}`;
  if (m === 'placed') return `${r.placed} / ${r.students}`;
  return '—';
};

export default function TrainerPerformanceRanking({ teamView = false }) {
  const now = new Date();
  const thisMonth = monthKey(now);
  const lastMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const [period, setPeriod] = useState('all');
  const [branch, setBranch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [showHow, setShowHow] = useState(false);
  const [editWeights, setEditWeights] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getTrainerPerformanceRanking({ period, branch: branch || undefined }));
      setError('');
    } catch (e) {
      setError(errOf(e));
    } finally {
      setLoading(false);
    }
  }, [period, branch]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onDataUpdate?.((t) => { if (['students', 'demos', 'assessments', 'placements'].includes(t)) load(); }), [load]);

  const rows = data?.rows || [];
  const me = data?.me;
  const weights = data?.policy?.weights || {};
  const wSum = ORDER.reduce((t, m) => t + (Number(weights[m]) || 0), 0) || 1;
  const podium = useMemo(() => rows.filter((r) => r.score > 0).slice(0, 3), [rows]);

  const saveWeights = async () => {
    setSaving(true);
    try {
      await saveTrainerPerformancePolicy({ weights: editWeights });
      setEditWeights(null);
      load();
    } catch (e) {
      alert(errOf(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0c1921] via-[#113040] to-[#0f4c4a] text-white p-6 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold tracking-widest text-teal-200 uppercase">Trainer Scorecard & Ranking</div>
            <h2 className="text-xl font-black mt-1 flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-300" />Performance ranking · {data?.period?.label || '…'}</h2>
            <p className="text-xs text-teal-100/80 mt-1 max-w-2xl">Score out of 100 from demos conducted, students certified, mock interviews, assessment scores and placements — each counted by contribution and by success rate of the trainer's own students.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className="px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white">
              <option className="text-slate-900" value="all">All time</option>
              <option className="text-slate-900" value={thisMonth}>This month</option>
              <option className="text-slate-900" value={lastMonth}>Last month</option>
              <option className="text-slate-900" value="30d">Last 30 days</option>
              <option className="text-slate-900" value="90d">Last 90 days</option>
            </select>
            {(data?.branches || []).length > 1 && (
              <select value={branch} onChange={(e) => setBranch(e.target.value)} className="px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white">
                <option className="text-slate-900" value="">All branches</option>
                {data.branches.map((b) => <option className="text-slate-900" key={b} value={b}>{b}</option>)}
              </select>
            )}
            <button onClick={() => setShowHow((v) => !v)} className="p-2 rounded-xl bg-white/10 border border-white/20 hover:bg-white/20" title="How the score works"><Info className="w-4 h-4" /></button>
            {data?.canEditPolicy && <button onClick={() => setEditWeights({ ...weights })} className="p-2 rounded-xl bg-white/10 border border-white/20 hover:bg-white/20" title="Metric weights"><Settings2 className="w-4 h-4" /></button>}
            <button onClick={load} className="p-2 rounded-xl bg-white/10 border border-white/20 hover:bg-white/20" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
        </div>

        {/* Academy totals */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-5">
            {[
              ['Demos conducted', data.totals.demos],
              ['Certified', data.totals.certified],
              ['Mock interviews', data.totals.mockAttended],
              ['Avg assessment', data.academyAverages?.assessment != null ? `${data.academyAverages.assessment}%` : '—'],
              ['Placed', data.totals.placed]
            ].map(([l, v]) => (
              <div key={l} className="rounded-2xl bg-white/10 border border-white/10 px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-teal-200/80">{l}</div>
                <div className="text-lg font-black">{v}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{error}</div>}

      {showHow && data && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-600 space-y-2">
          <div className="font-bold text-slate-900 text-sm">How the score works</div>
          <ul className="list-disc pl-5 space-y-1">
            <li>Each metric scores 0–100: half is <b>contribution</b> (the trainer's count compared with the best trainer) and half is <b>success rate</b> (share of the trainer's own students). Demos count by contribution only.</li>
            <li>Success rates of small groups are pulled toward the academy average, so 1 of 1 doesn't beat 18 of 20. A trainer with no students gets no success-rate points.</li>
            <li>Weights: {ORDER.map((m) => `${METRIC_META[m].short} ${Math.round(((Number(weights[m]) || 0) / wSum) * 100)}%`).join(' · ')}.</li>
            <li>Demos, mock interviews and assessments follow the period you pick. Certification and placement are counted on each trainer's students to date.</li>
            <li>Certified = cleared the certification exam (rate = certified ÷ students who wrote the exam). Assessment = average % in online tests (all time also uses the trainer-entered assessment score).</li>
          </ul>
        </div>
      )}

      {/* My card */}
      {!teamView && me && (
        <div className="rounded-3xl border border-teal-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-5">
            <div className="text-center">
              <div className={`text-4xl font-black ${scoreTone(me.score)}`}>{me.score}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase">My score</div>
            </div>
            <div className="text-center">
              <div className="text-3xl font-black text-slate-900">#{me.rank}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase">of {rows.length} trainers</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-black text-slate-700">{me.successRate}%</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase">Student success</div>
            </div>
            <div className="flex-1 min-w-[260px] grid grid-cols-1 sm:grid-cols-5 gap-2">
              {ORDER.map((m) => {
                const M = METRIC_META[m];
                const Icon = M.icon;
                return (
                  <div key={m} className="rounded-xl border border-slate-100 bg-slate-50 p-2">
                    <div className={`text-[10px] font-bold flex items-center gap-1 ${M.color}`}><Icon className="w-3 h-3" />{M.short}</div>
                    <div className="text-sm font-black text-slate-900">{metricText(me, m)}</div>
                    <div className="h-1 rounded-full bg-slate-200 mt-1 overflow-hidden"><div className={`h-full ${M.bar}`} style={{ width: `${me.metrics[m].score}%` }} /></div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Podium */}
      {podium.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {podium.map((r) => (
            <div key={r.trainerId} className={`rounded-3xl border p-4 flex items-center gap-3 ${r.rank === 1 ? 'border-amber-300 bg-gradient-to-br from-amber-50 to-white' : r.rank === 2 ? 'border-slate-300 bg-gradient-to-br from-slate-50 to-white' : 'border-orange-300 bg-gradient-to-br from-orange-50 to-white'} ${r.isMe ? 'ring-2 ring-teal-500' : ''}`}>
              <div className="text-3xl">{medal(r.rank)}</div>
              <div className="w-11 h-11 rounded-full bg-[#0c1921] text-white flex items-center justify-center font-black text-sm shrink-0">{initials(r.name)}</div>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-slate-900 truncate">{r.name}{r.isMe ? ' (you)' : ''}</div>
                <div className="text-[11px] text-slate-500 truncate">{r.branch || '—'} · {r.students} students</div>
              </div>
              <div className={`text-2xl font-black ${scoreTone(r.score)}`}>{r.score}</div>
            </div>
          ))}
        </div>
      )}

      {/* Ranking table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-3 text-left w-12">Rank</th>
              <th className="px-3 py-3 text-left">Trainer</th>
              <th className="px-3 py-3 text-left min-w-[130px]">Score</th>
              {ORDER.map((m) => <th key={m} className="px-3 py-3 text-left whitespace-nowrap">{METRIC_META[m].short}<span className="text-slate-400 font-medium normal-case"> · {Math.round(((Number(weights[m]) || 0) / wSum) * 100)}%</span></th>)}
              <th className="px-3 py-3 text-left whitespace-nowrap">Success</th>
              <th className="px-2 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && <tr><td colSpan={10} className="text-center text-slate-400 py-10">{loading ? 'Calculating…' : 'No trainers to rank yet.'}</td></tr>}
            {rows.map((r) => (
              <React.Fragment key={r.trainerId}>
                <tr className={`hover:bg-slate-50/70 cursor-pointer ${r.isMe ? 'bg-teal-50/50' : ''}`} onClick={() => setOpen(open === r.trainerId ? null : r.trainerId)}>
                  <td className="px-3 py-3 font-black text-slate-700">{medal(r.rank) || `#${r.rank}`}</td>
                  <td className="px-3 py-3">
                    <div className="font-bold text-slate-900">{r.name}{r.isMe ? <span className="ml-1 text-[10px] text-teal-700">(you)</span> : ''}</div>
                    <div className="text-[10px] text-slate-400">{r.branch || '—'} · {r.students} students</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-black w-10 ${scoreTone(r.score)}`}>{r.score}</span>
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-gradient-to-r from-teal-500 to-emerald-500" style={{ width: `${r.score}%` }} /></div>
                    </div>
                  </td>
                  {ORDER.map((m) => <td key={m} className="px-3 py-3 whitespace-nowrap text-slate-700 font-semibold">{metricText(r, m)}</td>)}
                  <td className="px-3 py-3 font-bold text-slate-700">{r.successRate}%</td>
                  <td className="px-2 py-3 text-slate-400">{open === r.trainerId ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</td>
                </tr>
                {open === r.trainerId && (
                  <tr className="bg-slate-50/60">
                    <td colSpan={10} className="px-4 py-4">
                      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                        {ORDER.map((m) => {
                          const M = METRIC_META[m];
                          const x = r.metrics[m];
                          const Icon = M.icon;
                          return (
                            <div key={m} className="rounded-xl bg-white border border-slate-200 p-3">
                              <div className={`text-[11px] font-bold flex items-center gap-1 ${M.color}`}><Icon className="w-3.5 h-3.5" />{M.label}</div>
                              <div className="text-lg font-black text-slate-900 mt-1">{x.score}<span className="text-[10px] text-slate-400 font-semibold"> / 100</span></div>
                              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${M.bar}`} style={{ width: `${x.score}%` }} /></div>
                              <div className="text-[10px] text-slate-500 mt-1.5 space-y-0.5">
                                <div>Contribution: {Math.round(x.contribution * 100)}% of top trainer</div>
                                {m !== 'demos' && <div>Success rate: {x.ratePct === null ? 'no students yet' : `${x.ratePct}%`}</div>}
                                <div className="text-slate-400">{metricText(r, m)}</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {editWeights && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4" onClick={() => setEditWeights(null)}>
          <div className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Metric weights</h3>
                <p className="text-xs text-slate-500">How much each metric counts in the score. They're shown as a share of the total.</p>
              </div>
              <button onClick={() => setEditWeights(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
            </div>
            {ORDER.map((m) => {
              const total = ORDER.reduce((t, k) => t + (Number(editWeights[k]) || 0), 0) || 1;
              return (
                <label key={m} className="block">
                  <div className="flex justify-between text-xs font-bold text-slate-700"><span>{METRIC_META[m].label}</span><span className="text-slate-400">{Math.round(((Number(editWeights[m]) || 0) / total) * 100)}%</span></div>
                  <input type="range" min={0} max={50} step={1} value={Number(editWeights[m]) || 0} onChange={(e) => setEditWeights((w) => ({ ...w, [m]: Number(e.target.value) }))} className="w-full accent-teal-600" />
                </label>
              );
            })}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditWeights(null)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
              <button onClick={saveWeights} disabled={saving} className="px-5 py-2 rounded-xl text-xs font-bold bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save & recalculate'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
