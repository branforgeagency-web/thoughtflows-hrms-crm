import React, { useState } from 'react';
import { AlertTriangle, Flag, LifeBuoy } from 'lucide-react';
import { getTrainerLifecycle, escalateTrainerStudent, createRecoveryPlan } from '../../../services/api';
import { Card, Btn, Pill, Modal, useFlash, errOf, inputCls, labelCls } from '../ui';
import { PeriodPicker, Tile, Bar, DataTable, ErrorBox, useAcademicData, scopeParams, fmtDay, dash } from './shared';

// Student Lifecycle & Deadlines — every student moves automatically through
// training, certification and placement. Deadline = trainer allocation date + course length.

const STATUS = {
  overdue: ['Overdue', 'red'], behind: ['Falling behind', 'amber'], due_soon: ['Approaching deadline', 'amber'],
  on_track: ['On track', 'green'], completed: ['Completed', 'blue'], on_break: ['On break', 'gray'],
  not_started: ['Not started', 'gray'], no_deadline: ['No deadline', 'gray']
};
const STAGE = { in_training: 'In training', training_completed: 'Training completed', appeared: 'Appeared for exam', certified: 'Certified', placed: 'Placed', on_break: 'On break', not_started: 'Not started' };
const daysText = (d) => (d === null || d === undefined ? '—' : d < 0 ? `${-d} overdue` : d === 0 ? 'Today' : String(d));

