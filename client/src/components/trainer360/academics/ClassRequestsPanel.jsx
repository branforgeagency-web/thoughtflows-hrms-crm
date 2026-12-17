import React, { useState } from 'react';
import { getAcademicClassRequests, decideClassRequest } from '../../../services/api';
import { Btn, Modal, useFlash, errOf, inputCls, labelCls } from '../ui';
import { DataTable, ErrorBox, useAcademicData, scopeParams, fmtDay } from './shared';

// Additional Class Requests — students asking to attend another batch's class.
// Stages: Request submitted → Pending trainer acceptance → Trainer accepted →
// Class access granted → Class attended → Request completed.

const TABS = [['pending', 'Pending acceptance'], ['accepted', 'Accepted'], ['attended', 'Attended'], ['rejected', 'Rejected or alternative'], ['all', 'All']];
const STAGE_ORDER = ['submitted', 'pending', 'accepted', 'access', 'attended', 'completed'];
const STAGE_LABEL = { submitted: 'Request submitted', pending: 'Pending trainer acceptance', accepted: 'Trainer accepted', access: 'Class access granted', attended: 'Class attended', completed: 'Request completed' };
const reached = (stage) => {
  switch (stage) {
    case 'pending': return 1;
    case 'accepted': return 4; // accepted = class access granted; waiting for the class
    case 'attended': return 5;
    case 'completed': return 6;
    default: return 0;
  }
};
const inTab = (tab, r) => (tab === 'all' ? true
  : tab === 'pending' ? r.stage === 'pending'
    : tab === 'accepted' ? r.stage === 'accepted'
      : tab === 'attended' ? ['attended', 'completed'].includes(r.stage)
        : ['rejected', 'alternative', 'expired', 'cancelled'].includes(r.stage));

