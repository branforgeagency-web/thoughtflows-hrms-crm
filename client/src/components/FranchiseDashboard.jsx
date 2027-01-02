import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSideMenu, MenuButton } from './SideMenu';
import { AlertTriangle, ArrowLeft, ArrowRight, Award, Briefcase, Building2, Clock, GraduationCap, Layers, LogOut, Mail, MapPin, Phone, PhoneCall, RefreshCw, UserPlus, Users } from 'lucide-react';
import BranchSwitcher from './BranchSwitcher';
import MyProfileButton from './staffdesk/MyProfileButton';
import { getFranchiseHome, getFranchiseTotals, getFranchiseDesk, setFranchiseDesk, onDataUpdateSoon } from '../services/api';

// ---------------------------------------------------------------------------
// Franchise Dashboard — a franchise partner's home: their details, their branch's
// totals, and three cards that open the HR, Trainer and CCCP dashboards under the
// partner's own name. The server limits every one of them to the partner's branch
// (server/src/routes/franchise.js).
// ---------------------------------------------------------------------------

const n = (v) => Number(v || 0).toLocaleString('en-IN');
const rupees = (v) => `₹${n(Math.round(v || 0))}`;
const monthName = (ym) => (ym ? new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : 'this month');
const short = (b) => String(b || '').replace(/\s*branch\b.*$/i, '').trim();
const initials = (name) => String(name || 'FP').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

const v = (x) => (x == null ? '–' : n(x)); // a count that has not arrived yet shows a dash, never a 0
const CARDS = [
  {
    id: 'hr', title: 'HR', icon: Users, look: 'from-[#c63d2b] to-[#8a1c55]', ink: 'text-[#8a1c55]',
    text: 'Enquiries, calls, follow-ups, admissions and fees',
    stats: (t) => [['Enquiries', v(t.leads)], ['Admissions this month', v(t.admissionsMonth)], ['HR staff', v(t.hrStaff)]]
  },
  {
    id: 'training', title: 'Trainer', icon: GraduationCap, look: 'from-[#6a35c9] to-[#2a4fc0]', ink: 'text-[#4a35b8]',
    text: 'Trainers, batches, attendance, syllabus and demos',
    stats: (t) => [['Trainers', v(t.trainers)], ['Active batches', v(t.batches)], ['Students in training', v(t.inTraining)]]
  },
  {
    id: 'cccp', title: 'CCCP', icon: Briefcase, look: 'from-[#0c7a63] to-[#0b5273]', ink: 'text-[#0b5e66]',
    text: 'Certification, company interviews and placement',
    stats: (t) => [['Certified', v(t.certified)], ['Interviews this month', v(t.interviews)], ['Placed', v(t.placed)]]
  }
];

// Count tile: one colour each, with the icon sitting in a quarter circle in the corner
export function Tile({ icon: Icon, bg, disc, ink, label, value, note }) {
  return (
    <div className={`relative overflow-hidden rounded-3xl p-5 ${bg} ${ink}`}>
      <span aria-hidden="true" className={`absolute -right-7 -top-7 h-28 w-28 rounded-full ${disc}`} />
      <Icon aria-hidden="true" className="absolute right-4 top-4 h-7 w-7 text-white" />
      <div className="pr-20 text-sm font-bold">{label}</div>
      <div className="mt-5 text-4xl font-extrabold leading-none tabular-nums">{value}</div>
      <div className="mt-2 text-xs font-medium">{note}</div>
    </div>
  );
}

export function Mini({ icon: Icon, chip, label, note, value }) {
  return (
    <div className="flex items-center gap-3 rounded-3xl bg-white p-4">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white ${chip}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className="block text-2xl font-extrabold leading-tight tabular-nums text-[#2d1440]">{value}</span>
        <span className="block text-xs font-bold text-[#2d1440]">{label}</span>
        <span className="block text-xs text-[#6b5a7a]">{note}</span>
      </span>
    </div>
  );
}

const BAR_BUTTON = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-xs font-bold hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400';

