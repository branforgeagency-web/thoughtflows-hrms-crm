import React from 'react';

// ============================================================================
// Branch Head / Business Lead EOD — the whole branch's day, built automatically
// (read-only). Sections follow the Branch Head EOD sheet:
//   Production data (branch) · Calls list (own) · Employee data · Fee collection
//   · New admissions · Slot booking · Branch class details (trainers) · Other works
// ============================================================================
const n = (v) => Math.max(0, Number(v) || 0);
const inr = (v) => `₹${Math.round(n(v)).toLocaleString('en-IN')}`;

const Box = ({ title, tone = 'yellow', children }) => (
  <div className="rounded-2xl border border-slate-300 overflow-hidden bg-white">
    <div className={`px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-center ${
      tone === 'teal' ? 'bg-[#2f7f8a] text-white' : tone === 'orange' ? 'bg-orange-400 text-slate-900' : tone === 'green' ? 'bg-lime-500 text-slate-900' : 'bg-yellow-300 text-slate-900'
    }`}>{title}</div>
    {children}
  </div>
);
const Th = ({ children, right }) => <th className={`bg-violet-200/80 text-slate-800 text-[10px] font-extrabold uppercase px-2 py-1.5 ${right ? 'text-right' : 'text-left'}`}>{children}</th>;
const Td = ({ children, right, bold }) => <td className={`border-t border-slate-200 px-2 py-1 text-xs ${right ? 'text-right font-mono' : ''} ${bold ? 'font-extrabold' : ''}`}>{children}</td>;
const Empty = ({ cols, text = 'None today' }) => <tr><td colSpan={cols} className="border-t border-slate-200 px-2 py-2 text-xs text-slate-400 italic">{text}</td></tr>;
const KV = ({ rows }) => (
  <table className="w-full">
    <tbody>
      {rows.map(([label, value, bold]) => (
        <tr key={label} className={bold ? 'bg-slate-50' : ''}><Td bold={bold}>{label}</Td><Td right bold>{value}</Td></tr>
      ))}
    </tbody>
  </table>
);

