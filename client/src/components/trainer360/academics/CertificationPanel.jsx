import React from 'react';
import { getCertificationExcellence } from '../../../services/api';
import { Card, Btn, Pill } from '../ui';
import { Tile, Bar, DataTable, ErrorBox, useAcademicData, scopeParams, fmtDay, dash } from './shared';

// Certification Excellence — certification readiness and results.
// The quota is the number certified this month; the pass rate is tracked separately.

export default function CertificationPanel({ team = false }) {
  const { data, error, loading, reload } = useAcademicData(() => getCertificationExcellence(scopeParams(team)), [team], ['students']);
  const s = data?.stats || {};
  const quota = data?.quota || 0;
  const maxStage = Math.max(1, ...(data?.pipeline || []).map((p) => p.count));

  const alertCols = [
    { key: 'name', label: 'Student', render: (r) => <span className="font-bold text-sky-800">{r.name}</span> },
    { key: 'batch', label: 'Batch', render: (r) => <span className="font-semibold">{r.batch || r.course}</span> },
    { key: 'syllabus', label: 'Syllabus', render: (r) => `${r.syllabus}%` },
    { key: 'avgScore', label: 'Avg score', render: (r) => <span className={r.avgScore !== null && r.avgScore < 60 ? 'text-rose-600 font-bold' : ''}>{dash(r.avgScore, '%')}</span>, csv: (r) => dash(r.avgScore, '%') },
    { key: 'mockScore', label: 'Mock', render: (r) => dash(r.mockScore, '%') },
    {
      key: 'alert', label: 'Alert',
      render: (r) => <div className="flex flex-wrap gap-1">{r.alert === 'readiness_review' ? <Pill tone="green">90%+ · readiness review</Pill> : <Pill tone="blue">75%+ · prepare booking</Pill>}{r.retake && <Pill tone="amber">Re-attempt</Pill>}</div>,
      csv: (r) => `${r.alert === 'readiness_review' ? '90%+ readiness review' : '75%+ prepare booking'}${r.retake ? ' · re-attempt' : ''}`
    }
  ];
  const resultCols = [
    { key: 'name', label: 'Student', render: (r) => <div><div className="font-bold text-sky-800">{r.name}</div><div className="text-[10.5px] text-slate-500">{r.batch || r.course}</div></div> },
    { key: 'examDate', label: 'Exam date', render: (r) => fmtDay(r.examDate), csv: (r) => r.examDate },
    { key: 'result', label: 'Result', render: (r) => (r.result === 'certified' ? <Pill tone="green">Certified</Pill> : <Pill tone="red">Not cleared</Pill>) },
    { key: 'reattempt', label: 'Re-attempt', render: (r) => r.reattempt || '—' }
  ];

  return (
    <div className="space-y-4">
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        <Tile label="Certified this month" value={dash(s.certifiedMonth)} tone="text-amber-500" hint={quota ? `Quota ${quota}` : 'No quota set'} />
        <Tile label="Quota achieved" value={dash(s.quotaAchieved, '%')} active />
        <Tile label="Appeared" value={dash(s.appeared)} />
        <Tile label="Pass rate" value={dash(s.passRate, '%')} />
        <Tile label="90%+ syllabus" value={dash(s.syllabus90)} hint="Readiness review" />
        <Tile label="75%+ syllabus" value={dash(s.syllabus75)} hint="Prepare for booking" />
        <Tile label="In exam pipeline" value={dash(s.inPipeline)} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Quota progress" right={<Btn tone="light" onClick={reload} disabled={loading}>Refresh</Btn>}>
          <div className="space-y-3">
            {[['Certified', s.certifiedMonth, 'bg-emerald-500'], ['Appeared', s.appeared, 'bg-sky-600'], ['Pipeline', s.inPipeline, 'bg-amber-500']].map(([label, v, tone]) => (
              <div key={label} className="grid grid-cols-[90px_1fr_70px] items-center gap-3 text-xs font-bold">
                <span className="text-slate-700">{label}</span>
                <Bar value={v || 0} max={Math.max(quota, v || 0, 1)} tone={tone} />
                <span className="text-right tabular-nums text-slate-800">{dash(v)}{label === 'Certified' && quota ? `/${quota}` : ''}</span>
              </div>
            ))}
            <div className="text-[11px] text-slate-500 pt-1">Lifetime certified: <b>{dash(s.certifiedLifetime)}</b></div>
          </div>
        </Card>
        <Card title="Exam pipeline stages" sub="Students not yet certified, by where they stand">
          <div className="space-y-2.5">
            {(data?.pipeline || []).map((p) => (
              <div key={p.key} className="grid grid-cols-[130px_1fr_30px] items-center gap-3 text-xs font-bold">
                <span className="text-slate-700">{p.label}</span>
                <Bar value={p.count} max={maxStage} tone="bg-sky-600" />
                <span className="text-right tabular-nums">{p.count}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <DataTable title="Readiness alerts" columns={alertCols} rows={data?.alerts || []} searchKeys={['name', 'studentId', 'batch', 'course']} placeholder="Search students…" filename="certification-readiness" empty={loading ? 'Loading…' : 'No students at 75%+ syllabus waiting for booking.'} />
      <DataTable title="Results this month" columns={resultCols} rows={data?.results || []} searchKeys={['name', 'studentId', 'batch', 'course']} placeholder="Search results…" filename="certification-results" empty={loading ? 'Loading…' : 'No exam results this month yet.'} />
      {data?.source && <p className="text-[11px] text-slate-500">Source: {data.source}</p>}
    </div>
  );
}
