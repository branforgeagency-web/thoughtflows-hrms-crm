import React, { useCallback, useEffect, useMemo, useState } from 'react';
import MenuSearch from './MenuSearch';
import { useSideMenu, MenuButton } from './SideMenu';
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, Award, BarChart3, Briefcase, Building2, CheckCircle2, ChevronRight,
  GraduationCap, Home, Layers, LogOut, Mail, Megaphone, MessageCircle, Phone, PhoneCall, RefreshCw, Settings,
  UserCheck, UserPlus, Users, Workflow
} from 'lucide-react';
import { getAuthToken, getFoundersHub, onDataUpdateSoon } from '../services/api';
import StaffChatPanel from './staffchat/StaffChatPanel';

// Founders Hub — the business at a glance. Every number comes from the live data of the
// HR, Admin (fees), Training, CCCP, Marketing and Student dashboards (GET /leadership/founders).
// Its own look: royal navy and gold, with an engraved rosette like the one on share certificates
// (no other dashboard uses it). Its cards open every department dashboard as that department's head, through the same "view as" that Admin → View Dashboards uses.

const C = { bar: '#21409a', barSoft: '#dcc593', due: '#d9bb79', overdue: '#c4441c' };

// Team chat drawn in this dashboard's navy instead of its usual teal
const CHAT_COLORS = { '--chat': '#12265f', '--chat-hover': '#21409a', '--chat-bubble': '#21409a', '--chat-soft': '#e8edfa', '--chat-ink': '#21409a' };

const TABS = [
  { key: 'overview', label: 'Home', icon: Home },
  { key: 'branches', label: 'Branches', icon: Building2 },
  { key: 'departments', label: 'Department figures', icon: BarChart3 },
  { key: 'chat', label: 'Team chat', icon: MessageCircle }
];

const isFounder = (u) => /^\s*founder\s*$/i.test(String(u?.role || ''));
const initials = (name) => String(name || 'F').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// Every department, opened as its head. `view` is what App's handleAdminView needs;
// Operations opens the Operational Head desk inside the Leadership Hub instead.
const DESKS = [
  {
    id: 'hr', title: 'HR', icon: Users,
    text: 'Enquiries, calls, follow-ups, admissions and fees in every branch',
    stats: (d) => [['Enquiries this month', num(d.headline.enquiriesThisMonth)], ['Admissions this month', num(d.headline.admissionsThisMonth)], ['Open leads', num(d.hr.openLeads)]],
    view: (u) => ({
      dept: 'hr', desk: 'head', label: 'HR, all branches',
      as: { name: u?.name || 'Founder', role: 'HR Department Head', department: 'hr' },
      viewScope: { mode: 'all', label: 'All Branches · All HRs', founder: isFounder(u) }
    })
  },
  {
    id: 'training', title: 'Trainer', icon: GraduationCap,
    text: 'Trainers, batches, attendance, syllabus and demos',
    stats: (d) => [['Trainers', num(d.training.trainers)], ['Active batches', num(d.training.activeBatches)], ['Active students', num(d.training.activeStudents)]],
    view: (u) => ({
      dept: 'training', desk: 'head', label: 'Trainers, all branches',
      as: { name: u?.name || 'Founder', role: 'Department Head of Training', department: 'training', trainerRole: 'head', visiting: true }
    })
  },
  {
    id: 'cccp', title: 'CCCP', icon: Briefcase,
    text: 'Certification, company interviews and placement',
    stats: (d) => [['Certified', num(d.cccp.certified)], ['Ready to place', num(d.cccp.placementReady)], ['Placed', num(d.cccp.placedTotal)]],
    view: () => ({ dept: 'cccp', label: 'CCCP and placement' })
  },
  {
    id: 'marketing', title: 'Marketing', icon: Megaphone,
    text: 'Campaigns, ads, creatives and lead sources',
    stats: (d) => [['Live campaigns', num(d.marketing.activeCampaigns)], ['Spend this month', inrShort(d.marketing.spendThisMonth)], ['Cost per enquiry', inrOrDash(d.marketing.costPerLead)]],
    view: () => ({ dept: 'marketing', label: 'Marketing' })
  },
  {
    id: 'operations', title: 'Operations', icon: Workflow,
    text: 'Branch work, approvals, escalations and staff',
    stats: (d) => [['Approvals waiting', num(d.people.pendingApprovals)], ['Open escalations', num(d.people.openEscalations)], ['Branches', num((d.branches || []).length)]]
  },
  {
    id: 'admin', title: 'Admin', icon: Settings,
    text: 'User accounts, payroll, branches and every role desk',
    stats: (d) => [['Total staff', num(d.people.staff)], ['Logged in today', num(d.people.presentToday)], ['Fees overdue', inrShort(d.fees.overdue)]],
    view: () => ({ dept: 'admin', label: 'Admin & Management' })
  }
];

