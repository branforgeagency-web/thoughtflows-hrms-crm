import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { getTrainerRequests, createTrainerRequest, decideTrainerRequest } from '../../services/api';
import { Card, Btn, Pill, Empty, Tabs, Reload, Modal, useFlash, errOf, fmtDate, fmtWhen, inputCls, labelCls } from './ui';

// Trainer requests desk — shift change, attendance correction, academic escalation.
// Trainers raise; Head / Manager / TL approve or reject (leave stays in Leave Requests).
export const REQ = {
  shift_change: { label: 'Shift change', tone: 'blue' },
  attendance_correction: { label: 'Attendance correction', tone: 'amber' },
  academic_escalation: { label: 'Academic escalation', tone: 'red' }
};
const STATUS_TONE = { pending: 'amber', approved: 'green', resolved: 'green', rejected: 'red', withdrawn: 'gray' };
const SHIFTS = ['8:00 AM – 5:00 PM', '8:30 AM – 5:30 PM', '9:00 AM – 6:00 PM', '9:30 AM – 6:30 PM', '10:00 AM – 7:00 PM'];

function detail(r) {
  if (r.type === 'shift_change') return `${r.currentShift ? `${r.currentShift} → ` : ''}${r.requestedShift} · ${fmtDate(r.date)}${r.toDate ? ` to ${fmtDate(r.toDate)}` : ''}`;
  if (r.type === 'attendance_correction') return `${fmtDate(r.date)} · ${r.correction}`;
  return `${r.subject}${r.batch ? ` · ${r.batch}` : ''}${r.studentId ? ` · ${r.studentId}` : ''} · ${r.priority}`;
}