export default function StudentLifecyclePanel({ team = false, onOpen }) {
  const [period, setPeriod] = useState('month');
  const [view, setView] = useState('in_training');
  const [recovery, setRecovery] = useState(null);
  const [escalate, setEscalate] = useState(null);
  const [busy, setBusy] = useState(false);
  const [flash, flashNode] = useFlash();
  const { data, error, loading, reload } = useAcademicData(() => getTrainerLifecycle({ period, ...scopeParams(team) }), [period, team], ['students', 'revision', 'batches']);
  const s = data?.stats || {};
  const f = data?.forecast || {};
  const students = (data?.students || []).filter((r) => (view === 'all' ? true : view === 'in_training' ? r.stage === 'in_training' : view === 'overdue' ? r.status === 'overdue' : view === 'behind' ? r.status === 'behind' : r.stage === view));

  const saveRecovery = async () => {
    setBusy(true);
    try {
      await createRecoveryPlan({ studentId: recovery.studentId, reason: recovery.reason, targetScore: recovery.target, reviewDate: recovery.reviewDate, actions: recovery.actions.split('\n').map((x) => x.trim()).filter(Boolean) });
      flash(`Recovery plan created for ${recovery.name}`);
      setRecovery(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };
  const saveEscalate = async () => {
    setBusy(true);
    try {
      await escalateTrainerStudent(escalate.studentId, { reason: escalate.reason });
      flash(`${escalate.name} escalated to the Training Manager`);
      setEscalate(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };
  const openRecovery = (r) => setRecovery({ ...r, reason: r.status === 'overdue' ? `${-(r.daysLeft || 0)} days overdue · ${r.actualPct}% done` : `Behind pace · ${r.actualPct}% done vs ${r.expectedPct}% expected`, target: 70, reviewDate: '', actions: r.pendingTopics ? `Cover the ${r.pendingTopics} pending topics\nExtra practice test` : 'Extra practice test' });
  const openEscalate = (r) => setEscalate({ ...r, reason: `${r.status === 'overdue' ? `${-(r.daysLeft || 0)} days overdue` : 'Falling behind'} · ${r.actualPct}% done · ${dash(r.pendingTopics)} topics pending` });

  const tiles = [
    ['assigned', 'Assigned students', 'all'], ['newJoiners', 'New joiners'], ['activeInTraining', 'Active in training', 'in_training'], ['onBreak', 'On approved break', 'on_break'],
    ['trainingCompleted', 'Training completed', 'training_completed'], ['dueThisMonth', 'Due this month'], ['nearCompletion', 'Near completion (85%+)'],
    ['fallingBehind', 'Falling behind', 'behind', 'text-amber-600'], ['overdue', 'Overdue', 'overdue', 'text-rose-600'], ['recoveryActive', 'Recovery plans active'],
    ['escalated', 'Escalated'], ['certEligible', 'Certification eligible'], ['appeared', 'Appeared for exam', 'appeared'], ['certified', 'Certified', 'certified', 'text-emerald-700'],
    ['placed', 'Placed', 'placed'], ['notStarted', 'Not started', 'not_started']
  ];

  const columns = [
    { key: 'name', label: 'Student', render: (r) => <div><div className="font-bold text-sky-800">{r.name}</div><div className="text-[10.5px] text-slate-500">{r.studentId} · {r.batch || r.course}</div>{team && r.trainerName && <div className="text-[10.5px] text-slate-400">{r.trainerName}</div>}</div> },
    { key: 'joined', label: 'Joined', render: (r) => fmtDay(r.joined), csv: (r) => r.joined },
    { key: 'courseDays', label: 'Duration', render: (r) => (r.courseDays ? `${r.courseDays} days` : '—') },
    { key: 'deadline', label: 'Expected completion', render: (r) => fmtDay(r.deadline), csv: (r) => r.deadline },
    { key: 'daysLeft', label: 'Days left', render: (r) => <span className={r.daysLeft < 0 ? 'font-bold text-rose-600' : ''}>{daysText(r.daysLeft)}</span>, csv: (r) => daysText(r.daysLeft) },
    { key: 'actualPct', label: 'Expected vs actual', render: (r) => <div className="w-32"><div className="text-[11px] font-bold mb-1">{dash(r.expectedPct, '%')} / {r.actualPct}%</div><Bar value={r.actualPct} expected={r.expectedPct} tone={r.status === 'overdue' ? 'bg-rose-500' : r.status === 'behind' ? 'bg-amber-500' : 'bg-emerald-500'} /></div>, csv: (r) => `${dash(r.expectedPct, '%')} / ${r.actualPct}%` },
    { key: 'pendingTopics', label: 'Pending', render: (r) => dash(r.pendingTopics) },
    { key: 'status', label: 'Status', render: (r) => <div className="space-y-1"><Pill tone={(STATUS[r.status] || STATUS.on_track)[1]}>{(STATUS[r.status] || [r.status])[0]}</Pill>{r.stage !== 'in_training' && <div className="text-[10.5px] text-slate-500">{STAGE[r.stage]}</div>}</div>, csv: (r) => `${(STATUS[r.status] || [r.status])[0]} · ${STAGE[r.stage] || ''}` },
    { key: 'plan', label: 'Reason · plan', render: (r) => (r.plan === 'escalated' ? <Pill tone="red">Escalated</Pill> : r.plan === 'active' ? <Pill tone="violet">Recovery plan</Pill> : '—'), csv: (r) => r.plan },
    { key: '_actions', label: '', render: (r) => (r.stage === 'in_training' ? (
      <div className="flex gap-1.5">
        <Btn tone="teal" disabled={r.plan === 'active' || r.plan === 'escalated'} onClick={() => openRecovery(r)}>Recovery</Btn>
        <Btn tone="light" disabled={r.plan === 'escalated'} onClick={() => openEscalate(r)}>Escalate</Btn>
      </div>
    ) : null) }
  ];

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodPicker value={period} onChange={setPeriod} />
        <div className="flex items-center gap-2">
          {onOpen && <Btn tone="light" onClick={() => onOpen('training_completion')}>Training completion</Btn>}
          <Btn tone="light" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Btn>
        </div>
      </div>
      <ErrorBox>{error}</ErrorBox>

      <Card title="Academic statistics" sub={`${data?.period?.label || ''} · counts with a date follow the period; the rest are live`}>
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
          {tiles.map(([k, label, v, tone]) => (
            <Tile key={k} label={label} value={dash(s[k])} tone={tone} active={v && view === v} onClick={v ? () => setView(view === v ? 'in_training' : v) : undefined} />
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title="Completion forecast" sub="Students whose deadline falls in the window">
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
            <Tile label="Due this month" value={dash(f.dueThisMonth)} />
            <Tile label="Next 7 days" value={dash(f.next7)} />
            <Tile label="Next 15 days" value={dash(f.next15)} />
            <Tile label="Next 30 days" value={dash(f.next30)} />
            <Tile label="Completed this month" value={dash(f.completedThisMonth)} tone="text-emerald-700" />
            <Tile label="Overdue" value={dash(f.overdue)} tone="text-rose-600" />
            <Tile label="Target" value={dash(f.target)} />
            <Tile label="Achievement" value={dash(f.achievement, '%')} active />
          </div>
        </Card>
        <Card title="Automatic priority plan" sub="Overdue and falling-behind students, most urgent first">
          {(data?.priority || []).length ? (
            <div className="space-y-2">
              {data.priority.map((r) => (
                <div key={r.studentId} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-sky-100 bg-sky-50/40">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 flex items-center gap-2">{r.name}<Pill tone={(STATUS[r.status] || STATUS.on_track)[1]}>{(STATUS[r.status] || [r.status])[0]}</Pill></div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {r.daysLeft < 0 ? `${-r.daysLeft} days overdue` : `${r.daysLeft} days left`} · {r.actualPct}% done vs {dash(r.expectedPct, '%')} expected · {dash(r.pendingTopics)} topics pending
                    </div>
                  </div>
                  {r.plan ? <Pill tone={r.plan === 'escalated' ? 'red' : 'violet'}>{r.plan === 'escalated' ? 'Escalated' : 'Plan active'}</Pill> : <Btn tone="teal" onClick={() => openRecovery(r)}><LifeBuoy className="w-3.5 h-3.5" />Plan recovery</Btn>}
                </div>
              ))}
            </div>
          ) : <div className="text-xs text-slate-500 py-6 text-center">No overdue or falling-behind students. 🎉</div>}
        </Card>
      </div>

      <DataTable
        title={`Students · ${view === 'all' ? 'all' : view === 'in_training' ? 'in training' : (STATUS[view] || [STAGE[view] || view])[0].toLowerCase()}`}
        columns={columns} rows={students} searchKeys={['name', 'studentId', 'batch', 'course', 'trainerName']}
        placeholder="Search students…" filename="student-lifecycle"
        rowClass={(r) => (r.status === 'overdue' ? 'bg-rose-50/40' : '')}
      />
      <p className="text-[11px] text-slate-500 flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 text-amber-500 shrink-0" />
        Falling behind = more than 20 points behind the expected pace · approaching deadline = the last 15% of the course · overdue students should be escalated to the Training Manager. Nothing is deleted when a student moves stage.
      </p>

      {recovery && (
        <Modal title={`Recovery plan · ${recovery.name}`} onClose={() => setRecovery(null)}>
          <div className="space-y-3">
            <div><label className={labelCls}>Reason</label><input className={inputCls} value={recovery.reason} onChange={(e) => setRecovery({ ...recovery, reason: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Target score %</label><input type="number" className={inputCls} value={recovery.target} onChange={(e) => setRecovery({ ...recovery, target: e.target.value })} /></div>
              <div><label className={labelCls}>Review date</label><input type="date" className={inputCls} value={recovery.reviewDate} onChange={(e) => setRecovery({ ...recovery, reviewDate: e.target.value })} /></div>
            </div>
            <div><label className={labelCls}>Actions (one per line)</label><textarea rows={4} className={inputCls} value={recovery.actions} onChange={(e) => setRecovery({ ...recovery, actions: e.target.value })} /></div>
            <div className="flex justify-end gap-2"><Btn tone="light" onClick={() => setRecovery(null)}>Cancel</Btn><Btn tone="teal" disabled={busy} onClick={saveRecovery}>Create plan</Btn></div>
          </div>
        </Modal>
      )}
      {escalate && (
        <Modal title={`Escalate · ${escalate.name}`} onClose={() => setEscalate(null)}>
          <div className="space-y-3">
            <p className="text-xs text-slate-600">The Head of Training and Training Managers are notified. The student is marked <b>Escalated</b>.</p>
            <div><label className={labelCls}>Reason</label><textarea rows={3} className={inputCls} value={escalate.reason} onChange={(e) => setEscalate({ ...escalate, reason: e.target.value })} /></div>
            <div className="flex justify-end gap-2"><Btn tone="light" onClick={() => setEscalate(null)}>Cancel</Btn><Btn tone="danger" disabled={busy} onClick={saveEscalate}><Flag className="w-3.5 h-3.5" />Escalate</Btn></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
