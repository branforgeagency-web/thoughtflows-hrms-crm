import React, { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';
import { getTrainer360Policy, saveAcademicPolicy, getTrainerHoursScorecard, saveTrainerHoursPolicy, getTrainerPerformanceRanking, saveTrainerPerformancePolicy, getTrainerHomeTargets, saveTrainerHomeTargets } from '../../services/api';
import { setWeakPass } from '../../utils/weakStudents';
import { Card, Btn, Empty, useFlash, errOf, inputCls, labelCls } from './ui';

// Policy configuration — one place for the Head of Training:
//   Hours & incentive      (Hours Scorecard: monthly target, ₹ per extra hour)
//   Scorecard weights      (Trainer Ranking: demos, certified, mock, assessments, placed)
//   Academic rules         (weak-student pass mark, revision mark, doubt SLA, recovery target)
const METRIC_LABEL = { demos: 'Demos conducted', certified: 'Students certified', mock: 'Mock interviews attended', assessment: 'Assessment scores', placed: 'Students placed' };

export default function PolicyConfig() {
  const [hours, setHours] = useState(null);
  const [weights, setWeights] = useState(null);
  const [academic, setAcademic] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [targets, setTargets] = useState(null);
  const [flash, flashNode] = useFlash();
  useEffect(() => {
    getTrainer360Policy().then((d) => { setAcademic(d.academic); setCanEdit(d.canEdit); }).catch((e) => flash(errOf(e), 'err'));
    getTrainerHoursScorecard({}).then((d) => setHours(d.policy || {})).catch(() => setHours({}));
    getTrainerPerformanceRanking({}).then((d) => setWeights(d.policy?.weights || {})).catch(() => setWeights({}));
    getTrainerHomeTargets().then((d) => setTargets(d.targets || {})).catch(() => setTargets({}));
  }, [flash]);
  const num = (v) => (v === '' ? '' : Number(v));
  const save = async (fn, ok) => { try { await fn(); flash(ok); } catch (e) { flash(errOf(e), 'err'); } };
  if (!academic || !hours || !weights) return <Empty>Loading…</Empty>;
  const totalW = Object.values(weights).reduce((a, b) => a + (Number(b) || 0), 0);
  const field = (label, value, onChange, hint, extra = {}) => (
    <div><label className={labelCls}>{label}</label><input type="number" className={inputCls} value={value ?? ''} onChange={(e) => onChange(num(e.target.value))} disabled={!canEdit} {...extra} />{hint && <div className="text-[10.5px] text-slate-400 mt-0.5">{hint}</div>}</div>
  );

  return (
    <div className="space-y-4">
      {flashNode}
      {!canEdit && <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">View only — only the Head of Training or Admin can change these.</div>}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card title={<span className="flex items-center gap-1.5"><Settings className="w-4 h-4 text-sky-700" />Hours & incentive</span>} sub="Used by the Hours Scorecard and Incentive payouts">
          <div className="space-y-3">
            {field('Monthly class-hour target', hours.targetHours, (v) => setHours({ ...hours, targetHours: v }), 'Hours above this earn the incentive')}
            {field('₹ per extra hour', hours.ratePerExtraHour, (v) => setHours({ ...hours, ratePerExtraHour: v }))}
            {field('Longest class counted (minutes)', hours.maxSessionMinutes, (v) => setHours({ ...hours, maxSessionMinutes: v }), 'A class left running is capped at this')}
            <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" disabled={!canEdit} checked={hours.countOneOnOne !== false} onChange={(e) => setHours({ ...hours, countOneOnOne: e.target.checked })} />Count 1:1 sessions as class hours</label>
            {canEdit && <Btn tone="teal" onClick={() => save(() => saveTrainerHoursPolicy(hours), 'Hours policy saved')}>Save</Btn>}
          </div>
        </Card>
        <Card title="Scorecard weights" sub={`Trainer Ranking · total ${totalW} (weights are relative)`}>
          <div className="space-y-3">
            {Object.keys(METRIC_LABEL).map((m) => (
              <div key={m}>
                <div className="flex justify-between text-[11px] font-bold text-slate-600"><span>{METRIC_LABEL[m]}</span><span>{totalW ? Math.round(((Number(weights[m]) || 0) / totalW) * 100) : 0}%</span></div>
                <input type="range" min={0} max={50} disabled={!canEdit} value={Number(weights[m]) || 0} onChange={(e) => setWeights({ ...weights, [m]: Number(e.target.value) })} className="w-full accent-sky-700" />
              </div>
            ))}
            {canEdit && <Btn tone="teal" onClick={() => save(() => saveTrainerPerformancePolicy({ weights }), 'Weights saved')}>Save</Btn>}
          </div>
        </Card>
        <Card title="Academic rules" sub="Weak students, revision learners, doubts and recovery plans">
          <div className="space-y-3">
            {field('Weak-student pass mark (%)', academic.weakPassMark, (v) => setAcademic({ ...academic, weakPassMark: v }), 'Assessment or mock below this = weak student', { min: 30, max: 95 })}
            {field('Revision mark (%)', academic.revisionMark, (v) => setAcademic({ ...academic, revisionMark: v }), 'A topic test below this flags the topic for revision', { min: 30, max: 95 })}
            {field('Doubt reply target (hours)', academic.doubtSlaHours, (v) => setAcademic({ ...academic, doubtSlaHours: v }))}
            {field('Default recovery target (%)', academic.recoveryTargetScore, (v) => setAcademic({ ...academic, recoveryTargetScore: v }))}
            {canEdit && <Btn tone="teal" onClick={() => save(async () => { const v = await saveAcademicPolicy(academic); setWeakPass(v.weakPassMark); }, 'Academic rules saved')}>Save</Btn>}
          </div>
        </Card>
      </div>
      {targets && (
        <Card title="Trainer monthly targets" sub="Shown on every trainer's Home page (Targets this month) · per trainer, per month">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {field('New batches', targets.newBatches, (v) => setTargets({ ...targets, newBatches: v }))}
            {field('Training completions', targets.trainingCompleted, (v) => setTargets({ ...targets, trainingCompleted: v }))}
            {field('Students certified', targets.certified, (v) => setTargets({ ...targets, certified: v }))}
            {field('Demos conducted', targets.demos, (v) => setTargets({ ...targets, demos: v }))}
            {field('Demo admissions', targets.demoAdmissions, (v) => setTargets({ ...targets, demoAdmissions: v }))}
            {field('Mock interviews', targets.mockInterviews, (v) => setTargets({ ...targets, mockInterviews: v }))}
            {field('Student rating (out of 5)', targets.rating, (v) => setTargets({ ...targets, rating: v }), '', { step: 0.1, min: 0, max: 5 })}
            <div><label className={labelCls}>Teaching hours</label><div className="text-sm font-bold text-slate-700 py-2">{targets.teachingHours} h</div><div className="text-[10.5px] text-slate-400">Set in Hours & incentive above</div></div>
          </div>
          {canEdit && <div className="mt-3"><Btn tone="teal" onClick={() => save(async () => { const r = await saveTrainerHomeTargets(targets); setTargets(r.targets); }, 'Targets saved')}>Save</Btn></div>}
        </Card>
      )}
    </div>
  );
}