const inr = (n) => {
  const v = Number(n) || 0;
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
};
// One decimal, for the narrow figures on the dashboard cards
const inrShort = (n) => {
  const v = Number(n) || 0;
  if (v >= 10000000) return `₹${+(v / 10000000).toFixed(1)} Cr`;
  if (v >= 100000) return `₹${+(v / 100000).toFixed(1)} L`;
  return inr(v);
};
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
const pctText = (n) => (n == null ? '—' : `${n}%`);
const inrOrDash = (n) => (n == null ? '—' : inr(n));
const monthName = (key, opts = { month: 'long' }) => {
  if (!key) return '';
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', opts);
};
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

// The four monthly figures. Picking one shows its last six months in the chart.
const METRICS = [
  { key: 'revenue', label: 'Fees collected', of: (t) => t.revenue, fmt: inr },
  { key: 'admissions', label: 'Admissions', of: (t) => t.admissions, fmt: num },
  { key: 'enquiries', label: 'Enquiries', of: (t) => t.enquiries, fmt: num },
  { key: 'conversion', label: 'Conversion', of: (t) => (t.enquiries ? Math.round((t.admissions / t.enquiries) * 1000) / 10 : null), fmt: pctText }
];

// The running month is never compared as if it were complete: totals are shown as a share
// of last month's full total, and conversion simply shows last month's rate.
const compareText = (metric, now, prev, prevMonth) => {
  const name = monthName(prevMonth);
  if (prev == null) return `No ${name} figure`;
  if (metric.key === 'conversion' || !prev) return `${metric.fmt(prev)} in ${name}`;
  return `${Math.round(((now || 0) / prev) * 100)}% of ${name}'s ${metric.fmt(prev)}`;
};

// Last good result, so reopening Founders Hub shows figures at once while they refresh.
// Kept in memory only and tied to the login that loaded it.
let memo = { token: '', data: null };

const PANEL = 'rounded-2xl border border-[#d6ddec] bg-white';
const amberFocus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d9bb79]';
const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#21409a]';

