import React, { useCallback, useEffect, useState } from 'react';
import {
  Crown, RefreshCw, TrendingUp, TrendingDown, Minus, IndianRupee, UserPlus, PhoneCall, Target,
  GraduationCap, Briefcase, Megaphone, Wallet, AlertTriangle, Building2,
  BookOpen, Activity
} from 'lucide-react';
import { getFoundersHub, onDataUpdate } from '../services/api';
import StaffChatPanel from './staffchat/StaffChatPanel';
import { MessageCircle } from 'lucide-react';

// Founders Hub — the business at a glance. Every number comes from the live data of the
// HR, Admin (fees), Training, CCCP, Marketing and Student dashboards (GET /leadership/founders).

const inr = (n) => {
  const v = Number(n) || 0;
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
};
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
const pctText = (n) => (n == null ? '—' : `${n}%`);
const monthName = (key, short = false) => {
  if (!key) return '';
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: short ? 'short' : 'long', year: short ? undefined : 'numeric' });
};

function Delta({ now, prev, suffix = '', invert = false }) {
  if (now == null || prev == null) return <span className="text-[11px] text-slate-400">no last-month data</span>;
  if (!prev) return <span className="text-[11px] text-slate-400">vs 0 last month</span>;
  const diff = Math.round(((now - prev) / prev) * 100);
  const up = diff > 0;
  const good = invert ? !up : up;
  const Icon = diff === 0 ? Minus : up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${diff === 0 ? 'text-slate-400' : good ? 'text-emerald-400' : 'text-rose-400'}`}>
      <Icon className="w-3.5 h-3.5" /> {diff > 0 ? '+' : ''}{diff}%{suffix} vs last month
    </span>
  );
}

function HeadlineCard({ icon: Icon, label, value, now, prev, accent }) {
  return (
    <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-5 backdrop-blur-sm">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-slate-300">{label}</span>
        <span className="w-9 h-9 rounded-xl grid place-items-center" style={{ background: accent }}><Icon className="w-[18px] h-[18px] text-white" /></span>
      </div>
      <div className="text-3xl font-extrabold text-white mt-3 tracking-tight">{value}</div>
      <div className="mt-1.5"><Delta now={now} prev={prev} /></div>
    </div>
  );
}

function Panel({ title, sub, icon: Icon, color = '#B45309', children, right }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          {Icon && <span className="w-8 h-8 rounded-lg grid place-items-center" style={{ background: `${color}14`, color }}><Icon className="w-4 h-4" /></span>}
          <div>
            <h3 className="text-[15px] font-extrabold text-slate-900 leading-tight">{title}</h3>
            {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
          </div>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, hint, tone = 'text-slate-900' }) {
  return (
    <div className="rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-3">
      <div className="text-[10px] font-bold tracking-wider uppercase text-slate-400">{label}</div>
      <div className={`text-xl font-extrabold mt-0.5 ${tone}`}>{value}</div>
      {hint && <div className="text-[11px] text-slate-500 mt-0.5">{hint}</div>}
    </div>
  );
}

function Bar({ label, value, max, text, color = '#B45309' }) {
  const w = max ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[minmax(110px,170px)_1fr_auto] items-center gap-3 py-1.5">
      <span className="text-[13px] text-slate-700 truncate" title={label}>{label}</span>
      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${w}%`, background: color }} /></div>
      <span className="text-[13px] font-bold text-slate-900 tabular-nums">{text ?? num(value)}</span>
    </div>
  );
}

// Six-month trend: revenue bars + admissions / enquiries figures under each month
function TrendChart({ trend }) {
  const maxRev = Math.max(1, ...trend.map((t) => t.revenue));
  return (
    <div className="grid grid-cols-6 gap-3 items-end h-[230px]">
      {trend.map((t, i) => {
        const h = Math.max(4, Math.round((t.revenue / maxRev) * 150));
        const last = i === trend.length - 1;
        return (
          <div key={t.month} className="flex flex-col items-center justify-end h-full">
            <div className="text-[11px] font-bold text-slate-700 mb-1 tabular-nums">{inr(t.revenue)}</div>
            <div
              className="w-full max-w-[56px] rounded-t-lg"
              style={{ height: h, background: last ? 'linear-gradient(180deg,#F59E0B,#B45309)' : 'linear-gradient(180deg,#CBD5E1,#94A3B8)' }}
              title={`${monthName(t.month)} · ${inr(t.revenue)} collected`}
            />
            <div className={`text-[11px] font-bold mt-2 ${last ? 'text-amber-700' : 'text-slate-500'}`}>{monthName(t.month, true)}</div>
            <div className="text-[10px] text-slate-500 text-center leading-tight mt-0.5">{num(t.admissions)} adm · {num(t.enquiries)} enq</div>
          </div>
        );
      })}
    </div>
  );
}

