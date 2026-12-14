import React, { useCallback, useEffect, useState } from 'react';
import { getIncentivePayouts, generateIncentivePayouts, updateIncentivePayout, getTrainerHoursScorecard } from '../../services/api';
import { Card, Btn, Pill, Stat, Empty, Reload, Modal, useFlash, errOf, inputCls, labelCls } from './ui';

// Incentive approval & payouts — extra class hours above the monthly target
// (Hours Scorecard) become a payout: Pending → Approved → Paid, with history.
const TONE = { pending: 'amber', approved: 'blue', paid: 'green', rejected: 'red' };
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const lastMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); };

export default function IncentivePayouts({ isLeader = false }) {
  const [month, setMonth] = useState(isLeader ? lastMonth() : '');
  const [data, setData] = useState({ items: [], canManage: false, canView: false });
  const [loading, setLoading] = useState(false);
  const [act, setAct] = useState(null);
  const [flash, flashNode] = useFlash();
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await getIncentivePayouts({ ...(month ? { month } : {}), ...(isLeader ? { scope: 'all' } : {}) })); } catch (e) { flash(errOf(e), 'err'); }
    setLoading(false);
  }, [month, isLeader, flash]);
  useEffect(() => { load(); }, [load]);

  const generate = async () => {
    try {
      const sc = await getTrainerHoursScorecard({ month });
      const rows = (sc.rows || []).filter((r) => r.extraHours > 0).map((r) => ({ trainerId: r.trainerId, trainerName: r.name, branch: r.branch, hours: r.hours, extraHours: r.extraHours }));
      if (!rows.length) { flash(`No trainer crossed ${sc.policy?.targetHours || 90} h in ${month}`); return; }
      if (!sc.policy?.ratePerExtraHour) flash('The rate per extra hour is ₹0 — set it in Policy configuration first', 'err');
      const r = await generateIncentivePayouts({ month, rows, targetHours: sc.policy?.targetHours, rate: sc.policy?.ratePerExtraHour });
      flash(`${r.created} created · ${r.updated} refreshed${r.skipped ? ` · ${r.skipped} already approved/paid` : ''}`);
      load();
    } catch (e) { flash(errOf(e), 'err'); }
  };
  const run = async (body) => { try { await updateIncentivePayout(act.item._id, body); setAct(null); flash('Saved'); load(); } catch (e) { flash(errOf(e), 'err'); } };

  const items = data.items || [];
  const sum = (s) => items.filter((i) => i.status === s).reduce((a, i) => a + i.amount, 0);
  return (
    <div className="space-y-4">
      {flashNode}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Pending" value={inr(sum('pending'))} tone="text-amber-600" />
        <Stat label="Approved (to pay)" value={inr(sum('approved'))} />
        <Stat label="Paid" value={inr(sum('paid'))} tone="text-emerald-700" />
        <Stat label="Trainers" value={new Set(items.map((i) => i.trainerId)).size} />
      </div>
      <Card title={isLeader ? 'Incentive payouts' : 'My incentive history'} sub={`Extra class hours above the monthly target × rate per extra hour${isLeader ? ' · generate after the month closes' : ''}`}
        right={<div className="flex flex-wrap gap-2">
          <input type="month" className={`${inputCls} !w-40`} value={month} onChange={(e) => setMonth(e.target.value)} />
          {month && !isLeader && <Btn tone="light" onClick={() => setMonth('')}>All months</Btn>}
          <Reload onClick={load} loading={loading} />
          {data.canManage && month && <Btn tone="teal" onClick={generate}>Generate from Hours Scorecard</Btn>}
        </div>}>
        {items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="bg-sky-50 text-slate-600 text-left"><th className="px-2 py-2">Month</th>{isLeader && <th className="px-2 py-2">Trainer</th>}<th className="px-2 py-2">Hours</th><th className="px-2 py-2">Extra</th><th className="px-2 py-2">Rate</th><th className="px-2 py-2">Amount</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Details</th><th /></tr></thead>
              <tbody>{items.map((i) => (
                <tr key={i._id} className="border-t border-sky-50">
                  <td className="px-2 py-1.5 font-bold">{i.month}</td>
                  {isLeader && <td className="px-2 py-1.5"><b>{i.trainerName}</b><div className="text-[10px] text-slate-400">{i.branch}</div></td>}
                  <td className="px-2 py-1.5">{i.hours} / {i.targetHours}</td><td className="px-2 py-1.5">{i.extraHours} h</td><td className="px-2 py-1.5">{inr(i.rate)}</td>
                  <td className="px-2 py-1.5 font-black">{inr(i.amount)}</td>
                  <td className="px-2 py-1.5"><Pill tone={TONE[i.status]}>{i.status}</Pill></td>
                  <td className="px-2 py-1.5 text-[10.5px] text-slate-500">{i.approvedBy && `${i.status === 'rejected' ? 'Rejected' : 'Approved'} by ${i.approvedBy}`}{i.paidAt && ` · paid ${new Date(i.paidAt).toLocaleDateString('en-IN')}`}{i.paymentRef && ` · Ref ${i.paymentRef}`}{i.note && ` · ${i.note}`}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {data.canManage && i.status === 'pending' && <Btn tone="light" onClick={() => setAct({ item: i, kind: 'approve', amount: i.amount, note: '' })}>Approve / reject</Btn>}
                    {data.canManage && i.status === 'approved' && <Btn tone="teal" onClick={() => setAct({ item: i, kind: 'pay', ref: '' })}>Mark paid</Btn>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty>{loading ? 'Loading…' : isLeader ? 'Nothing for this month yet — click Generate from Hours Scorecard.' : 'No incentives yet.'}</Empty>}
      </Card>
      {act && (
        <Modal title={`${act.item.trainerName} · ${act.item.month}`} onClose={() => setAct(null)}>
          {act.kind === 'approve' ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">{act.item.extraHours} extra hours × {inr(act.item.rate)} = {inr(act.item.extraHours * act.item.rate)}</p>
              <div><label className={labelCls}>Amount to approve (₹)</label><input type="number" className={inputCls} value={act.amount} onChange={(e) => setAct({ ...act, amount: e.target.value })} /></div>
              <div><label className={labelCls}>Note</label><input className={inputCls} value={act.note} onChange={(e) => setAct({ ...act, note: e.target.value })} placeholder="Required to reject" /></div>
              <div className="flex justify-end gap-2"><Btn tone="danger" onClick={() => run({ action: 'reject', note: act.note })}>Reject</Btn><Btn tone="teal" onClick={() => run({ action: 'approve', amount: act.amount, note: act.note })}>Approve</Btn></div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-600">Pay {inr(act.item.amount)} to {act.item.trainerName}.</p>
              <div><label className={labelCls}>Payment reference (UTR / payroll month)</label><input className={inputCls} value={act.ref} onChange={(e) => setAct({ ...act, ref: e.target.value })} /></div>
              <div className="flex justify-end"><Btn tone="teal" onClick={() => run({ action: 'pay', paymentRef: act.ref })}>Mark paid</Btn></div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
