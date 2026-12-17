import React from 'react';
import { Award, GraduationCap, Users, Star, Clock, Trophy, Presentation, Briefcase, Lock } from 'lucide-react';
import { getLifetimeAchievement, getTrainerHomeSummary } from '../../../services/api';
import { Card, Empty } from '../ui';
import { Tile, ErrorBox, useAcademicData, fmtDay, dash } from './shared';

// Lifetime Achievement — everything the trainer has done since they started,
// year by year, with milestone badges.

const MILESTONES = [
  ['students', Users, 'Students trained', [25, 100, 250, 500, 1000]],
  ['certified', Award, 'Students certified', [10, 50, 100, 250, 500]],
  ['placed', Briefcase, 'Students placed', [10, 50, 100, 250]],
  ['hours', Clock, 'Teaching hours', [100, 500, 1000, 2500, 5000]],
  ['demos', Presentation, 'Demos conducted', [25, 100, 250, 500]],
  ['fiveStar', Star, '5-star ratings', [25, 100, 250, 500]]
];

export default function LifetimeAchievementPanel({ trainerId, team = false }) {
  const { data, error, loading } = useAcademicData(async () => {
    const scope = team ? { trainerId: 'ALL' } : trainerId ? { trainerId } : {};
    const [life, home] = await Promise.all([getLifetimeAchievement(scope), getTrainerHomeSummary({ period: 'lifetime', ...scope }).catch(() => null)]);
    return { life, hours: home?.kpis?.teachingHours ?? null };
  }, [trainerId, team], ['live_class', 'students']);
  const life = data?.life;
  const t = life?.totals || {};
  const values = { ...t, hours: data?.hours ?? 0 };
  const years = life?.years || [];
  const maxYear = Math.max(1, ...years.map((y) => y.students));
  const yearsOfService = life?.daysOfService ? Math.floor(life.daysOfService / 365) : null;

  return (
    <div className="space-y-4">
      <ErrorBox>{error}</ErrorBox>
      <div className="rounded-2xl p-5 bg-gradient-to-r from-sky-700 to-[#00897b] text-white shadow-sm flex flex-wrap items-center gap-5">
        <div className="w-14 h-14 rounded-2xl bg-white/15 grid place-items-center"><Trophy className="w-7 h-7" /></div>
        <div className="flex-1 min-w-[200px]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-sky-100">{team ? 'Training department · lifetime' : 'Lifetime achievement'}</div>
          <div className="text-2xl font-black mt-0.5">{dash(t.students)} students trained · {dash(t.certified)} certified</div>
          <div className="text-xs text-sky-100 mt-1">
            {life?.since ? `Since ${fmtDay(life.since)}${yearsOfService ? ` · ${yearsOfService} year${yearsOfService === 1 ? '' : 's'} of service` : ''}` : loading ? 'Loading…' : ''}
            {life?.bestMonth ? ` · best month ${life.bestMonth.month} (${life.bestMonth.certified} certified)` : ''}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-bold uppercase tracking-wider text-sky-100">Student rating</div>
          <div className="text-3xl font-black">{t.rating ? `★ ${t.rating}` : '—'}</div>
          <div className="text-[11px] text-sky-100">{dash(t.ratings)} ratings</div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-3">
        <Tile label="Training completed" value={dash(t.completed)} tone="text-emerald-700" />
        <Tile label="Placed" value={dash(t.placed)} />
        <Tile label="Batches handled" value={dash(t.batches)} />
        <Tile label="Classes taken" value={dash(t.sessions)} hint={data?.hours !== null && data?.hours !== undefined ? `${data.hours} teaching hours` : ''} />
        <Tile label="Demos conducted" value={dash(t.demos)} hint={`${dash(t.demoCandidates)} candidates`} />
        <Tile label="Mock interviews" value={dash(t.mockInterviews)} hint={`${dash(t.repeatSessions)} repeat sessions`} />
      </div>

      <Card title="Milestone badges" sub="Unlocked from your lifetime totals">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {MILESTONES.map(([key, Icon, label, steps]) => {
            const v = Number(values[key]) || 0;
            const got = steps.filter((s) => v >= s);
            const next = steps.find((s) => v < s);
            return (
              <div key={key} className="rounded-xl border border-sky-100 p-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800"><Icon className="w-4 h-4 text-sky-700" />{label}<span className="ml-auto tabular-nums">{Math.round(v)}</span></div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {steps.map((s) => (
                    <span key={s} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${v >= s ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-white text-slate-400 border-slate-200'}`}>
                      {v >= s ? <Award className="w-3 h-3" /> : <Lock className="w-3 h-3" />}{s}
                    </span>
                  ))}
                </div>
                <div className="text-[10.5px] text-slate-500 mt-1.5">{next ? `${Math.ceil(next - v)} more to the ${next} badge` : got.length ? 'Every badge unlocked 🏆' : ''}</div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="Year by year" sub="Students allocated, completed, certified, placed and demos per year">
        {!years.length ? <Empty>{loading ? 'Loading…' : 'No history yet.'}</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-[10.5px] uppercase tracking-wider text-slate-500 bg-sky-50/70"><th className="px-3 py-2">Year</th><th className="px-3 py-2 w-1/3">Students</th><th className="px-3 py-2">Completed</th><th className="px-3 py-2">Certified</th><th className="px-3 py-2">Placed</th><th className="px-3 py-2">Demos</th></tr></thead>
              <tbody>
                {years.map((y) => (
                  <tr key={y.year} className="border-t border-sky-50">
                    <td className="px-3 py-2 font-black">{y.year}</td>
                    <td className="px-3 py-2"><div className="flex items-center gap-2"><div className="h-2 rounded-full bg-sky-600" style={{ width: `${Math.max(4, (y.students / maxYear) * 100)}%` }} /><span className="font-bold">{y.students}</span></div></td>
                    <td className="px-3 py-2">{y.completed}</td>
                    <td className="px-3 py-2 font-bold text-emerald-700">{y.certified}</td>
                    <td className="px-3 py-2">{y.placed}</td>
                    <td className="px-3 py-2">{y.demos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[11px] text-slate-500 flex items-center gap-1.5"><GraduationCap className="w-3.5 h-3.5" />Counts come from your student records, classes, demos, mock interviews and student ratings.</p>
    </div>
  );
}
