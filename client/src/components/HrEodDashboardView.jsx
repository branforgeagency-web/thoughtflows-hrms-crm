import React from 'react';
import { PhoneCall, Users, MapPin, IndianRupee, CalendarCheck, GraduationCap, Presentation } from 'lucide-react';
import { CALL_ROWS, DEMO_ROWS, BRANCH_ROWS, withTotals } from './HrEodSheet';

// ============================================================================
// EOD "Charts" view — the same live EOD numbers as the tables, as a dashboard:
// bar charts for counts, lists for fees / slots / admissions.
// One hue per chart (bars of one measure need no identity colour); values are
// printed at the bar end, so the text carries the number, never colour alone.
// ============================================================================
const n = (v) => Math.max(0, Number(v) || 0);
const inr = (v) => `₹${Math.round(n(v)).toLocaleString('en-IN')}`;

function Card({ title, icon: Icon, right, children, className = '' }) {
  return (
    <section className={`rounded-2xl bg-white border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden ${className}`}>
      <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h4 className="text-[13px] font-bold text-slate-800 flex items-center gap-2">
          {Icon && <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 grid place-items-center"><Icon className="w-3.5 h-3.5" /></span>}
          {title}
        </h4>
        {right}
      </header>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

// Horizontal bar chart — thin bars, rounded data end, value label at the end
function Bars({ rows, format = (v) => v, emptyText = 'Nothing yet today', barClass = 'bg-indigo-500' }) {
  const list = rows.filter((r) => r && r.label);
  const max = Math.max(1, ...list.map((r) => n(r.value)));
  if (!list.length || list.every((r) => !n(r.value))) {
    return <div className="py-6 text-center text-xs text-slate-400 italic">{emptyText}</div>;
  }
  return (
    <div className="space-y-2.5">
      {list.map((r) => {
        const pct = (n(r.value) / max) * 100;
        return (
          <div key={r.label} className="group" title={`${r.label}: ${format(n(r.value))}`}>
            <div className="flex items-center justify-between text-[11.5px] mb-1">
              <span className="text-slate-600 font-medium truncate pr-2">{r.label}</span>
              <span className="font-mono font-bold text-slate-900">{format(n(r.value))}</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100">
              <div
                className={`h-2 rounded-full ${barClass} transition-all duration-500 group-hover:brightness-110`}
                style={{ width: `${n(r.value) ? Math.max(pct, 2) : 0}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const Stat = ({ label, value }) => (
  <div className="rounded-xl bg-slate-50 px-3 py-2">
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
    <div className="text-base font-extrabold text-slate-900 font-mono">{value}</div>
  </div>
);

// Simple list rows for people / money
function ListRows({ rows, empty }) {
  if (!rows.length) return <div className="py-6 text-center text-xs text-slate-400 italic">{empty}</div>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((r, i) => (
        <li key={i} className="flex items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 truncate">{r.title || '—'}</div>
            {r.sub && <div className="text-[11px] text-slate-400 truncate">{r.sub}</div>}
          </div>
          {r.right && <div className="text-xs font-mono font-bold text-slate-900 shrink-0 text-right">{r.right}</div>}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- HR EOD ----
function HrCharts({ sheet }) {
  const s = withTotals(sheet);
  const HIDDEN = ['collegeCalls', 'collegeVisits', 'collegeSeminars', 'productionCalls', 'totalCalls', 'validCalls'];
  const callRows = CALL_ROWS.filter(([k]) => !HIDDEN.includes(k)).map(([k, label]) => ({ label, value: s.calls[k] }));
  const branchRows = BRANCH_ROWS.map((b) => ({ label: b, value: s.production[b] })).filter((r) => n(r.value) > 0)
    .sort((a, b) => n(b.value) - n(a.value));
  const fees = s.fees || [];
  const slots = s.slots || [];

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Calls breakdown" icon={PhoneCall}>
        <div className="grid grid-cols-3 gap-2 mb-4">
          <Stat label="Total" value={n(s.calls.totalCalls)} />
          <Stat label="Valid" value={n(s.calls.validCalls)} />
          <Stat label="Production" value={n(s.calls.productionCalls)} />
        </div>
        <Bars rows={callRows} emptyText="No calls marked as Call today" />
      </Card>

      <Card title="Enquiries by branch" icon={MapPin}>
        <div className="grid grid-cols-2 gap-2 mb-4">
          <Stat label="Today" value={s.productionTotal} />
          <Stat label="Till date" value={n(s.leadsTillDate)} />
        </div>
        <Bars rows={branchRows} emptyText="No enquiries added today" />
      </Card>

      <Card title="Demo / walk-in" icon={Presentation} right={<span className="text-xs font-mono font-bold text-slate-500">Total {s.demoTotal}</span>}>
        <Bars rows={DEMO_ROWS.map(([k, label]) => ({ label, value: s.demo[k] }))} emptyText="No demos or walk-ins today" />
      </Card>

      <Card title="Fees collected today" icon={IndianRupee}
        right={<span className="text-xs font-mono font-bold text-emerald-700">{inr(s.feeTotals.newAmt + s.feeTotals.oldAmt)}</span>}>
        <div className="grid grid-cols-2 gap-2 mb-3">
          <Stat label="New students" value={inr(s.feeTotals.newAmt)} />
          <Stat label="Old students" value={inr(s.feeTotals.oldAmt)} />
        </div>
        <ListRows
          empty="No fee collected today"
          rows={fees.map((f) => ({
            title: f.name,
            sub: [f.contact, f.mode].filter(Boolean).join(' · '),
            right: n(f.newAmt) ? `${inr(f.newAmt)} new` : `${inr(f.oldAmt)} old`
          }))}
        />
      </Card>

      <Card title="Exam slot bookings" icon={CalendarCheck} className="lg:col-span-2"
        right={<span className="text-xs font-mono font-bold text-slate-500">{slots.length} booked</span>}>
        <ListRows
          empty="No slots booked today"
          rows={slots.map((r) => ({ title: r.firstName, sub: [r.contact, r.examDate, r.mode].filter(Boolean).join(' · '), right: n(r.amount) ? inr(r.amount) : '' }))}
        />
      </Card>
    </div>
  );
}

// ------------------------------------------------------------ Branch EOD ----
function BranchCharts({ sheet }) {
  const p = sheet.production || {};
  const c = sheet.calls || {};
  const emp = sheet.employees || [];
  const fees = sheet.fees || [];
  const adm = sheet.admissions || [];
  const slots = sheet.slots || [];
  const trainers = sheet.trainers || [];
  const branch = sheet.branch || 'Branch';
  const feeTotal = n(sheet.feeTotals?.newAmt) + n(sheet.feeTotals?.oldAmt);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={`Production · ${branch}`} icon={PhoneCall}>
        <Bars rows={[
          { label: 'New calls', value: p.newCalls },
          { label: 'Production calls', value: p.productionCalls },
          { label: 'Pending fee calls', value: p.pendingFeeCalls },
          { label: 'Existing student calls', value: p.existingCalls },
          { label: 'Enquiries', value: p.enquiries },
          { label: 'Slots collected', value: p.slotsCollected }
        ]} />
      </Card>

      <Card title="Students admitted" icon={GraduationCap} right={<span className="text-xs font-mono font-bold text-slate-500">{n(p.leadsTillDate)} this month</span>}>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <Stat label="Offline today" value={n(p.leadsOffline)} />
          <Stat label="Online today" value={n(p.leadsOnline)} />
          <Stat label="Month" value={n(p.leadsTillDate)} />
        </div>
        <ListRows empty="No students admitted today" rows={adm.map((a) => ({ title: a.name, sub: [a.course, a.mode, a.hr].filter(Boolean).join(' · ') }))} />
      </Card>

      <Card title="Calls by employee" icon={Users} className="lg:col-span-2"
        right={<span className="text-xs font-bold text-slate-500">{n(sheet.reportsSubmitted)}/{n(sheet.reportsExpected)} EODs submitted</span>}>
        <div className="grid gap-x-8 gap-y-2.5 md:grid-cols-2">
          {emp.length ? emp.map((e) => {
            const max = Math.max(1, ...emp.map((x) => n(x.calls)));
            return (
              <div key={e.name} title={`${e.name}: ${n(e.calls)} calls · ${n(e.newLeads)} new enquiries · ${n(e.onlineDemo)} online demos · ${n(e.walkin)} walk-ins`}>
                <div className="flex items-center justify-between text-[11.5px] mb-1 gap-2">
                  <span className="text-slate-700 font-semibold truncate flex items-center gap-1.5">
                    {e.name}
                    <span className={`px-1.5 py-0 rounded-full text-[9.5px] font-bold ${e.submitted ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                      {e.submitted ? '✓ EOD' : 'EOD pending'}
                    </span>
                  </span>
                  <span className="font-mono font-bold text-slate-900 shrink-0">{n(e.calls)} <span className="text-slate-400 font-medium">· {n(e.newLeads)} enquiries</span></span>
                </div>
                <div className="h-2 rounded-full bg-slate-100">
                  <div className="h-2 rounded-full bg-indigo-500" style={{ width: `${n(e.calls) ? Math.max((n(e.calls) / max) * 100, 2) : 0}%` }} />
                </div>
              </div>
            );
          }) : <div className="py-6 text-center text-xs text-slate-400 italic md:col-span-2">No HR staff found for this branch</div>}
        </div>
      </Card>

      <Card title="Your own calls" icon={PhoneCall}>
        <Bars rows={[
          { label: 'New calls', value: c.newCalls },
          { label: 'Follow up calls', value: c.followUpCalls },
          { label: 'Pending fee calls', value: c.pendingFeeCalls },
          { label: 'Existing student calls', value: c.existingStudentCalls },
          { label: 'Unproductive calls', value: c.unproductiveCalls }
        ]} emptyText="No calls marked as Call today" />
      </Card>

      <Card title="Fees collected today" icon={IndianRupee} right={<span className="text-xs font-mono font-bold text-emerald-700">{inr(feeTotal)}</span>}>
        <ListRows empty="No fee collected today" rows={fees.map((f) => ({
          title: f.name,
          sub: [f.mode, f.collectedBy].filter(Boolean).join(' · '),
          right: n(f.newAmt) ? `${inr(f.newAmt)} new` : `${inr(f.oldAmt)} old`
        }))} />
      </Card>

      <Card title={`${branch} trainers`} icon={Presentation}>
        <Bars rows={trainers.map((t) => ({ label: t.trainer, value: n(t.onlineDemo) + n(t.offlineDemo) + n(t.mock) }))}
          emptyText="No demos or mock interviews by branch trainers today" />
      </Card>

      <Card title="Exam slot bookings" icon={CalendarCheck} right={<span className="text-xs font-mono font-bold text-slate-500">{slots.length} booked</span>}>
        <ListRows empty="No slots booked today" rows={slots.map((r) => ({ title: r.firstName, sub: [r.examDate, r.mode, r.by].filter(Boolean).join(' · '), right: n(r.amount) ? inr(r.amount) : '' }))} />
      </Card>
    </div>
  );
}

export default function HrEodDashboardView({ sheet }) {
  if (!sheet) return null;
  return sheet.kind === 'branch' ? <BranchCharts sheet={sheet} /> : <HrCharts sheet={sheet} />;
}
