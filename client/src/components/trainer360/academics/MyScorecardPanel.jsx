import React, { useState } from 'react';
import { Trophy, Target, Clock, Star } from 'lucide-react';
import { getTrainerHomeSummary, getTrainerPerformanceRanking } from '../../../services/api';
import { Card, Pill, Empty } from '../ui';
import { PeriodPicker, Tile, Bar, ErrorBox, useAcademicData, dash } from './shared';

// My ScoreCard — the trainer's own monthly targets vs actuals, performance
// score & rank, and class hours vs the 90-hour target (hours above it = incentive).

const METRIC_LABEL = { demos: 'Demos conducted', certified: 'Students certified', mock: 'Mock interviews attended', assessment: 'Assessment scores', placed: 'Students placed' };
const RANK_PERIODS = [['month', 'This month'], ['quarter', 'Quarter'], ['fy', 'Financial year'], ['all', 'Lifetime']];

export default function MyScorecardPanel({ trainerId, team = false, onOpen }) {
  const [period, setPeriod] = useState('month');
  const { data, error, loading } = useAcademicData(async () => {
    const [home, rank] = await Promise.all([
      getTrainerHomeSummary({ period: 'month', ...(team ? { trainerId: 'ALL' } : trainerId ? { trainerId } : {}) }),
      getTrainerPerformanceRanking({ period }).catch(() => null)
    ]);
    return { home, rank };
  }, [period, trainerId, team], ['live_class', 'demos', 'students']);
  const targets = data?.home?.monthTargets || [];
  const me = data?.rank?.me || null;
  const totalRanked = data?.rank?.rows?.length || 0;
  const hours = targets.find((t) => t.key === 'teachingHours');
  const extraHours = hours ? Math.max(0, Math.round((hours.value - hours.target) * 10) / 10) : 0;
  const scored = targets.filter((t) => t.target > 0);
  const overall = scored.length ? Math.round(scored.reduce((sum, t) => sum + Math.min(1, t.value / t.target), 0) / scored.length * 100) : null;

  return (
    <div className="space-y-4">
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Target achievement" value={dash(overall, '%')} hint="Average of this month's targets" active />
        <Tile label="Performance score" value={me ? me.score : '—'} hint={me ? 'Out of 100' : team ? 'Personal score only' : 'Not ranked yet'} tone="text-sky-800" />
        <Tile label="Rank" value={me ? `#${me.rank}` : '—'} hint={totalRanked ? `of ${totalRanked} trainers` : ''} tone="text-amber-500" />
        <Tile label="Class hours this month" value={hours ? `${hours.value} h` : '—'} hint={hours ? `Target ${hours.target} h · ${extraHours} h incentive` : ''} tone={extraHours > 0 ? 'text-emerald-700' : 'text-slate-900'} />
      </div>

      <Card title="This month's targets" sub="Targets set by the Head of Training · live actuals" right={<Target className="w-4 h-4 text-sky-700" />}>
        {!targets.length ? <Empty>{loading ? 'Loading…' : 'No targets yet.'}</Empty> : (
          <div className="space-y-3">
            {targets.map((t) => {
              const p = t.target > 0 ? Math.round((t.value / t.target) * 100) : null;
              return (
                <div key={t.key} className="grid grid-cols-[150px_1fr_110px_60px] items-center gap-3 text-xs">
                  <span className="font-bold text-slate-700">{t.label}</span>
                  <Bar value={t.value} max={Math.max(t.target, 0.0001)} tone={p === null ? 'bg-slate-300' : p >= 100 ? 'bg-emerald-500' : p >= 60 ? 'bg-sky-600' : 'bg-amber-500'} />
                  <span className="text-right font-bold tabular-nums text-slate-800">{t.key === 'rating' ? `★ ${t.value || '—'}` : t.value} / {t.target}{t.key === 'teachingHours' ? ' h' : ''}</span>
                  <span className="text-right">{p === null ? '—' : <Pill tone={p >= 100 ? 'green' : p >= 60 ? 'blue' : 'amber'}>{p}%</Pill>}</span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Performance score breakdown" sub="Contribution (your count vs the best trainer) and success rate (share of your students)"
        right={<PeriodPicker value={period} onChange={setPeriod} options={RANK_PERIODS} />}>
        {!me ? <Empty>{loading ? 'Loading…' : team ? 'The breakdown is personal — open a trainer\'s own dashboard, or Scorecard & Rankings for the team.' : 'You will appear here once you have students or demos in this period.'}</Empty> : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
            {Object.entries(me.metrics || {}).map(([k, m]) => (
              <div key={k} className="rounded-xl border border-sky-100 p-3">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">{METRIC_LABEL[k] || k}</div>
                <div className="text-xl font-black text-slate-900 mt-1">{k === 'assessment' ? dash(m.value, '%') : dash(m.value)}{m.of ? <span className="text-xs text-slate-400 font-bold"> / {m.of}</span> : null}</div>
                <div className="text-[11px] font-bold text-sky-800 mt-1">Score {dash(m.score !== undefined ? Math.round(m.score) : null)}</div>
                {m.rate !== null && m.rate !== undefined && <div className="text-[10.5px] text-slate-500">Success rate {Math.round(m.rate * 100)}%</div>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {onOpen && [['scorecard', 'Rankings of all trainers', Trophy], ['incentives', 'Hours & incentive payouts', Clock], ['session_audit', 'Session audit', Star]].map(([nav, label, Icon]) => (
          <button key={nav} type="button" onClick={() => onOpen(nav)} className="flex items-center gap-3 p-3 rounded-2xl bg-white border border-sky-100 hover:border-sky-300 text-left text-xs font-bold text-slate-800 cursor-pointer">
            <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 grid place-items-center"><Icon className="w-4 h-4" /></span>{label}
          </button>
        ))}
      </div>
    </div>
  );
}
