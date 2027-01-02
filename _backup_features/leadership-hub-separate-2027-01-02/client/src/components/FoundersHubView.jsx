import React, { useCallback, useEffect, useState } from 'react';
import MenuSearch from './MenuSearch';
import { useSideMenu, MenuButton } from './SideMenu';
import { AlertTriangle, ArrowLeft, Award, GraduationCap, Home, IndianRupee, LogOut, Megaphone, MessageCircle, PhoneCall, RefreshCw, UserPlus, Wallet } from 'lucide-react';
import { getAuthToken, getFoundersHub, onDataUpdateSoon } from '../services/api';
import StaffChatPanel from './staffchat/StaffChatPanel';
import FoundersDesk, { EMPTY_FILTERS } from './founders/FoundersDesk';

// Founders Desk: the whole business for the founders and top management. This file is the page
// around it (menu, login, team chat); the figures are in founders/FoundersDesk.jsx and are worked
// out by the server from live records (server/src/routes/foundersDesk.js).
// Its own look: royal navy and gold, with an engraved rosette like the one on share certificates
// (no other dashboard uses it).
// It shows figures only: no other dashboard can be opened from here.

// Team chat drawn in this dashboard's navy instead of its usual teal
const CHAT_COLORS = { '--chat': '#12265f', '--chat-hover': '#21409a', '--chat-bubble': '#21409a', '--chat-soft': '#e8edfa', '--chat-ink': '#21409a' };

const TABS = [
  { key: 'overview', label: 'Home', icon: Home },
  { key: 'leads', label: 'Admissions and leads', icon: UserPlus },
  { key: 'income', label: 'Income', icon: IndianRupee },
  { key: 'payroll', label: 'Payroll', icon: Wallet },
  { key: 'calls', label: 'Employee calls', icon: PhoneCall },
  { key: 'trainers', label: 'Trainers', icon: GraduationCap },
  { key: 'cccp', label: 'CCCP', icon: Award },
  { key: 'departments', label: 'Marketing and staff', icon: Megaphone },
  { key: 'chat', label: 'Team chat', icon: MessageCircle }
];
const DESK = ['overview', 'leads', 'income', 'payroll', 'calls', 'trainers', 'cccp'];
// Same rule as the server: salaries are for the Founder, Director, CEO, Owner and Admin
const seesPay = (u) => !/branch|business\s*lead/i.test(u?.role || '') && (/\badmin\b|director|founder|\bceo\b|owner/i.test(String(u?.role || '')) || String(u?.department || '').toLowerCase() === 'admin');

const isFounder = (u) => /^\s*founder\s*$/i.test(String(u?.role || ''));
const initials = (name) => String(name || 'F').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

const inr = (n) => {
  const v = Number(n) || 0;
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
};
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
const pctText = (n) => (n == null ? '—' : `${n}%`);
const inrOrDash = (n) => (n == null ? '—' : inr(n));
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

// Last good result, so reopening Founders Hub shows figures at once while they refresh.
// Kept in memory only and tied to the login that loaded it.
let memo = { token: '', data: null };