// Engraved rosette: one ellipse turned many times, in fine gold lines. Decoration only.
const ROSETTE = Array.from({ length: 30 }, (_, i) => i * 6);
function Rosette({ className = '' }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute ${className}`}>
      <svg viewBox="0 0 400 400" className="h-full w-full" fill="none" stroke="#c9a45c" strokeWidth="0.7">
        {ROSETTE.map((a) => <ellipse key={a} cx="200" cy="200" rx="196" ry="92" transform={`rotate(${a} 200 200)`} />)}
      </svg>
    </span>
  );
}

function Section({ title, note, children, className = '' }) {
  return (
    <section className={`${PANEL} p-5 sm:p-6 min-w-0 ${className}`}>
      <h3 className="text-lg font-extrabold tracking-tight text-[#101a36]">{title}</h3>
      {note && <p className="text-[13px] text-[#566079] mt-0.5">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function MonthPanel({ data }) {
  const [active, setActive] = useState('revenue');
  const trend = data.trend || [];
  const metric = METRICS.find((m) => m.key === active);
  const now = trend[trend.length - 1] || {};
  const prev = trend[trend.length - 2] || {};
  const max = Math.max(1, ...trend.map((t) => metric.of(t) || 0));

  return (
    <section className={`${PANEL} grid grid-cols-1 lg:grid-cols-[minmax(320px,2fr)_3fr] overflow-hidden`}>
      <div className="flex flex-col divide-y divide-[#e0e5f0] border-b border-[#e0e5f0] lg:border-b-0 lg:border-r" role="group" aria-label="Choose a figure to chart">
        {METRICS.map((m) => {
          const on = m.key === active;
          return (
            <button
              key={m.key}
              type="button"
              aria-pressed={on}
              onClick={() => setActive(m.key)}
              className={`flex-1 text-left px-5 py-4 flex items-center justify-between gap-4 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#21409a] ${on ? 'bg-[#e8edfa]' : 'hover:bg-[#f5f7fc]'}`}
            >
              <span className="min-w-0">
                <span className="block text-sm font-bold text-[#101a36]">{m.label}</span>
                <span className="block text-xs text-[#566079] mt-0.5">{compareText(m, m.of(now), m.of(prev), data.prevMonth)}</span>
              </span>
              <span className={`text-2xl font-extrabold tracking-tight lining-nums tabular-nums whitespace-nowrap ${on ? 'text-[#21409a]' : 'text-[#101a36]'}`}>{m.fmt(m.of(now))}</span>
            </button>
          );
        })}
      </div>

      <div className="p-5 sm:p-7 flex flex-col min-w-0">
        <h3 className="text-sm font-bold text-[#101a36]">{metric.label}, last six months</h3>
        <div className="mt-5 flex-1 min-h-[220px] flex items-stretch gap-2 sm:gap-5 border-b border-[#a9b4cf]">
          {trend.map((t, i) => {
            const v = metric.of(t);
            const last = i === trend.length - 1;
            return (
              <div key={t.month} className="flex-1 min-w-0 flex flex-col justify-end items-center">
                <span className={`text-[10px] sm:text-[13px] tracking-tight sm:tracking-normal tabular-nums mb-1.5 whitespace-nowrap ${last ? 'font-bold text-[#101a36]' : 'text-[#566079]'}`}>{metric.fmt(v)}</span>
                <div className="w-full max-w-[56px] h-[170px] flex items-end">
                  <div
                    className="w-full rounded-t-sm motion-safe:transition-[height] duration-300"
                    style={{ height: v ? `${Math.max(2, (v / max) * 100)}%` : 0, background: last ? C.bar : C.barSoft }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 sm:gap-5 mt-2">
          {trend.map((t, i) => (
            <div key={t.month} className={`flex-1 min-w-0 text-center text-xs ${i === trend.length - 1 ? 'font-bold text-[#101a36]' : 'text-[#566079]'}`}>
              {monthName(t.month, { month: 'short' })}
              {i === trend.length - 1 && <span className="block font-normal text-[#566079]">so far</span>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function FeesDue({ fees }) {
  const total = Number(fees.outstanding) || 0;
  const overdue = Math.min(total, Number(fees.overdue) || 0);
  const later = total - overdue;
  const w = total ? (overdue / total) * 100 : 0;
  return (
    <Section title="Fees still to collect">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <span className="text-[30px] leading-none font-extrabold tracking-tight text-[#101a36] lining-nums tabular-nums">{inr(total)}</span>
        <span className="text-sm text-[#566079]">from {plural(fees.studentsWithDues, 'student')}</span>
      </div>
      {total > 0 && (
        <>
          <div className="flex gap-0.5 h-3 mt-4" aria-hidden="true">
            {overdue > 0 && <div className="rounded-sm" style={{ width: `${w}%`, minWidth: 4, background: C.overdue }} />}
            {later > 0 && <div className="rounded-sm flex-1" style={{ background: C.due }} />}
          </div>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-[#36405c]"><span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: C.overdue }} />Overdue, {plural(fees.overdueStudents, 'student')}</dt>
              <dd className="font-bold text-[#101a36] tabular-nums">{inr(overdue)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-[#36405c]"><span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: C.due }} />Not overdue</dt>
              <dd className="font-bold text-[#101a36] tabular-nums">{inr(later)}</dd>
            </div>
          </dl>
        </>
      )}
      <dl className="mt-4 pt-4 border-t border-[#e0e5f0] grid grid-cols-2 gap-4 text-sm">
        <div><dt className="text-[#566079]">Collected all time</dt><dd className="font-bold text-[#101a36] mt-0.5">{inr(fees.collectedAllTime)}</dd></div>
        <div><dt className="text-[#566079]">Collected per admission</dt><dd className="font-bold text-[#101a36] mt-0.5">{inrOrDash(fees.avgPerAdmission)}</dd></div>
      </dl>
    </Section>
  );
}

function NeedsYou({ data, onOpenBranches, onOpenOperations }) {
  const { people, fees, training, branches = [] } = data;
  const quiet = branches.filter((b) => b.enquiries > 0 && !b.admissions);
  const items = [
    people.openEscalations > 0 && { key: 'esc', text: plural(people.openEscalations, 'open escalation'), hint: 'In the Escalation Desk', go: onOpenOperations },
    people.pendingApprovals > 0 && { key: 'app', text: `${plural(people.pendingApprovals, 'approval')} waiting`, hint: 'In Operational Head, Approvals', go: onOpenOperations },
    fees.overdue > 0 && { key: 'due', text: `${inr(fees.overdue)} in overdue fees`, hint: 'See what each branch has to collect', go: () => onOpenBranches('outstanding') },
    quiet.length > 0 && { key: 'quiet', text: `${plural(quiet.length, 'branch', 'branches')} with enquiries but no admissions`, hint: quiet.slice(0, 3).map((b) => b.name).join(', ') + (quiet.length > 3 ? ` and ${quiet.length - 3} more` : ''), go: () => onOpenBranches('enquiries') },
    training.avgAttendance != null && training.avgAttendance < 75 && { key: 'att', text: `Class attendance is ${training.avgAttendance}%`, hint: 'Below the 75% mark' }
  ].filter(Boolean);

  return (
    <Section title="Needs your attention">
      {!items.length && (
        <p className="flex items-center gap-2 text-sm text-[#566079]"><CheckCircle2 className="w-4 h-4 text-emerald-600" /> No approvals, escalations or overdue fees are waiting.</p>
      )}
      <ul className="-my-1 divide-y divide-[#e0e5f0]">
        {items.map((it) => {
          const body = (
            <>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[#101a36]">{it.text}</span>
                <span className="block text-[13px] text-[#566079] mt-0.5">{it.hint}</span>
              </span>
              {it.go && <ChevronRight className="w-4 h-4 text-[#8490ab] shrink-0" />}
            </>
          );
          return (
            <li key={it.key}>
              {it.go
                ? <button type="button" onClick={it.go} className={`w-full py-3 flex items-center justify-between gap-3 text-left rounded-2xl hover:bg-[#f5f7fc] cursor-pointer ${focusRing}`}>{body}</button>
                : <div className="py-3 flex items-center justify-between gap-3">{body}</div>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// Ranked rows with a thin bar under each name. `side` is the smaller text beside the value.
function BarList({ rows, empty }) {
  if (!rows.length) return <p className="text-sm text-[#566079]">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-[#36405c] truncate" title={r.label}>{r.label}</span>
            <span className="whitespace-nowrap">
              {r.side && <span className="text-[13px] text-[#566079] mr-2">{r.side}</span>}
              <b className="text-[#101a36] tabular-nums">{num(r.value)}</b>
            </span>
          </div>
          <div className="h-1.5 mt-1.5 bg-[#e0e5f0] rounded-sm"><div className="h-full rounded-sm" style={{ width: r.value ? `${Math.max(1, (r.value / max) * 100)}%` : 0, background: C.bar }} /></div>
        </li>
      ))}
    </ul>
  );
}

function Figure({ icon: Icon, label, value, note }) {
  return (
    <div className={`${PANEL} flex items-start justify-between gap-3 p-5`}>
      <div className="min-w-0">
        <dt className="text-sm font-semibold text-[#36405c]">{label}</dt>
        <dd className="mt-1.5 text-3xl font-extrabold leading-tight tracking-tight tabular-nums">{value}</dd>
        <dd className="mt-1 text-xs text-[#566079]">{note}</dd>
      </div>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#c9a45c] bg-[#fbf7ee] text-[#21409a]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
    </div>
  );
}

// Overall counts for every branch together: the money first, then people
function Counts({ data }) {
  const { headline: h, hr, fees, training, cccp, people, branches = [] } = data;
  const month = monthName(data.month);
  return (
    <section aria-label="Overall counts">
      <h2 className="mb-4 text-2xl font-extrabold tracking-tight">Overall counts for all branches</h2>
      <dl className="grid gap-4 md:grid-cols-2">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b1a45] to-[#21409a] p-6 text-white">
          <Rosette className="hidden sm:block -right-20 -top-24 h-[340px] w-[340px] opacity-40" />
          <dt className="relative text-sm font-semibold text-[#dce3f5]">Fees collected in {month}</dt>
          <dd className="relative mt-2 text-4xl font-extrabold leading-tight tracking-tight tabular-nums 2xl:text-5xl">{inr(fees.collectedThisMonth)}</dd>
          <dd className="relative mt-1 text-[13px] text-[#dce3f5]">{inr(fees.collectedAllTime)} collected all time</dd>
        </div>
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#f0d999] to-[#cfa44a] p-6 text-[#101a36]">
          <dt className="text-sm font-semibold">Fees pending</dt>
          <dd className="mt-2 text-4xl font-extrabold leading-tight tracking-tight tabular-nums 2xl:text-5xl">{inr(fees.outstanding)}</dd>
          <dd className="mt-1 text-[13px]">from {plural(fees.studentsWithDues, 'student')}</dd>
        </div>
      </dl>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure icon={PhoneCall} label="Enquiries" value={num(hr.funnel?.[0]?.n)} note={`${num(h.enquiriesThisMonth)} in ${month}`} />
        <Figure icon={Users} label="Active students" value={num(training.activeStudents)} note={`${num(training.online)} online, ${num(training.classroom)} classroom`} />
        <Figure icon={Award} label="Certified" value={num(cccp.certified)} note={`${pctText(cccp.certificationRate)} of all students`} />
        <Figure icon={Briefcase} label="Placed" value={num(cccp.placedTotal)} note={`${num(cccp.placedThisMonth)} in ${month}`} />
      </dl>
      <dl className="mt-4 grid gap-4 md:grid-cols-3">
        <Figure icon={UserPlus} label="Admissions" value={num(h.admissionsThisMonth)} note={`in ${month}`} />
        <Figure icon={Layers} label="Active batches" value={num(training.activeBatches)} note={`${plural(training.trainers, 'trainer')}, ${plural(branches.length, 'branch', 'branches')}`} />
        <Figure icon={UserCheck} label="Staff logged in" value={num(people.presentToday)} note={`of ${num(people.staff)} today`} />
      </dl>
    </section>
  );
}

function Desks({ data, onOpen }) {
  return (
    <section aria-label="Dashboards">
      <h2 className="mb-1 text-2xl font-extrabold tracking-tight">Open a dashboard</h2>
      <p className="mb-4 text-sm text-[#566079]">Each one opens as the department head, with every branch included.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {DESKS.map((c) => {
          const Icon = c.icon;
          return (
            <button key={c.id} type="button" onClick={() => onOpen(c)}
              className={`group flex flex-col overflow-hidden ${PANEL} text-left transition-shadow hover:shadow-[0_10px_28px_rgba(16,26,54,0.16)] cursor-pointer ${focusRing}`}>
              <span className="flex min-h-[110px] w-full items-start justify-between gap-3 border-b-2 border-[#c9a45c] bg-gradient-to-r from-[#0b1a45] to-[#1c3a8f] p-5 text-white">
                <span className="min-w-0">
                  <span className="block text-xl font-extrabold leading-tight">{c.title}</span>
                  <span className="mt-1 block text-[13px] text-[#dce3f5]">{c.text}</span>
                </span>
                <Icon className="h-7 w-7 shrink-0 text-[#ecd6a4]" strokeWidth={1.6} aria-hidden="true" />
              </span>
              <span className="grid w-full flex-1 grid-cols-3 content-start gap-3 p-5">
                {(data ? c.stats(data) : [['\u00a0', '–'], ['\u00a0\u00a0', '–'], ['\u00a0\u00a0\u00a0', '–']]).map(([label, value]) => (
                  <span key={label} className="flex min-w-0 flex-col">
                    <span className="text-lg font-extrabold tabular-nums whitespace-nowrap sm:text-xl">{value}</span>
                    <span className="text-xs text-[#566079]">{label}</span>
                  </span>
                ))}
              </span>
              <span className="flex w-full items-center justify-between bg-[#e8edfa] px-5 py-3.5 text-sm font-bold text-[#21409a]">Open {c.title} dashboard <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1 motion-reduce:transform-none" /></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Overview({ data, onOpenBranches, onOpenOperations, onOpenDesk }) {
  const { hr, fees, training, marketing } = data;
  const funnel = hr.funnel || [];
  const all = funnel[0]?.n || 0;
  return (
    <div className="space-y-7">
      <Counts data={data} />
      <Desks data={data} onOpen={onOpenDesk} />
      <section aria-label="This month" className="space-y-5">
      <h2 className="text-2xl font-extrabold tracking-tight">{monthName(data.month)} so far</h2>
      <MonthPanel data={data} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <NeedsYou data={data} onOpenBranches={onOpenBranches} onOpenOperations={onOpenOperations} />
        <FeesDue fees={fees} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Section title="From enquiry to admission" note="All enquiries, all time">
          <BarList empty="No enquiries yet." rows={funnel.map((f, i) => ({ key: f.key, label: f.label, value: f.n, side: i > 0 && all ? `${Math.round((f.n / all) * 100)}%` : '' }))} />
        </Section>
        <Section title="Where enquiries come from" note="This month">
          <BarList empty="No enquiries yet this month." rows={(marketing.sources || []).map((s) => ({ key: s.source, label: s.source, value: s.leads, side: `${num(s.admitted)} admitted` }))} />
        </Section>
        <Section title="What students are studying" note="Active students by course">
          <BarList empty="No active students." rows={(training.courseMix || []).map((c) => ({ key: c.course, label: c.course, value: c.n }))} />
        </Section>
      </div>
      </section>
    </div>
  );
}

const BRANCH_COLS = [
  { key: 'revenue', label: 'Fees collected', fmt: inr },
  { key: 'admissions', label: 'Admissions', fmt: num },
  { key: 'enquiries', label: 'Enquiries', fmt: num },
  { key: 'conversion', label: 'Conversion', fmt: pctText },
  { key: 'active', label: 'Active students', fmt: num },
  { key: 'outstanding', label: 'Still to collect', fmt: inr },
  { key: 'placed', label: 'Placed', fmt: num }
];

function Branches({ data, sort, onSort }) {
  const rows = useMemo(
    () => [...(data.branches || [])].sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || b.revenue - a.revenue),
    [data.branches, sort]
  );
  const max = Math.max(1, ...rows.map((b) => b[sort] || 0));
  return (
    <Section title="Branches" note={`Fees, admissions, enquiries and conversion are for ${monthName(data.month)}. Choose a column to rank by it.`}>
      <div className="overflow-x-auto -mx-5 sm:-mx-6">
        <table className="w-full text-sm min-w-[920px]">
          <thead>
            <tr className="border-b border-[#cad3e6] text-[13px]">
              <th scope="col" className="text-left font-semibold text-[#566079] py-2.5 pl-5 sm:pl-6 pr-3 sticky left-0 bg-white">Branch</th>
              {BRANCH_COLS.map((c) => (
                <th key={c.key} scope="col" aria-sort={sort === c.key ? 'descending' : 'none'} className="text-right py-2.5 px-3 last:pr-6 whitespace-nowrap">
                  <button type="button" onClick={() => onSort(c.key)} className={`inline-flex items-center gap-1 rounded cursor-pointer ${focusRing} ${sort === c.key ? 'font-bold text-[#101a36]' : 'font-semibold text-[#566079] hover:text-[#101a36]'}`}>
                    {sort === c.key && <ArrowDown className="w-3.5 h-3.5" />}{c.label}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e0e5f0]">
            {rows.map((b) => (
              <tr key={b.name}>
                <th scope="row" className="text-left font-semibold text-[#101a36] py-3 pl-5 sm:pl-6 pr-3 sticky left-0 bg-white whitespace-nowrap">
                  {b.name}{b.city && b.city !== b.name && <span className="block text-[13px] font-normal text-[#566079]">{b.city}</span>}
                </th>
                {BRANCH_COLS.map((c) => (
                  <td key={c.key} className={`text-right py-3 px-3 last:pr-6 tabular-nums ${sort === c.key ? 'font-bold text-[#101a36]' : 'text-[#36405c]'}`}>
                    {c.fmt(b[c.key])}
                    {sort === c.key && (
                      <div className="h-1.5 mt-1.5 ml-auto w-24 bg-[#e0e5f0] rounded-sm flex justify-end"><div className="h-full rounded-sm" style={{ width: `${((b[c.key] || 0) / max) * 100}%`, background: C.bar }} /></div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="py-8 text-center text-[#566079]">No branches yet. Add them in Admin & Management.</td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Facts({ title, rows }) {
  return (
    <Section title={title}>
      <dl className="-my-2.5 divide-y divide-[#e0e5f0]">
        {rows.map(([label, value, hint]) => (
          <div key={label} className="py-2.5 flex items-baseline justify-between gap-4">
            <dt className="text-sm text-[#36405c]">{label}{hint && <span className="block text-[13px] text-[#566079]">{hint}</span>}</dt>
            <dd className="text-base font-bold text-[#101a36] tabular-nums whitespace-nowrap">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Departments({ data }) {
  const { headline: h, hr, training, cccp, marketing, people } = data;
  const spend = marketing.channelSpend || [];
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
      <Facts title="HR and admissions" rows={[
        ['Admissions this month', num(h.admissionsThisMonth)],
        ['Calls this month', num(hr.callsThisMonth), `${pctText(hr.connectRate)} connected`],
        ['Demos this month', num(hr.demosThisMonth), `${num(hr.demosAttendedThisMonth)} attended (${pctText(hr.demoShowRate)})`],
        ['Open leads', num(hr.openLeads), 'Not admitted or closed']
      ]} />
      <Facts title="Training" rows={[
        ['Active students', num(training.activeStudents), `${num(training.onHold)} on hold`],
        ['Online / classroom', `${num(training.online)} / ${num(training.classroom)}`],
        ['Active batches', num(training.activeBatches), plural(training.trainers, 'trainer')],
        ['Average attendance', pctText(training.avgAttendance)],
        ['Syllabus completed', num(training.syllabusCompleted), 'Students']
      ]} />
      <Facts title="CCCP and placement" rows={[
        ['Students placed', num(cccp.placedTotal), `${num(cccp.placedThisMonth)} this month`],
        ['Ready to place', num(cccp.placementReady)],
        ['Certified', num(cccp.certified), `${pctText(cccp.certificationRate)} of students`],
        ['Companies', num(cccp.companies), `${num(cccp.companiesHiring)} hiring, ${plural(cccp.openVacancies, 'open role')}`],
        ['Colleges', num(cccp.colleges), `${num(cccp.collegesMou)} with a signed MoU`]
      ]} />
      <Facts title="Marketing" rows={[
        ['Spend this month', inr(marketing.spendThisMonth), spend.map((c) => `${c.channel} ${inr(c.amount)}`).join(', ')],
        ['Live campaigns', num(marketing.activeCampaigns), `${inr(marketing.activeBudget)} budget`],
        ['Cost per enquiry', inrOrDash(marketing.costPerLead)],
        ['Cost per admission', inrOrDash(marketing.costPerAdmission)]
      ]} />
      <Facts title="People" rows={[
        ['Total staff', num(people.staff)],
        ['Logged in today', num(people.presentToday), people.staff ? `${Math.round((people.presentToday / people.staff) * 100)}% of staff` : ''],
        ['Approvals waiting', num(people.pendingApprovals)],
        ['Open escalations', num(people.openEscalations)]
      ]} />
    </div>
  );
}

// Takes the same room as the overall counts, so the dashboard cards below do not jump
function Skeleton() {
  const block = 'rounded-2xl bg-[#d6ddec] motion-safe:animate-pulse';
  return (
    <div role="status">
      <h2 className="text-2xl font-extrabold tracking-tight">Overall counts for all branches</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className={`${block} h-[140px]`} />)}</div>
      <div className={`${block} mt-4 h-[126px] grid place-items-center px-5 text-center text-sm font-semibold text-[#12265f]`}>Adding up every branch and department. You can open a dashboard while this loads.</div>
    </div>
  );
}

export default function FoundersHubView({ currentUser, onOpenDesk, onOpenOperations, onBack, onLogout }) {
  const [data, setData] = useState(() => (memo.token && memo.token === getAuthToken() ? memo.data : null));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const side = useSideMenu(1280); // ☰: full menu or only icons
  const [branchSort, setBranchSort] = useState('revenue');

  const load = useCallback(async () => {
    setLoading(true);
    const token = getAuthToken();
    try {
      const d = await getFoundersHub(setData);
      memo = { token, data: d };
      setData(d);
      setError('');
    } catch (e) { setError(e?.response?.data?.error || e.message || 'Could not load Founders Hub'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
    const unsub = onDataUpdateSoon(load, 1500);
    const t = setInterval(load, 5 * 60 * 1000);
    return () => { unsub && unsub(); clearInterval(t); };
  }, [load]);

  const openBranches = (sort) => { setBranchSort(sort); setTab('branches'); };

  const openDesk = (c) => {
    if (c.id === 'operations') onOpenOperations?.();
    else onOpenDesk?.({ ...c.view(currentUser), home: 'founders' });
  };

  const name = currentUser?.name || 'Founder';
  const details = [
    [Building2, 'Branches', data ? `All ${num((data.branches || []).length)} branches` : 'All branches'],
    [Phone, 'Mobile', currentUser?.phone],
    [Mail, 'Email', currentUser?.email]
  ].filter(([, , value]) => value);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#eef1f8] font-sans text-[#101a36] xl:flex xl:overflow-hidden">
      <aside className={`tf-side ${side.mini ? 'tf-mini' : ''} relative overflow-hidden bg-gradient-to-b from-[#12265f] to-[#070f2b] text-white xl:h-full xl:w-[300px] xl:shrink-0 2xl:w-[340px]`}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-clip"><Rosette className="-bottom-32 -left-32 h-[420px] w-[420px] opacity-[0.16]" /></span>
        <div className="tf-pad relative flex flex-col gap-5 p-5 sm:p-6 xl:h-full xl:overflow-y-auto">
          {side.wide && <MenuButton menu={side} className={`text-white hover:bg-white/10 ${side.mini ? 'self-center' : 'self-start -mb-2'}`} />}
          <div className="flex items-center gap-3">
            <span className="tf-pad rounded-2xl bg-white px-3.5 py-2"><img src="/thoughtflows-logo.png" alt="Thoughtflows" className="tf-logo h-9 w-auto object-contain" /></span>
            <span className="tf-label text-sm font-bold text-[#ecd6a4]">Founders Dashboard</span>
          </div>

          <section aria-label="Your details" className="grid gap-6 md:grid-cols-2 xl:grid-cols-1">
            <div className="tf-center flex items-center gap-4" title={side.mini ? name : undefined}>
              <div aria-hidden="true" className="tf-face grid h-20 w-20 shrink-0 place-items-center rounded-full border border-[#c9a45c] bg-[#070f2b] text-2xl font-extrabold tracking-tight text-[#ecd6a4] outline outline-1 outline-offset-[-6px] outline-[#c9a45c]/50">{initials(name)}</div>
              <div className="tf-label min-w-0">
                <h1 className="break-words text-2xl font-extrabold tracking-tight leading-[1.05]">{name}</h1>
                <p className="mt-2 inline-block text-sm font-semibold text-[#ecd6a4]">{isFounder(currentUser) ? 'Founder' : currentUser?.role || 'Leadership'}</p>
              </div>
            </div>
            <dl className="grid content-start gap-3 text-sm">
              {details.map(([Icon, label, value]) => (
                <div key={label} title={side.mini ? `${label}: ${value}` : undefined} className="tf-center flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10 text-[#ecd6a4]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                  <div className="tf-label min-w-0"><dt className="text-xs text-[#c3cde8]">{label}</dt><dd className="font-bold [overflow-wrap:anywhere]">{value}</dd></div>
                </div>
              ))}
            </dl>
          </section>

          <MenuSearch mini={side.mini} onExpand={() => side.setMini(false)} dark items={TABS.map((t) => ({ id: t.key, label: t.label, icon: t.icon }))} onPick={setTab} listClass="space-y-1.5">
          <nav aria-label="Founders Dashboard pages" className="grid grid-cols-2 gap-1.5 md:grid-cols-4 xl:grid-cols-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              const on = tab === t.key;
              return (
                <button key={t.key} type="button" aria-current={on ? 'page' : undefined} onClick={() => setTab(t.key)} title={side.mini ? t.label : undefined}
                  className={`tf-item tf-center flex min-h-11 items-center gap-3 rounded-2xl px-3.5 py-2 text-left text-sm font-bold cursor-pointer ${on ? `bg-[#eef1f8] text-[#12265f] ${side.mini ? '' : 'xl:-mr-6 xl:rounded-r-none'}` : 'text-white hover:bg-white/10'} ${amberFocus}`}>
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" /> <span className="tf-label">{t.label}</span>
                </button>
              );
            })}
          </nav>
          </MenuSearch>

          <div className="flex flex-wrap items-center gap-2 xl:mt-auto">
            <button type="button" onClick={onBack} title="Leadership Hub" className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 text-sm font-bold hover:bg-white/20 cursor-pointer ${amberFocus}`}><ArrowLeft className="h-4 w-4" /> <span className="tf-label">Leadership Hub</span></button>
            <button type="button" onClick={load} disabled={loading} title="Refresh" className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl tf-center bg-white/10 px-4 text-sm font-bold hover:bg-white/20 disabled:opacity-60 cursor-pointer ${amberFocus}`}><RefreshCw className={`h-4 w-4 ${loading ? 'motion-safe:animate-spin' : ''}`} /> <span className="tf-label">Refresh</span></button>
            <button type="button" onClick={onLogout} title="Logout" className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl tf-center bg-white px-4 text-sm font-bold text-[#12265f] hover:bg-[#f7ecd0] cursor-pointer ${amberFocus}`}><LogOut className="h-4 w-4" /> <span className="tf-label">Logout</span></button>
            {data && <p className="tf-label w-full text-xs text-[#c3cde8]">Figures updated at {new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>}
          </div>
        </div>
      </aside>

      <main className="space-y-7 p-4 pb-24 sm:p-6 sm:pb-24 xl:h-full xl:min-w-0 xl:flex-1 xl:overflow-y-auto 2xl:p-8 2xl:pb-24">
        {error && tab !== 'chat' && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#ffe1e4] px-4 py-3 text-sm font-semibold text-[#8f1230]">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {data ? `Could not refresh, so these are the last loaded figures. ${error}` : error}
            <button type="button" onClick={load} className="ml-1 underline cursor-pointer">Try again</button>
          </div>
        )}
        {tab === 'chat' && (
          <Section title="Team chat" note="Message any employee directly. Students are not included.">
            <div style={CHAT_COLORS}><StaffChatPanel height={600} /></div>
          </Section>
        )}
        {/* The dashboards can be opened while the totals are still being added up */}
        {tab !== 'chat' && !data && !error && <Skeleton />}
        {tab === 'overview' && !data && <Desks data={null} onOpen={openDesk} />}
        {data && tab === 'overview' && <Overview data={data} onOpenBranches={openBranches} onOpenOperations={onOpenOperations} onOpenDesk={openDesk} />}
        {data && tab === 'branches' && <Branches data={data} sort={branchSort} onSort={setBranchSort} />}
        {data && tab === 'departments' && <Departments data={data} />}
      </main>
    </div>
  );
}