function Stages({ r }) {
  if (['rejected', 'alternative', 'expired', 'cancelled'].includes(r.stage)) {
    const label = { rejected: 'Rejected', alternative: 'Alternative suggested', expired: 'Expired (not answered)', cancelled: 'Withdrawn by student' }[r.stage];
    return (
      <div className="flex flex-wrap gap-1">
        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">Request submitted</span>
        <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${r.stage === 'alternative' ? 'bg-violet-50 text-violet-700 border-violet-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}>{label}</span>
      </div>
    );
  }
  const at = reached(r.stage);
  return (
    <div className="flex flex-wrap gap-1 max-w-md">
      {STAGE_ORDER.map((k, i) => (
        <span key={k} className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${i < at ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : i === at ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-slate-500 border-slate-200'}`}>
          {STAGE_LABEL[k]}
        </span>
      ))}
    </div>
  );
}

export default function ClassRequestsPanel({ team = false }) {
  const [tab, setTab] = useState('pending');
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [flash, flashNode] = useFlash();
  const { data, error, loading, reload } = useAcademicData(() => getAcademicClassRequests(scopeParams(team)), [team], ['class_requests', 'live_class']);
  const c = data?.counts || {};
  const rows = (data?.rows || []).filter((r) => inTab(tab, r));

  const decide = async (r, decision, reply = '') => {
    setBusy(true);
    try {
      await decideClassRequest(r.id, { decision, reply });
      flash(decision === 'accepted' ? `Accepted · ${r.studentName} can join ${r.batch}` : reply.startsWith('Alternative:') ? `Alternative sent to ${r.studentName}` : `Request from ${r.studentName} rejected`);
      setDialog(null);
      reload();
    } catch (e) { flash(errOf(e), 'err'); } finally { setBusy(false); }
  };

  const columns = [
    { key: 'id', label: 'Request', render: (r) => <div><div className="font-black text-slate-900">RQ-{r.id.slice(-4).toUpperCase()}</div><div className="text-[10.5px] text-slate-500">{r.mapped ? 'Your student' : "Another trainer's student"}</div></div>, csv: (r) => `RQ-${r.id.slice(-4).toUpperCase()}` },
    { key: 'studentName', label: 'Student', render: (r) => <div><div className="font-bold text-sky-800">{r.studentName}</div><div className="text-[10.5px] text-slate-500">{[r.course, r.studentBatch].filter(Boolean).join(' · ')}</div><div className={`text-[10.5px] font-bold ${r.mapped ? 'text-emerald-600' : 'text-amber-600'}`}>{r.mapped ? 'Mapped to you' : 'Not mapped to you'}</div></div> },
    { key: 'batch', label: 'Class', render: (r) => <div><div className="font-bold">{r.batch}</div><div className="text-[10.5px] text-slate-500">{fmtDay(r.date)}{r.slot ? ` · ${r.slot}` : ''}</div>{team && <div className="text-[10.5px] text-slate-400">{r.trainerName}</div>}</div>, csv: (r) => `${r.batch} · ${r.date} ${r.slot}` },
    { key: 'message', label: 'Reason', render: (r) => <div className="max-w-[220px]"><div className="text-slate-700">{r.message || '—'}</div>{r.reply && <div className="text-[10.5px] text-slate-500 mt-1">Reply: {r.reply}</div>}</div> },
    { key: 'stage', label: 'Stage', render: (r) => <Stages r={r} /> },
    {
      key: '_actions', label: '',
      render: (r) => (r.stage === 'pending' ? (
        <div className="flex flex-col gap-1.5">
          <Btn tone="teal" disabled={busy} onClick={() => decide(r, 'accepted')}>Accept</Btn>
          <Btn tone="light" disabled={busy} onClick={() => setDialog({ r, kind: 'alternative', text: '' })}>Suggest other</Btn>
          <Btn tone="danger" disabled={busy} onClick={() => setDialog({ r, kind: 'reject', text: '' })}>Reject</Btn>
        </div>
      ) : null)
    }
  ];

  return (
    <div className="space-y-4">
      {flashNode}
      <ErrorBox>{error}</ErrorBox>
      <div className="flex flex-wrap gap-1.5">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${tab === id ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'}`}>
            {label}<span className={`ml-1.5 px-1.5 rounded-md text-[10px] ${tab === id ? 'bg-white/20' : 'bg-slate-100'}`}>{c[id] ?? 0}</span>
          </button>
        ))}
      </div>
      <DataTable
        columns={columns} rows={rows} searchKeys={['studentName', 'studentId', 'batch', 'course', 'message', 'trainerName']}
        placeholder="Search requests…" filename="additional-class-requests"
        empty={loading ? 'Loading…' : 'No requests here.'}
        toolbar={<Btn tone="light" onClick={reload} disabled={loading}>Refresh</Btn>}
      />
      {dialog && (
        <Modal title={dialog.kind === 'alternative' ? `Suggest another class · ${dialog.r.studentName}` : `Reject request · ${dialog.r.studentName}`} onClose={() => setDialog(null)}>
          <div className="space-y-3">
            <div>
              <label className={labelCls}>{dialog.kind === 'alternative' ? 'Which class / time should they join instead?' : 'Reason (sent to the student)'}</label>
              <textarea rows={3} className={inputCls} value={dialog.text} onChange={(e) => setDialog({ ...dialog, text: e.target.value })}
                placeholder={dialog.kind === 'alternative' ? 'e.g. Join B2609-SVP-CPC on Mon 21 Dec, 10 AM — same topic' : 'Optional'} />
            </div>
            <div className="flex justify-end gap-2">
              <Btn tone="light" onClick={() => setDialog(null)}>Cancel</Btn>
              <Btn tone={dialog.kind === 'alternative' ? 'teal' : 'danger'} disabled={busy || (dialog.kind === 'alternative' && !dialog.text.trim())}
                onClick={() => decide(dialog.r, 'rejected', dialog.kind === 'alternative' ? `Alternative: ${dialog.text.trim()}` : dialog.text.trim())}>
                {dialog.kind === 'alternative' ? 'Send alternative' : 'Reject'}
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
