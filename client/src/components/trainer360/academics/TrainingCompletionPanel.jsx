import React, { useState } from 'react';
import { CheckSquare, Square, ShieldCheck } from 'lucide-react';
import { getTrainingCompletion, verifyTrainingCompletion } from '../../../services/api';
import { Btn, Modal, useFlash, errOf } from '../ui';
import { Tile, DataTable, ErrorBox, useAcademicData, scopeParams, dash } from './shared';

// Training Completion — a student is marked trained only when every requirement
// is verified. The certification team then picks them up automatically.

export default function TrainingCompletionPanel({ team = false }) {
  const [only, setOnly] = useState('all');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [flash, flashNode] = useFlash();
  const { data, error, loading, reload } = useAcademicData(() => getTrainingCompletion(scopeParams(team)), [team], ['students', 'assessments', 'syllabus_map']);
  const s = data?.stats || {};
  const rows = (data?.students || []).filter((r) => (only === 'ready' ? r.ready : true));

  const verify = async () => {
    setBusy(true);
    try {
      await verifyTrainingCompletion(confirm.studentId);
      flash(`${confirm.name} marked trained · handed to certification`);
      setConfirm(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };

  const columns = [
    { key: 'name', label: 'Student', render: (r) => <div><div className="font-bold text-sky-800">{r.name}</div><div className="text-[10.5px] text-slate-500">{r.batch || r.course}</div>{team && r.trainerName && <div className="text-[10.5px] text-slate-400">{r.trainerName}</div>}</div> },
    { key: 'progress', label: 'Progress', render: (r) => <span className="text-sm font-black text-slate-800">{r.progress}%</span>, csv: (r) => `${r.progress}%` },
    {
      key: 'checks', label: 'Requirements',
      render: (r) => (
        <ul className="space-y-1">
          {r.checks.map((c) => (
            <li key={c.key} className="flex items-center gap-1.5 text-[11.5px]">
              {c.ok ? <CheckSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />}
              <span className={c.ok ? 'text-slate-800 font-semibold' : 'text-slate-600'}>{c.label}</span>
              <span className={c.ok ? 'text-emerald-600' : 'text-amber-600'}>({c.note})</span>
            </li>
          ))}
        </ul>
      ),
      csv: (r) => r.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label} (${c.note})`).join(' | ')
    },
    { key: '_actions', label: '', render: (r) => <Btn tone={r.ready ? 'teal' : 'light'} disabled={!r.ready} onClick={() => setConfirm(r)}><ShieldCheck className="w-3.5 h-3.5" />Verify completion</Btn> }
  ];

  return (
    <div className="space-y-4">
      {flashNode}
      <ErrorBox>{error}</ErrorBox>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Completed this month" value={dash(s.completedThisMonth)} tone="text-emerald-700" hint={s.target ? `Target ${s.target}` : 'Verified this month'} />
        <Tile label="Ready to verify" value={dash(s.readyToVerify)} hint="All checks passed" active={only === 'ready'} onClick={() => setOnly(only === 'ready' ? 'all' : 'ready')} />
        <Tile label="Near completion" value={dash(s.nearCompletion)} hint="70%+ syllabus" />
        <Tile label="Awaiting certification" value={dash(s.awaitingCertification)} hint="Handed to CCCP" tone="text-sky-800" />
      </div>
      <DataTable
        title={only === 'ready' ? 'Ready to verify' : 'Near completion'} columns={columns} rows={rows}
        searchKeys={['name', 'studentId', 'batch', 'course', 'trainerName']} placeholder="Search students…" filename="training-completion"
        empty={loading ? 'Loading…' : 'No students at 70%+ syllabus yet.'}
        toolbar={<Btn tone="light" onClick={reload} disabled={loading}>Refresh</Btn>}
      />
      <p className="text-[11px] text-slate-500">
        Practical coding uses the student's practical / technical score. Assessments evaluated = every test of the student's batch has a score.
        Full-length mock = any mock exam taken online or scored offline.
      </p>
      {confirm && (
        <Modal title={`Verify completion · ${confirm.name}`} onClose={() => setConfirm(null)}>
          <p className="text-xs text-slate-600 mb-3">All five requirements are met. {confirm.name} will be marked <b>trained</b>, the student is notified, and the certification team picks them up automatically.</p>
          <div className="flex justify-end gap-2"><Btn tone="light" onClick={() => setConfirm(null)}>Cancel</Btn><Btn tone="teal" disabled={busy} onClick={verify}>Verify &amp; hand over</Btn></div>
        </Modal>
      )}
    </div>
  );
}