export default function TrainerRequestsDesk({ isLeader = false }) {
  const [tab, setTab] = useState(isLeader ? 'queue' : 'mine');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(null);
  const [decide, setDecide] = useState(null);
  const [note, setNote] = useState('');
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await getTrainerRequests(tab === 'queue' ? { scope: 'all' } : {})); } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [tab, flash]);
  useEffect(() => { load(); }, [load]);
  const pending = items.filter((r) => r.status === 'pending');

  const submit = async () => {
    try { await createTrainerRequest(form); setForm(null); flash('Request sent to your Head / Manager'); setTab('mine'); load(); } catch (e) { flash(errOf(e), 'err'); }
  };
  const act = async (r, decision) => {
    try { await decideTrainerRequest(r._id, decision, note); setDecide(null); setNote(''); flash(`Request ${decision}`); load(); } catch (e) { flash(errOf(e), 'err'); }
  };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      {flashNode}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[...(isLeader ? [{ id: 'queue', label: 'Team requests', count: tab === 'queue' ? pending.length : undefined }] : []), { id: 'mine', label: 'My requests' }]} />
        <div className="flex gap-2"><Reload onClick={load} loading={loading} /><Btn tone="teal" onClick={() => setForm({ type: 'shift_change', priority: 'normal' })}><Plus className="w-3.5 h-3.5" />New request</Btn></div>
      </div>
      <Card title={tab === 'queue' ? 'Requests from trainers' : 'My requests'} sub="Leave is applied from Leave Requests as before">
        {items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="bg-sky-50 text-slate-600 text-left">{tab === 'queue' && <th className="px-3 py-2">Trainer</th>}<th className="px-3 py-2">Type</th><th className="px-3 py-2">Details</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2">Status</th><th /></tr></thead>
              <tbody>{items.map((r) => (
                <tr key={r._id} className="border-t border-sky-50 align-top">
                  {tab === 'queue' && <td className="px-3 py-2"><b>{r.trainerName}</b><div className="text-[10px] text-slate-400">{r.branch} · {fmtWhen(r.createdAt)}</div></td>}
                  <td className="px-3 py-2"><Pill tone={REQ[r.type]?.tone}>{REQ[r.type]?.label}</Pill></td>
                  <td className="px-3 py-2 text-slate-700">{detail(r)}</td>
                  <td className="px-3 py-2 text-slate-600 max-w-[260px]">{r.reason}</td>
                  <td className="px-3 py-2"><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill>{r.decidedBy && <div className="text-[10px] text-slate-400 mt-0.5">{r.decidedBy}{r.decisionNote ? `: ${r.decisionNote}` : ''}</div>}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {tab === 'queue' && r.status === 'pending' && <Btn tone="light" onClick={() => { setDecide(r); setNote(''); }}>Decide</Btn>}
                    {tab === 'mine' && r.status === 'pending' && <Btn tone="danger" onClick={() => act(r, 'withdrawn')}>Withdraw</Btn>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty>{loading ? 'Loading…' : 'No requests.'}</Empty>}
      </Card>

      {form && (
        <Modal title="New request" onClose={() => setForm(null)}>
          <div className="space-y-3">
            <div><label className={labelCls}>Type</label><select className={inputCls} value={form.type} onChange={set('type')}>{Object.entries(REQ).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            {form.type === 'shift_change' && (
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls}>From date</label><input type="date" className={inputCls} value={form.date || ''} onChange={set('date')} /></div>
                <div><label className={labelCls}>To date (optional)</label><input type="date" className={inputCls} value={form.toDate || ''} onChange={set('toDate')} /></div>
                <div><label className={labelCls}>Current shift</label><select className={inputCls} value={form.currentShift || ''} onChange={set('currentShift')}><option value="">—</option>{SHIFTS.map((s) => <option key={s}>{s}</option>)}</select></div>
                <div><label className={labelCls}>Requested shift</label><select className={inputCls} value={form.requestedShift || ''} onChange={set('requestedShift')}><option value="">Select</option>{SHIFTS.map((s) => <option key={s}>{s}</option>)}</select></div>
              </div>
            )}
            {form.type === 'attendance_correction' && (
              <>
                <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={form.date || ''} onChange={set('date')} /></div>
                <div><label className={labelCls}>What should be recorded</label><input className={inputCls} value={form.correction || ''} onChange={set('correction')} placeholder="e.g. Login 9:02 AM (system showed absent) · Logout 6:05 PM" /></div>
              </>
            )}
            {form.type === 'academic_escalation' && (
              <>
                <div><label className={labelCls}>Subject</label><input className={inputCls} value={form.subject || ''} onChange={set('subject')} placeholder="e.g. Batch B behind schedule — need extra sessions" /></div>
                <div className="grid grid-cols-3 gap-2">
                  <div><label className={labelCls}>Batch</label><input className={inputCls} value={form.batch || ''} onChange={set('batch')} /></div>
                  <div><label className={labelCls}>Student ID</label><input className={inputCls} value={form.studentId || ''} onChange={set('studentId')} /></div>
                  <div><label className={labelCls}>Priority</label><select className={inputCls} value={form.priority} onChange={set('priority')}><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
                </div>
              </>
            )}
            <div><label className={labelCls}>Reason</label><textarea rows={3} className={inputCls} value={form.reason || ''} onChange={set('reason')} /></div>
            <div className="flex justify-end"><Btn tone="teal" onClick={submit}>Send request</Btn></div>
          </div>
        </Modal>
      )}
      {decide && (
        <Modal title={`${REQ[decide.type]?.label} · ${decide.trainerName}`} onClose={() => setDecide(null)}>
          <p className="text-xs text-slate-700 mb-1">{detail(decide)}</p>
          <p className="text-xs text-slate-500 mb-3">{decide.reason}</p>
          {decide.type === 'attendance_correction' && <p className="text-[11px] text-amber-700 mb-2">After approving, update the attendance record in Trainer Attendance.</p>}
          {decide.type === 'shift_change' && <p className="text-[11px] text-amber-700 mb-2">After approving, update the trainer's shift in Shifts &amp; Week-offs.</p>}
          <textarea rows={2} className={inputCls} placeholder="Note (required to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2 mt-3">
            <Btn tone="danger" onClick={() => act(decide, 'rejected')}>Reject</Btn>
            {decide.type === 'academic_escalation' ? <Btn tone="teal" onClick={() => act(decide, 'resolved')}>Mark resolved</Btn> : <Btn tone="teal" onClick={() => act(decide, 'approved')}>Approve</Btn>}
          </div>
        </Modal>
      )}
    </div>
  );
}
