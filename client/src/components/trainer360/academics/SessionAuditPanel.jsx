import React, { useState } from 'react';
import { CheckCircle2, XCircle, MinusCircle } from 'lucide-react';
import { getSessionAudit } from '../../../services/api';
import { Card, Pill } from '../ui';
import { PeriodPicker, Tile, Bar, DataTable, ErrorBox, useAcademicData, scopeParams, fmtDay, dash } from './shared';

// Academic Audit (Session Audit) — every class checked automatically:
// ran 45+ min, ended properly, topic recorded, attendance saved, coverage
// remarks added, student rating 4+. Audit score = checks passed ÷ checks that apply.

const Check = ({ ok, label }) => {
  const [Icon, tone] = ok === null ? [MinusCircle, 'text-slate-300'] : ok ? [CheckCircle2, 'text-emerald-600'] : [XCircle, 'text-rose-500'];
  return <span title={`${label}: ${ok === null ? 'not applicable' : ok ? 'yes' : 'no'}`}><Icon className={`w-4 h-4 ${tone}`} /></span>;
};

export default function SessionAuditPanel({ team = false }) {
  const [period, setPeriod] = useState('month');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const { data, error, loading } = useAcademicData(() => getSessionAudit({ period, ...scopeParams(team) }), [period, team], ['live_class']);
  const s = data?.stats || {};
  const rows = (data?.rows || []).filter((r) => !flaggedOnly || r.flags.length);

  const columns = [
    { key: 'date', label: 'Date', render: (r) => <div className="whitespace-nowrap"><div className="font-bold">{fmtDay(r.date)}</div><div className="text-[10.5px] text-slate-500">{new Date(r.start).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</div></div>, csv: (r) => r.date },
    { key: 'batch', label: 'Class', render: (r) => <div><div className="font-bold text-slate-900">{r.batch}{r.combined ? ` +${r.combined}` : ''}</div><div className="text-[10.5px] text-slate-500">{[r.topic || 'No topic', r.mode, team ? r.trainerName : ''].filter(Boolean).join(' · ')}</div>{r.live && <Pill tone="red">LIVE</Pill>}</div>, csv: (r) => `${r.batch} · ${r.topic}` },
    { key: 'minutes', label: 'Minutes', render: (r) => <span className={r.minutes !== null && r.minutes < 45 ? 'font-bold text-rose-600' : ''}>{dash(r.minutes)}</span>, csv: (r) => r.minutes },
    { key: 'attendancePct', label: 'Joined', render: (r) => (r.mode === 'Classroom' ? 'Classroom' : `${r.present}/${r.size || '?'}${r.attendancePct !== null ? ` · ${r.attendancePct}%` : ''}`) },
    { key: 'coverage', label: 'Coverage', render: (r) => (r.coverage ? <Pill tone={r.coverage === 'completed' ? 'green' : r.coverage === 'partial' ? 'amber' : 'red'}>{r.coverage.replace('_', ' ')}</Pill> : '—') },
    { key: 'rating', label: 'Rating', render: (r) => (r.rating !== null ? `★ ${r.rating} (${r.ratings})` : '—') },
    { key: 'checks', label: 'Checks', render: (r) => <div className="flex gap-1">{r.checks.map((c) => <Check key={c.key} ok={c.ok} label={c.label} />)}</div>, csv: (r) => r.flags.join(' | ') || 'All passed' },
    { key: 'score', label: 'Audit score', render: (r) => <span className={`text-sm font-black ${r.score === null ? 'text-slate-400' : r.score >= 80 ? 'text-emerald-600' : r.score >= 60 ? 'text-amber-600' : 'text-rose-600'}`}>{dash(r.score, '%')}</span>, csv: (r) => dash(r.score, '%') }
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodPicker value={period} onChange={setPeriod} />
        <label className="text-xs font-bold text-slate-600 flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />Flagged sessions only</label>
      </div>
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Tile label="Sessions audited" value={dash(s.sessions)} />
        <Tile label="Class hours" value={dash(s.hours)} />
        <Tile label="Audit compliance" value={dash(s.compliance, '%')} active />
        <Tile label="Flagged sessions" value={dash(s.flagged)} tone={s.flagged ? 'text-rose-600' : 'text-emerald-700'} onClick={() => setFlaggedOnly((v) => !v)} />
        <Tile label="Avg student rating" value={s.avgRating !== null && s.avgRating !== undefined ? `★ ${s.avgRating}` : '—'} tone="text-amber-500" />
        <Tile label="Avg online attendance" value={dash(s.avgAttendance, '%')} />
      </div>
      <Card title="Audit checks" sub="Share of sessions that passed each check">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-2.5">
          {(data?.checks || []).map((c) => (
            <div key={c.key} className="grid grid-cols-[150px_1fr_80px] items-center gap-3 text-xs font-bold">
              <span className="text-slate-700">{c.label}</span>
              <Bar value={c.pct || 0} tone={c.pct >= 80 ? 'bg-emerald-500' : c.pct >= 60 ? 'bg-amber-500' : 'bg-rose-500'} />
              <span className="text-right tabular-nums text-slate-700">{c.total ? `${c.passed}/${c.total}` : '—'}</span>
            </div>
          ))}
        </div>
      </Card>
      <DataTable title="Sessions" columns={columns} rows={rows} searchKeys={['batch', 'topic', 'trainerName', 'mode']} placeholder="Search sessions…" filename="session-audit" empty={loading ? 'Loading…' : 'No classes in this period.'} rowClass={(r) => (r.flags.length ? 'bg-rose-50/30' : '')} />
      <p className="text-[11px] text-slate-500">Grey = the check does not apply (class still live, classroom attendance, or no student rating yet).</p>
    </div>
  );
}