export default function HrBranchEodView({ sheet, hideOtherWork = false }) {
  if (!sheet) return null;
  const p = sheet.production || {};
  const c = sheet.calls || {};
  const emp = sheet.employees || [];
  const fees = sheet.fees || [];
  const adm = sheet.admissions || [];
  const slots = sheet.slots || [];
  const tr = sheet.trainers || [];
  const empTotal = (k) => emp.reduce((t, e) => t + n(e[k]), 0);
  const branch = sheet.branch || 'Branch';

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Box title={`Production data · ${branch}`}>
          <KV rows={[
            ['Total no of new calls', n(p.newCalls)],
            ['Total production calls', n(p.productionCalls)],
            ['Total pending fee calls', n(p.pendingFeeCalls)],
            ['Total existing calls', n(p.existingCalls)],
            ['No of enquiries', n(p.enquiries)],
            [`No of leads in offline (${branch}) · admitted today`, n(p.leadsOffline), true],
            ['No of leads in online · admitted today', n(p.leadsOnline), true],
            [`No of leads till date (${branch}) · admitted this month`, n(p.leadsTillDate), true],
            ['No of slot collected', n(p.slotsCollected)]
          ]} />
        </Box>
        <Box title="Calls list (own)" tone="green">
          <KV rows={[
            ['New calls', n(c.newCalls)],
            ['Follow up calls', n(c.followUpCalls)],
            ['Total production calls', n(c.productionCalls)],
            ['Pending fee calls', n(c.pendingFeeCalls)],
            ['Existing student calls', n(c.existingStudentCalls)],
            ['Total unproductive calls', n(c.unproductiveCalls)],
            ['Total calls', n(c.totalCalls), true]
          ]} />
        </Box>
      </div>

      {sheet.reportsExpected !== undefined && (
        <div className={`rounded-xl border px-3 py-2 text-xs font-bold ${n(sheet.reportsSubmitted) < n(sheet.reportsExpected) ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {n(sheet.reportsSubmitted)} of {n(sheet.reportsExpected)} employee EOD reports submitted — the branch numbers add up the submitted reports only.
        </div>
      )}

      <Box title="Employee data" tone="teal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px]">
            <thead><tr><Th>Employee</Th><Th>EOD</Th><Th right>New lead</Th><Th right>Online demo</Th><Th right>Walk-in</Th><Th right>Existing walk-in</Th><Th right>Calls</Th></tr></thead>
            <tbody>
              {emp.map((e) => (
                <tr key={e.name} className={e.submitted === false ? 'text-slate-400' : ''}>
                  <Td>{e.name}</Td>
                  <Td>{e.submitted === false
                    ? <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">Not submitted</span>
                    : <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Submitted{e.submittedAt ? ` ${new Date(e.submittedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>}</Td>
                  <Td right>{n(e.newLeads)}</Td><Td right>{n(e.onlineDemo)}</Td><Td right>{n(e.walkin)}</Td><Td right>{n(e.existingWalkin)}</Td><Td right>{n(e.calls)}</Td>
                </tr>
              ))}
              {!emp.length && <Empty cols={7} text="No HR staff found for this branch" />}
              <tr className="bg-slate-50"><Td bold>Total</Td><Td /><Td right bold>{empTotal('newLeads')}</Td><Td right bold>{empTotal('onlineDemo')}</Td><Td right bold>{empTotal('walkin')}</Td><Td right bold>{empTotal('existingWalkin')}</Td><Td right bold>{empTotal('calls')}</Td></tr>
            </tbody>
          </table>
        </div>
      </Box>

      <Box title="Fee collection data" tone="teal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead><tr><Th>Student</Th><Th right>New student</Th><Th right>Old student</Th><Th>Mode</Th><Th>Collected by</Th></tr></thead>
            <tbody>
              {fees.map((f, i) => (
                <tr key={i}><Td>{f.name}</Td><Td right>{n(f.newAmt) ? inr(f.newAmt) : ''}</Td><Td right>{n(f.oldAmt) ? inr(f.oldAmt) : ''}</Td><Td>{f.mode}</Td><Td>{f.collectedBy}</Td></tr>
              ))}
              {!fees.length && <Empty cols={5} text="No fee collected today" />}
              <tr className="bg-slate-50">
                <Td bold>Total</Td><Td right bold>{inr(sheet.feeTotals?.newAmt)}</Td><Td right bold>{inr(sheet.feeTotals?.oldAmt)}</Td>
                <Td /><Td bold>{inr(n(sheet.feeTotals?.newAmt) + n(sheet.feeTotals?.oldAmt))}</Td>
              </tr>
            </tbody>
          </table>
        </div>
      </Box>

      <Box title="New admissions" tone="teal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead><tr><Th>Student</Th><Th>Course</Th><Th>Branch</Th><Th>Mode</Th><Th>HR</Th></tr></thead>
            <tbody>
              {adm.map((a, i) => <tr key={i}><Td>{a.name}</Td><Td>{a.course}</Td><Td>{a.branch}</Td><Td>{a.mode}</Td><Td>{a.hr}</Td></tr>)}
              {!adm.length && <Empty cols={5} text="No admissions today" />}
            </tbody>
          </table>
        </div>
      </Box>

      <Box title="Slot booking" tone="teal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead><tr><Th>First name</Th><Th>Contact</Th><Th>Exam date</Th><Th>Mode</Th><Th right>Amount</Th><Th>HR</Th></tr></thead>
            <tbody>
              {slots.map((s, i) => <tr key={i}><Td>{s.firstName}</Td><Td>{s.contact}</Td><Td>{s.examDate}</Td><Td>{s.mode}</Td><Td right>{n(s.amount) ? inr(s.amount) : ''}</Td><Td>{s.by}</Td></tr>)}
              {!slots.length && <Empty cols={6} />}
            </tbody>
          </table>
        </div>
      </Box>

      <Box title={`${branch} class details`} tone="orange">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px]">
            <thead><tr><Th>Trainer</Th><Th right>Online demo / intro</Th><Th right>Offline demo</Th><Th right>Mock</Th></tr></thead>
            <tbody>
              {tr.map((t) => <tr key={t.trainer}><Td>{t.trainer}</Td><Td right>{n(t.onlineDemo)}</Td><Td right>{n(t.offlineDemo)}</Td><Td right>{n(t.mock)}</Td></tr>)}
              {!tr.length && <Empty cols={4} text="No demos or mock interviews by branch trainers today" />}
            </tbody>
          </table>
        </div>
      </Box>

      {!hideOtherWork && (
        <Box title="Other works">
          <div className="p-3">
            {sheet.otherWorkNote
              ? <p className="text-xs whitespace-pre-wrap text-slate-800 leading-relaxed">{sheet.otherWorkNote}</p>
              : <span className="text-xs text-slate-400 italic">—</span>}
          </div>
        </Box>
      )}

      <p className="text-[11px] text-slate-500">
        Built live from your branch employees&apos; work today (no need to wait for their EOD submission), plus your own calls, the branch&apos;s leads and admissions, and the branch trainers&apos; sessions
        {sheet.generatedAt ? ` · updated ${new Date(sheet.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}.
        {Array.isArray(sheet.untracked) && sheet.untracked.length ? ` Not recorded in the app, so not shown: ${sheet.untracked.join(', ')}.` : ''}
      </p>
    </div>
  );
}