export default function FranchiseDashboard({ currentUser, desks, onSignOut, theme, adminView = false }) {
  // The dashboard that is open stays open after a page refresh
  const [desk, setDesk] = useState(() => getFranchiseDesk());
  const side = useSideMenu(1280); // ☰: full panel or only icons
  const [home, setHome] = useState(null);
  const [totals, setTotals] = useState(null); // filled part by part: students, leads, classes
  const asked = useRef(0);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const turn = asked.current += 1;
    const now = () => turn === asked.current; // a newer refresh has not started
    return Promise.all([
      getFranchiseHome().then((r) => { if (now()) setHome(r); }),
      getFranchiseTotals((part) => { if (now()) setTotals((cur) => ({ ...cur, ...part })); })
    ])
      .then(() => { if (now()) setErr(''); })
      .catch((e) => { if (now()) setErr(e?.response?.data?.error || 'Could not load your branch totals.'); })
      .finally(() => { if (now()) setLoading(false); });
  }, []);
  useEffect(() => { if (!desk) load(); }, [desk, load]);
  useEffect(() => (desk ? undefined : onDataUpdateSoon(load, 800)), [desk, load]);
  useEffect(() => () => setFranchiseDesk(''), []);
  // Room for the "Franchise Dashboard" button, so the "Syncing…" message sits above it
  useEffect(() => {
    if (!desk) return undefined;
    document.documentElement.style.setProperty('--tf-franchise-bar', '64px');
    return () => document.documentElement.style.removeProperty('--tf-franchise-bar');
  }, [desk]);

  // Set while drawing, so a dashboard's first request already carries it
  setFranchiseDesk(desk);
  const open = (id) => { setFranchiseDesk(id); setDesk(id); };
  const back = () => { setFranchiseDesk(''); setDesk(''); };
  const signOut = () => { setFranchiseDesk(''); onSignOut?.(); };

  const p = home?.partner || {};
  const t = totals || {};
  const name = p.name || currentUser?.name || 'Franchise Partner';
  const branch = p.branch?.name || short(currentUser?.branch);

  if (desk && desks[desk]) {
    const Desk = desks[desk];
    const as = {
      ...currentUser, department: desk, role: 'Franchise Partner (Branch Head)', isBranchManager: true, franchise: true,
      ...(desk === 'training' ? { trainerRole: 'manager', branches: [currentUser?.branch].filter(Boolean) } : {})
    };
    const common = { currentUser: as, onClose: back, onLogout: adminView ? back : signOut, onSwitchDepartment: back, theme };
    return (
      <>
        {desk === 'hr' && <Desk {...common} viewScope={{ mode: 'branch', branch: currentUser?.branch || '', label: `${short(currentUser?.branch) || 'Branch'} Branch · All HRs`, adminView }} />}
        {desk === 'training' && <Desk {...common} roleType="manager" initialLeaderId={null} onBack={null} />}
        {desk === 'cccp' && <Desk {...common} />}
        <div className={`fixed ${adminView ? 'bottom-20' : 'bottom-4'} left-1/2 z-[80] flex max-w-[94vw] -translate-x-1/2 items-center gap-1 rounded-full bg-slate-900 p-1 text-white shadow-xl`}>
        <button
          type="button"
          onClick={back}
          className={BAR_BUTTON}
        >
          <ArrowLeft className="h-4 w-4" /> <span className="sm:hidden">Back</span><span className="hidden sm:inline">Franchise Dashboard</span>
        </button>
        </div>
      </>
    );
  }

  const month = monthName(t.month);
  const gotStudents = t.students != null;
  const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffb52e]';

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#f1ecf9] font-sans text-[#2d1440] xl:flex xl:overflow-hidden">
      {/* Partner panel. The rings are clipped by it; only the details inside scroll, and only on a short screen */}
      <aside className={`tf-side ${side.mini ? 'tf-mini' : ''} relative overflow-hidden bg-gradient-to-br from-[#4b1d63] to-[#2a0f3f] text-white xl:h-full xl:w-[300px] xl:shrink-0 2xl:w-[340px]`}>
        <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full border-[34px] border-[#ff7a59]/30" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full border-[34px] border-[#ffb52e]/20" />
        <div className="tf-pad relative flex flex-col gap-6 p-5 sm:p-6 xl:h-full xl:overflow-y-auto">
          {side.wide && <MenuButton menu={side} className={`text-white hover:bg-white/10 ${side.mini ? 'self-center' : 'self-start -mb-2'}`} />}
          <div className="flex items-center gap-3 xl:flex-col xl:items-start">
            <span className="tf-pad rounded-2xl bg-white px-3.5 py-2"><img src="/thoughtflows-logo.png" alt="Thoughtflows" className="tf-logo h-9 w-auto object-contain" /></span>
            <span className="tf-label text-sm font-bold text-[#ffd591]">Franchise Dashboard</span>
          </div>

          <section aria-label="Partner details" className="grid gap-6 md:grid-cols-2 xl:grid-cols-1">
            <div title={side.mini ? name : undefined} className={`flex items-center gap-4 xl:flex-col ${side.mini ? '' : 'xl:items-start'}`}>
              {p.photo
                ? <img src={p.photo} alt="" className="tf-face h-24 w-24 shrink-0 rounded-[28px] object-cover ring-4 ring-[#ffb52e]" />
                : <div aria-hidden="true" className="tf-face grid h-24 w-24 shrink-0 place-items-center rounded-[28px] bg-gradient-to-br from-[#ffb52e] to-[#ff7a59] text-3xl font-extrabold text-[#2a0f3f]">{initials(name)}</div>}
              <div className="tf-label min-w-0">
                <h1 className="break-words text-3xl font-extrabold leading-tight">{name}</h1>
                <p className="mt-2 inline-block rounded-full bg-[#ffb52e] px-3 py-1 text-xs font-extrabold text-[#2a0f3f]">Franchise Partner</p>
              </div>
            </div>
            <dl className="grid gap-4 text-sm">
              {[
                [MapPin, 'Branch', `${branch || 'Not added'}${p.branch?.code ? ` (${p.branch.code})` : ''}`],
                [Building2, 'City', [p.branch?.city, p.branch?.state].filter(Boolean).join(', ') || 'Not added'],
                [Phone, 'Mobile', p.phone || currentUser?.phone || 'Not added'],
                [Mail, 'Email', p.email || currentUser?.email || 'Not added']
              ].map(([Icon, label, value]) => (
                <div key={label} title={side.mini ? `${label}: ${value}` : undefined} className="tf-center flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10 text-[#ffd591]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                  <div className="tf-label min-w-0"><dt className="text-xs text-[#d9c8e8]">{label}</dt><dd className="break-words font-bold [overflow-wrap:anywhere]">{value}</dd></div>
                </div>
              ))}
            </dl>
          </section>

          <div className="flex flex-wrap items-center gap-2 xl:mt-auto">
            {!adminView && <div className="tf-label w-full"><BranchSwitcher dark className="w-full" /></div>}
            <MyProfileButton currentUser={currentUser} onSaved={load} className={`tf-center inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 text-sm font-bold hover:bg-white/20 ${focus}`} />
            <button type="button" onClick={load} disabled={loading} title="Refresh" className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl tf-center bg-white/10 px-4 text-sm font-bold hover:bg-white/20 disabled:opacity-60 ${focus}`}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> <span className="tf-label">Refresh</span></button>
            <button type="button" onClick={signOut} title={adminView ? 'Close' : 'Logout'} className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl tf-center bg-white px-4 text-sm font-bold text-[#4b1d63] hover:bg-[#ffe9c4] ${focus}`}><LogOut className="h-4 w-4" /> <span className="tf-label">{adminView ? 'Close' : 'Logout'}</span></button>
          </div>
        </div>
      </aside>

      <main className="space-y-7 p-4 pb-24 sm:p-6 sm:pb-24 xl:h-full xl:flex-1 xl:overflow-y-auto 2xl:p-8 2xl:pb-24">
        {err && (
          <div role="alert" className="flex items-center gap-2 rounded-2xl bg-[#ffe1e4] px-4 py-3 text-sm font-semibold text-[#8f1230]">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {err}
            <button type="button" onClick={load} className="ml-1 underline">Try again</button>
          </div>
        )}

        <section aria-label="Overall counts">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold">Overall counts{branch ? ` for ${branch}` : ''}</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile icon={PhoneCall} bg="bg-[#ffd9cd]" disc="bg-[#d9482f]" ink="text-[#6b1a0c]" label="Enquiries" value={v(t.leads)} note={t.leads != null ? `${n(t.leadsMonth)} in ${month}` : ''} />
            <Tile icon={Users} bg="bg-[#ddd0ff]" disc="bg-[#6a35c9]" ink="text-[#33127a]" label="Students" value={v(t.students)} note={gotStudents ? `${n(t.online)} online, ${n(t.offline)} classroom` : ''} />
            <Tile icon={Award} bg="bg-[#ffe09a]" disc="bg-[#b86e00]" ink="text-[#5a3500]" label="Certified" value={v(t.certified)} note={gotStudents ? 'of all students' : ''} />
            <Tile icon={Briefcase} bg="bg-[#b9efdc]" disc="bg-[#0c7a63]" ink="text-[#064a3b]" label="Placed" value={v(t.placed)} note={t.interviews != null ? `${n(t.interviews)} interviews in ${month}` : ''} />
          </div>
          <div className="mt-4 grid gap-4 2xl:grid-cols-2">
            <dl className="grid overflow-hidden rounded-3xl bg-[#2d1440] text-white sm:grid-cols-2">
              <div className="p-5">
                <dt className="flex items-center gap-2 text-sm font-bold"><span className="h-3 w-3 rounded-full bg-[#5fe3b8]" /> Fees collected</dt>
                <dd className="mt-2 text-3xl font-extrabold leading-tight tabular-nums text-[#8df0cf]">{gotStudents ? rupees(t.feesMonth) : '–'}</dd>
                <dd className="mt-1 text-xs text-[#d9c8e8]">{gotStudents ? `in ${month}` : ''}</dd>
              </div>
              <div className="border-t border-white/15 p-5 sm:border-l sm:border-t-0">
                <dt className="flex items-center gap-2 text-sm font-bold"><span className="h-3 w-3 rounded-full bg-[#ff9c82]" /> Fees pending</dt>
                <dd className="mt-2 text-3xl font-extrabold leading-tight tabular-nums text-[#ffb6a3]">{gotStudents ? rupees(t.feesPending) : '–'}</dd>
                <dd className="mt-1 text-xs text-[#d9c8e8]">{gotStudents ? `from ${n(t.feesPendingStudents)} students` : ''}</dd>
              </div>
            </dl>
            <div className="grid gap-4 md:grid-cols-3">
              <Mini icon={UserPlus} chip="bg-[#c2306b]" label="Admissions" note={gotStudents ? `in ${month}` : ''} value={v(t.admissionsMonth)} />
              <Mini icon={Layers} chip="bg-[#2a4fc0]" label="Active batches" note={t.trainers != null ? `${n(t.trainers)} trainers` : ''} value={v(t.batches)} />
              <Mini icon={Clock} chip="bg-[#b86e00]" label="Waiting for handover" note="not yet sent to training" value={v(t.waitingHandover)} />
            </div>
          </div>
        </section>

        <section aria-label="Dashboards">
          <h2 className="mb-4 text-2xl font-extrabold">Open a dashboard</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {CARDS.map((c) => {
              const Icon = c.icon;
              return (
                <button key={c.id} type="button" onClick={() => open(c.id)} onMouseEnter={() => desks[c.id]?.preload?.()}
                  className={`group relative flex flex-col overflow-hidden rounded-[28px] bg-gradient-to-br p-5 text-left text-white transition hover:-translate-y-1 hover:shadow-xl motion-reduce:transform-none 2xl:p-6 ${c.look} ${focus}`}>
                  <Icon aria-hidden="true" strokeWidth={1.25} className="pointer-events-none absolute -right-6 -top-6 h-40 w-40 text-white/15 transition-transform duration-300 group-hover:scale-110" />
                  <span className="relative pr-24 text-3xl font-extrabold">{c.title}</span>
                  <span className="relative mt-1 pr-20 text-sm text-white">{c.text}</span>
                  <span className="relative mt-6 grid w-full grid-cols-3 gap-3">
                    {c.stats(t).map(([label, value]) => (
                      <span key={label} className="flex flex-col border-l-2 border-white/40 pl-3">
                        <span className="text-2xl font-extrabold tabular-nums">{value}</span>
                        <span className="text-xs text-white">{label}</span>
                      </span>
                    ))}
                  </span>
                  <span className="relative mt-auto w-full pt-6"><span className={`flex items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-extrabold ${c.ink}`}>Open {c.title} dashboard <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span></span>
                </button>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