export default function FoundersHubView() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await getFoundersHub()); setError(''); }
    catch (e) { setError(e?.response?.data?.error || e.message || 'Could not load Founders Hub'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
    const unsub = onDataUpdate(() => load());
    const t = setInterval(load, 5 * 60 * 1000);
    return () => { unsub && unsub(); clearInterval(t); };
  }, [load]);

  if (error && !data) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center">
        <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
        <div className="text-sm font-bold text-slate-900 mt-2">{error}</div>
        <button onClick={load} className="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold">Try again</button>
      </div>
    );
  }
  if (!data) {
    return <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-amber-600" />Loading the business view…</div>;
  }

  const { headline: h, hr, fees, training, cccp, marketing, people, branches = [], trend = [] } = data;
  const maxFunnel = Math.max(1, ...(hr.funnel || []).map((f) => f.n));
  const maxSource = Math.max(1, ...(marketing.sources || []).map((s) => s.leads));
  const maxCourse = Math.max(1, ...(training.courseMix || []).map((c) => c.n));
  const maxBranchRev = Math.max(1, ...branches.map((b) => b.revenue));

  return (
    <div className="space-y-6">
      {/* ---- Boardroom header ---- */}
      <div className="rounded-3xl p-6 sm:p-8 relative overflow-hidden" style={{ background: 'linear-gradient(125deg,#0B1220 0%,#111827 45%,#1F2937 100%)' }}>
        <div className="absolute -right-24 -top-24 w-96 h-96 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle, rgba(245,158,11,0.22), transparent 70%)' }} />
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.25em] uppercase text-amber-400"><Crown className="w-4 h-4" /> Founders Hub</div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight mt-2">The business, {monthName(data.month)}</h2>
            <p className="text-sm text-slate-400 mt-2 max-w-xl">Live from HR, Admin, Training, CCCP, Marketing and the Student portal. Updated {new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.</p>
          </div>
          <button onClick={load} className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-bold border border-white/10">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mt-6">
          <HeadlineCard icon={IndianRupee} label="Fees collected" value={inr(h.revenueThisMonth)} now={h.revenueThisMonth} prev={h.revenuePrevMonth} accent="linear-gradient(135deg,#F59E0B,#B45309)" />
          <HeadlineCard icon={UserPlus} label="Admissions" value={num(h.admissionsThisMonth)} now={h.admissionsThisMonth} prev={h.admissionsPrevMonth} accent="linear-gradient(135deg,#34D399,#059669)" />
          <HeadlineCard icon={PhoneCall} label="Enquiries" value={num(h.enquiriesThisMonth)} now={h.enquiriesThisMonth} prev={h.enquiriesPrevMonth} accent="linear-gradient(135deg,#60A5FA,#2563EB)" />
          <HeadlineCard icon={Target} label="Conversion" value={pctText(h.conversionThisMonth)} now={h.conversionThisMonth} prev={h.conversionPrevMonth} accent="linear-gradient(135deg,#A78BFA,#6D28D9)" />
        </div>
      </div>

      {/* ---- Trend + money ---- */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.6fr_1fr] gap-6">
        <Panel title="Team Chat" sub="Message any employee directly — HR, trainers, CCCP, marketing, admin. Students are not included." icon={MessageCircle} color="#0F766E">
          <StaffChatPanel height={520} />
        </Panel>

        <Panel title="Six-month trend" sub="Fees collected per month, with admissions and enquiries" icon={Activity}>
          <TrendChart trend={trend} />
        </Panel>
        <Panel title="Money" sub="From fee receipts and balances (Admin & HR fee desks)" icon={Wallet} color="#B45309">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Collected this month" value={inr(fees.collectedThisMonth)} hint={`last month ${inr(fees.collectedPrevMonth)}`} tone="text-amber-700" />
            <Stat label="Avg per admission" value={fees.avgPerAdmission == null ? '—' : inr(fees.avgPerAdmission)} hint="this month" />
            <Stat label="Still to collect" value={inr(fees.outstanding)} hint={`${num(fees.studentsWithDues)} students`} />
            <Stat label="Overdue" value={inr(fees.overdue)} hint={`${num(fees.overdueStudents)} students past due date`} tone={fees.overdue ? 'text-rose-600' : 'text-slate-900'} />
          </div>
          <div className="mt-3 text-[11px] text-slate-500">All-time collected: <b className="text-slate-800">{inr(fees.collectedAllTime)}</b></div>
        </Panel>
      </div>

      {/* ---- Departments ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-6">
        <Panel title="HR & Admissions" sub="Calls, demos and the lead funnel" icon={PhoneCall} color="#2563EB">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Calls" value={num(hr.callsThisMonth)} hint={`${pctText(hr.connectRate)} connected`} />
            <Stat label="Demos" value={num(hr.demosThisMonth)} hint={`${num(hr.demosAttendedThisMonth)} attended · ${pctText(hr.demoShowRate)}`} />
            <Stat label="Open leads" value={num(hr.openLeads)} hint="not admitted / closed" />
            <Stat label="Admissions" value={num(h.admissionsThisMonth)} hint="this month" tone="text-emerald-700" />
          </div>
        </Panel>
        <Panel title="Training" sub="Batches, trainers and class attendance" icon={GraduationCap} color="#0F766E">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Active students" value={num(training.activeStudents)} hint={`${num(training.onHold)} on hold`} />
            <Stat label="Active batches" value={num(training.activeBatches)} hint={`${num(training.trainers)} trainers`} />
            <Stat label="Avg attendance" value={pctText(training.avgAttendance)} tone={training.avgAttendance != null && training.avgAttendance < 75 ? 'text-rose-600' : 'text-slate-900'} />
            <Stat label="Syllabus done" value={num(training.syllabusCompleted)} hint={`${num(training.online)} online · ${num(training.classroom)} classroom`} />
          </div>
        </Panel>
        <Panel title="CCCP & Placement" sub="Placements, certification and partners" icon={Briefcase} color="#059669">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Placed" value={num(cccp.placedTotal)} hint={`${num(cccp.placedThisMonth)} this month`} tone="text-emerald-700" />
            <Stat label="Ready to place" value={num(cccp.placementReady)} />
            <Stat label="Certified" value={num(cccp.certified)} hint={`${pctText(cccp.certificationRate)} of students`} />
            <Stat label="Companies hiring" value={num(cccp.companiesHiring)} hint={`${num(cccp.openVacancies)} open roles · ${num(cccp.collegesMou)} college MoUs`} />
          </div>
        </Panel>
        <Panel title="Marketing" sub="Campaign spend and cost per result" icon={Megaphone} color="#D97706">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Spend this month" value={inr(marketing.spendThisMonth)} hint={`${num(marketing.activeCampaigns)} live campaigns`} />
            <Stat label="Live budget" value={inr(marketing.activeBudget)} />
            <Stat label="Cost per lead" value={marketing.costPerLead == null ? '—' : inr(marketing.costPerLead)} />
            <Stat label="Cost per admission" value={marketing.costPerAdmission == null ? '—' : inr(marketing.costPerAdmission)} />
          </div>
        </Panel>
      </div>

      {/* ---- Branch leaderboard ---- */}
      <Panel title="Branch leaderboard" sub={`${monthName(data.month)} · ranked by fees collected`} icon={Building2} color="#1F2937">
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm min-w-[860px]">
            <thead>
              <tr className="text-[10px] font-bold tracking-wider uppercase text-slate-400 border-b border-slate-100">
                <th className="text-left py-2 px-2">#</th>
                <th className="text-left py-2 px-2">Branch</th>
                <th className="text-left py-2 px-2 w-[26%]">Fees collected</th>
                <th className="text-right py-2 px-2">Admissions</th>
                <th className="text-right py-2 px-2">Enquiries</th>
                <th className="text-right py-2 px-2">Conversion</th>
                <th className="text-right py-2 px-2">Active students</th>
                <th className="text-right py-2 px-2">Still to collect</th>
                <th className="text-right py-2 px-2">Placed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {branches.map((b, i) => (
                <tr key={b.name} className="hover:bg-amber-50/40">
                  <td className="py-2.5 px-2">
                    <span className={`w-6 h-6 rounded-full grid place-items-center text-[11px] font-extrabold ${i === 0 ? 'bg-amber-400 text-white' : i === 1 ? 'bg-slate-300 text-white' : i === 2 ? 'bg-orange-300 text-white' : 'bg-slate-100 text-slate-500'}`}>{i + 1}</span>
                  </td>
                  <td className="py-2.5 px-2 font-bold text-slate-900">{b.name}<span className="block text-[11px] font-normal text-slate-400">{b.city}</span></td>
                  <td className="py-2.5 px-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.round((b.revenue / maxBranchRev) * 100)}%` }} /></div>
                      <span className="font-bold tabular-nums text-slate-900 w-24 text-right">{inr(b.revenue)}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{num(b.admissions)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{num(b.enquiries)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{pctText(b.conversion)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{num(b.active)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{inr(b.outstanding)}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{num(b.placed)}</td>
                </tr>
              ))}
              {!branches.length && <tr><td colSpan={9} className="py-6 text-center text-slate-400">No branches yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* ---- Funnel / sources / courses ---- */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel title="Admission funnel" sub="All enquiries by stage (HR lead stages)" icon={Target} color="#6D28D9">
          {(hr.funnel || []).map((f, i) => (
            <Bar key={f.key} label={f.label} value={f.n} max={maxFunnel}
              text={`${num(f.n)}${i > 0 && hr.funnel[0].n ? ` · ${Math.round((f.n / hr.funnel[0].n) * 100)}%` : ''}`} color="#7C3AED" />
          ))}
        </Panel>
        <Panel title="Lead sources this month" sub="Enquiries and admissions by source (Marketing)" icon={Megaphone} color="#D97706">
          {(marketing.sources || []).map((s) => (
            <Bar key={s.source} label={s.source} value={s.leads} max={maxSource} text={`${num(s.leads)} · ${num(s.admitted)} adm`} color="#F59E0B" />
          ))}
          {!(marketing.sources || []).length && <div className="text-sm text-slate-400">No enquiries yet this month.</div>}
          {(marketing.channelSpend || []).length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-100 text-[12px] text-slate-600">
              Spend by channel: {marketing.channelSpend.map((c) => `${c.channel} ${inr(c.amount)}`).join(' · ')}
            </div>
          )}
        </Panel>
        <Panel title="Course mix" sub="Active students by course (Training)" icon={BookOpen} color="#0F766E">
          {(training.courseMix || []).map((c) => (
            <Bar key={c.course} label={c.course} value={c.n} max={maxCourse} color="#14B8A6" />
          ))}
          {!(training.courseMix || []).length && <div className="text-sm text-slate-400">No active students.</div>}
        </Panel>
      </div>

      {/* ---- People & attention ---- */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <Stat label="Total staff" value={num(people.staff)} hint="all departments" />
        <Stat label="Logged in today" value={num(people.presentToday)} hint={people.staff ? `${Math.round((people.presentToday / people.staff) * 100)}% of staff` : ''} />
        <Stat label="Pending approvals" value={num(people.pendingApprovals)} tone={people.pendingApprovals ? 'text-amber-700' : 'text-slate-900'} />
        <Stat label="Open escalations" value={num(people.openEscalations)} tone={people.openEscalations ? 'text-rose-600' : 'text-slate-900'} />
        <Stat label="College partners" value={num(cccp.colleges)} hint={`${num(cccp.collegesMou)} MoU signed`} />
        <Stat label="Company partners" value={num(cccp.companies)} hint={`${num(cccp.companiesHiring)} hiring`} />
      </div>
    </div>
  );
}