const PANEL = 'rounded-2xl border border-[#d6ddec] bg-white';
const amberFocus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d9bb79]';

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
  const { training, marketing, people } = data;
  const spend = marketing.channelSpend || [];
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
      <Facts title="Training" rows={[
        ['Active students', num(training.activeStudents), `${num(training.onHold)} on hold`],
        ['Online / classroom', `${num(training.online)} / ${num(training.classroom)}`],
        ['Active batches', num(training.activeBatches), plural(training.trainers, 'trainer')],
        ['Average attendance', pctText(training.avgAttendance)],
        ['Syllabus completed', num(training.syllabusCompleted), 'Students']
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

export default function FoundersHubView({ currentUser, onBack, onLogout }) {
  const [data, setData] = useState(() => (memo.token && memo.token === getAuthToken() ? memo.data : null));
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ loading: false, at: '' }); // of the figures on screen
  const side = useSideMenu(1280); // ☰: full menu or only icons
  const tabs = TABS.filter((t) => t.key !== 'payroll' || seesPay(currentUser));
  const onState = useCallback((s) => setState((old) => ({ ...old, ...s })), []);

  // Marketing and staff figures: read only while that page is open
  const load = useCallback(async () => {
    setState((old) => ({ ...old, loading: true }));
    const token = getAuthToken();
    try {
      const d = await getFoundersHub(setData);
      memo = { token, data: d };
      setData(d);
      setError('');
      setState({ loading: false, at: d.generatedAt });
    } catch (e) { setError(e?.response?.data?.error || e.message || 'The figures could not be loaded.'); setState((old) => ({ ...old, loading: false })); }
  }, []);

  useEffect(() => {
    if (tab !== 'departments') return undefined;
    load();
    const unsub = onDataUpdateSoon(load, 1500);
    const t = setInterval(load, 5 * 60 * 1000);
    return () => { unsub && unsub(); clearInterval(t); };
  }, [load, tab, reload]);

  const name = currentUser?.name || 'Founder';
  const openTab = (key) => { setTab(key); document.getElementById('founders-main')?.scrollTo({ top: 0 }); };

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

          <section aria-label="Your details" className="tf-center flex items-center gap-4" title={side.mini ? name : undefined}>
            <div aria-hidden="true" className="tf-face grid h-16 w-16 shrink-0 place-items-center rounded-full border border-[#c9a45c] bg-[#070f2b] text-xl font-extrabold tracking-tight text-[#ecd6a4] outline outline-1 outline-offset-[-6px] outline-[#c9a45c]/50">{initials(name)}</div>
            <div className="tf-label min-w-0">
              <h1 className="break-words text-xl font-extrabold leading-tight tracking-tight">{name}</h1>
              <p className="text-sm font-semibold text-[#ecd6a4]">{isFounder(currentUser) ? 'Founder' : currentUser?.role || 'Leadership'}</p>
            </div>
          </section>

          <MenuSearch mini={side.mini} onExpand={() => side.setMini(false)} dark items={tabs.map((t) => ({ id: t.key, label: t.label, icon: t.icon }))} onPick={openTab} listClass="space-y-1.5">
          <nav aria-label="Founders Dashboard pages" className="grid grid-cols-2 gap-1 md:grid-cols-3 xl:grid-cols-1">
            {tabs.map((t) => {
              const Icon = t.icon;
              const on = tab === t.key;
              return (
                <button key={t.key} type="button" aria-current={on ? 'page' : undefined} onClick={() => openTab(t.key)} title={side.mini ? t.label : undefined}
                  className={`tf-item tf-center flex min-h-11 items-center gap-3 rounded-2xl px-3.5 py-2 text-left text-sm font-bold cursor-pointer ${on ? `bg-[#eef1f8] text-[#12265f] ${side.mini ? '' : 'xl:-mr-6 xl:rounded-r-none'}` : 'text-white hover:bg-white/10'} ${amberFocus}`}>
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" /> <span className="tf-label">{t.label}</span>
                </button>
              );
            })}
          </nav>
          </MenuSearch>

          <div className="flex flex-wrap items-center gap-2 xl:mt-auto">
            <button type="button" onClick={onBack} title="Leadership Hub" className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 text-sm font-bold hover:bg-white/20 cursor-pointer ${amberFocus}`}><ArrowLeft className="h-4 w-4" /> <span className="tf-label">Leadership Hub</span></button>
            <button type="button" onClick={() => setReload((n) => n + 1)} disabled={state.loading || tab === 'chat'} title="Refresh" className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl tf-center bg-white/10 px-4 text-sm font-bold hover:bg-white/20 disabled:opacity-60 cursor-pointer ${amberFocus}`}><RefreshCw className={`h-4 w-4 ${state.loading ? 'motion-safe:animate-spin' : ''}`} /> <span className="tf-label">Refresh</span></button>
            <button type="button" onClick={onLogout} title="Logout" className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl tf-center bg-white px-4 text-sm font-bold text-[#12265f] hover:bg-[#f7ecd0] cursor-pointer ${amberFocus}`}><LogOut className="h-4 w-4" /> <span className="tf-label">Logout</span></button>
            {state.at && <p className="tf-label w-full text-xs text-[#c3cde8]">Figures updated at {new Date(state.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>}
          </div>
        </div>
      </aside>

      <main id="founders-main" className="space-y-6 p-4 pb-24 sm:p-6 sm:pb-24 xl:h-full xl:min-w-0 xl:flex-1 xl:overflow-y-auto 2xl:p-8 2xl:pb-24">
        {DESK.includes(tab) && <FoundersDesk section={tab} filters={filters} onFilters={setFilters} onSection={openTab} reload={reload} onState={onState} />}
        {tab === 'chat' && (
          <Section title="Team chat" note="Message any employee directly. Students are not included.">
            <div style={CHAT_COLORS}><StaffChatPanel height={600} /></div>
          </Section>
        )}
        {tab === 'departments' && (
          <>
            <h2 className="text-2xl font-extrabold tracking-tight">Marketing, training and staff today</h2>
            {error && (
              <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#ffe1e4] px-4 py-3 text-sm font-semibold text-[#8f1230]">
                <AlertTriangle className="h-4 w-4 shrink-0" /> {data ? `These are the last loaded figures. ${error}` : error}
                <button type="button" onClick={load} className="ml-1 underline cursor-pointer">Try again</button>
              </div>
            )}
            {data ? <Departments data={data} /> : !error && <div role="status" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((n) => <div key={n} className="h-64 rounded-2xl bg-[#d6ddec] motion-safe:animate-pulse" />)}<span className="sr-only">Loading</span></div>}
          </>
        )}
      </main>
    </div>
  );
}
