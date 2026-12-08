import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, MapPin, Trophy, Users, CheckCircle2, Star, Wheat, ArrowRight } from 'lucide-react';
import pongalLeft from '../assets/pongal/pongal-left.jpg';
import pongalRight from '../assets/pongal/pongal-right.jpg';
import pongalSun from '../assets/pongal/pongal-sun.jpg';
import pongalGrass from '../assets/pongal/pongal-grass.jpg';
import { getStudents, getHrTargets, getHrTargetProgress, getFestivalStandings, onDataUpdate } from '../services/api';
import { useIncentivePolicy } from '../utils/incentive';
import { matchesHrOwnerName, normHrName } from '../utils/hrNameMatch';
import {
  activeFestivalOffer, liveFestivalOffers, festivalPayout, istDayKey, offerCoversBranch, offerBranchLabel
} from '../constants/festivalOffers';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDay = (k) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

// Same rule as the HR's own card: their named admission target, else "All HR"
// (same branch first), else Admin's default target.
function targetFor(rows, hr, policyTarget) {
  const adm = rows.filter((t) => /admission|enrol/i.test(t.title || ''));
  const own = adm.find((t) => matchesHrOwnerName(t.assignedTo, normHrName(hr.name), t.branch || '', hr.branch || ''));
  const isAll = (t) => /^all\b/i.test(String(t.assignedTo || '').trim());
  const all = adm.find((t) => isAll(t) && t.branch && String(t.branch).toLowerCase().includes(String(hr.branch || '').toLowerCase()) && hr.branch)
    || adm.find((t) => isAll(t) && !t.branch) || adm.find(isAll);
  const pick = own || all;
  return pick && Number(pick.target) > 0 ? Number(pick.target) : policyTarget;
}

// Branch Head / HR Department Head: festival challenge standings for their HRs.
// HR / HR TL (allHrs): every HR in the challenge branches, from /hr/festival-standings,
// with the viewer's own row highlighted.
export default function FestivalTeamBoard({ students: propStudents, scopeKind, branch = '', compact = false, onOpen, allHrs = false, myName = '' }) {
  const offer = useMemo(
    () => (scopeKind === 'branch' || allHrs ? activeFestivalOffer(branch) : (branch ? activeFestivalOffer(branch) : liveFestivalOffers()[0] || null)),
    [scopeKind, branch, allHrs]
  );
  const policy = useIncentivePolicy();
  const [students, setStudents] = useState(propStudents || []);
  const [hrs, setHrs] = useState([]);
  const [targets, setTargets] = useState([]);
  const [branchFilter, setBranchFilter] = useState('');

  // HR / HR TL desk: the whole challenge's standings come from one server call
  useEffect(() => {
    if (!offer || !allHrs) return undefined;
    const load = () => getFestivalStandings({ start: offer.start, end: offer.end })
      .then((r) => {
        setStudents(Array.isArray(r?.students) ? r.students : []);
        // HR / HR TL: only their own branch's HRs
        const myLabel = offerBranchLabel(offer, branch);
        setHrs((Array.isArray(r?.hrs) ? r.hrs : []).filter((h) => offerCoversBranch(offer, h.branch) && offerBranchLabel(offer, h.branch) === myLabel));
        setTargets(Array.isArray(r?.targets) ? r.targets : []);
      })
      .catch(() => {});
    load();
    return onDataUpdate((e) => { if (e === 'students' || e === 'targets') load(); });
  }, [offer, allHrs, branch]);

  useEffect(() => {
    if (!offer || allHrs) return undefined;
    if (propStudents !== undefined) { setStudents(propStudents); return undefined; }
    const load = () => getStudents().then((r) => { if (Array.isArray(r)) setStudents(r); }).catch(() => {});
    load();
    return onDataUpdate((e) => { if (e === 'students') load(); });
  }, [offer, propStudents]);

  useEffect(() => {
    if (!offer || allHrs) return undefined;
    const load = () => {
      getHrTargetProgress({ ...(branch ? { branch } : {}) })
        .then((res) => setHrs((Array.isArray(res?.hrs) ? res.hrs : []).filter((h) => offerCoversBranch(offer, h.branch))))
        .catch(() => {});
      getHrTargets({ period: 'month' }).then((r) => setTargets(Array.isArray(r) ? r : [])).catch(() => {});
    };
    load();
    return onDataUpdate((e) => { if (e === 'targets') load(); });
  }, [offer, branch, allHrs]);

  const policyTarget = Number(policy?.defaultTarget) > 0 ? Number(policy.defaultTarget) : null;

  const rows = useMemo(() => {
    if (!offer) return [];
    const inWindow = students.filter((s) => {
      const d = istDayKey(s.registeredAt || s.admissionDate || s.createdAt);
      return d && d >= offer.start && d <= offer.end && s.hrName;
    });
    return hrs.map((hr) => {
      const admissions = inWindow.filter((s) => matchesHrOwnerName(s.hrName, normHrName(hr.name), s.branch || s.leadBranch || s.location || '', hr.branch || '')).length;
      const target = targetFor(targets, hr, policyTarget);
      const p = target ? festivalPayout(offer, admissions, target) : null;
      return { name: hr.name, branch: offerBranchLabel(offer, hr.branch), admissions, target, p };
    }).sort((a, b) => (b.p?.total || 0) - (a.p?.total || 0) || b.admissions - a.admissions);
  }, [offer, students, hrs, targets, policyTarget]);

  if (!offer || ((scopeKind === 'branch' || allHrs) && !offerCoversBranch(offer, branch))) return null;

  const branchOptions = Array.from(new Set(rows.map((r) => r.branch))).sort();
  const filtered = branchFilter ? rows.filter((r) => r.branch === branchFilter) : rows;
  const isMe = (r) => Boolean(myName) && matchesHrOwnerName(r.name, normHrName(myName));
  const rankOf = new Map(filtered.map((r, i) => [r, i]));
  let shown = compact ? filtered.slice(0, 5) : filtered;
  // Compact view: always include the viewer's own row
  const myRow = filtered.find(isMe);
  if (compact && myRow && !shown.includes(myRow)) shown = [...shown, myRow];
  const sum = (f) => filtered.reduce((a, r) => a + (f(r) || 0), 0);
  const today = istDayKey();
  const ended = today > offer.end;
  const daysLeft = ended ? 0 : Math.round((new Date(`${offer.end}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000) + 1;
  const tierChip = (p) => (!p ? <span className="text-slate-400">no target</span>
    : p.bonusPct ? <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-extrabold">{p.bonusPct}%</span>
    : <span className="text-slate-400">—</span>);

  const flourish = (flip) => (
    <svg width="90" height="12" viewBox="0 0 90 12" className={flip ? 'rotate-180' : ''} aria-hidden="true">
      <line x1="0" y1="6" x2="80" y2="6" stroke="#9f1d1d" strokeWidth="1" />
      <path d="M80 2 L88 6 L80 10" fill="none" stroke="#9f1d1d" strokeWidth="1.2" />
    </svg>
  );
  const kpis = [
    { k: 'HRs in challenge', v: filtered.length, Icon: Users, ic: 'text-emerald-700' },
    { k: 'Additional admissions', v: sum((r) => r.p?.additional), Icon: CheckCircle2, ic: 'text-emerald-600' },
    { k: 'Pongal bonus', v: inr(sum((r) => r.p?.bonus)), Icon: Star, ic: 'text-amber-500' },
    { k: 'Total payout', v: inr(sum((r) => r.p?.total)), Icon: Trophy, ic: 'text-amber-600', hi: true }
  ];
  const rankLabel = (i) => ['1st', '2nd', '3rd'][i] || `${i + 1}th`;

  return (
    <div className="rounded-2xl overflow-hidden border border-amber-200 shadow-sm bg-[#fdf3dc]">
      {/* Festive strip: cow & hut left, sun centre, temple & pongal pot right */}
      <div className="relative h-[92px] overflow-hidden bg-gradient-to-b from-[#e4ede6] via-[#f6efd6] to-[#fdf0c9]" role="img" aria-label="Happy Pongal">
        <img src={pongalSun} alt="" className="absolute left-1/2 -translate-x-1/2 top-0 h-[70px] w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'radial-gradient(ellipse at center, #000 45%, transparent 75%)', maskImage: 'radial-gradient(ellipse at center, #000 45%, transparent 75%)' }} />
        <img src={pongalLeft} alt="" className="absolute left-0 bottom-0 h-full w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'linear-gradient(to right, #000 75%, transparent)', maskImage: 'linear-gradient(to right, #000 75%, transparent)' }} />
        <img src={pongalRight} alt="" className="absolute right-0 bottom-0 h-full w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'linear-gradient(to left, #000 70%, transparent)', maskImage: 'linear-gradient(to left, #000 70%, transparent)' }} />
      </div>

      {/* Title bar */}
      <div className="px-3 sm:px-4 -mt-4 relative">
        <div className="rounded-xl bg-gradient-to-r from-[#7f1414] via-[#9b1c1c] to-[#8b1a1a] text-white px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-3 shadow-md border border-[#c2410c]/40">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Users className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div className="font-extrabold text-sm sm:text-base tracking-tight truncate">{offer.title} - Team Standings</div>
              <div className="text-[11px] sm:text-xs text-amber-100 italic font-serif truncate">
                Step up, score more and make your team proud this Pongal! · ₹{offer.perAdmission} per additional admission + bonus
              </div>
            </div>
          </div>
          <div className="hidden xl:flex items-center text-amber-200" aria-hidden="true">
            <svg width="120" height="14" viewBox="0 0 120 14"><path d="M0 7 H48 M72 7 H120" stroke="currentColor" strokeWidth="1" /><path d="M52 7 Q60 0 68 7 Q60 14 52 7Z" fill="none" stroke="currentColor" strokeWidth="1.2" /><circle cx="60" cy="7" r="1.6" fill="currentColor" /></svg>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="flex items-center gap-1.5 bg-[#5c0f0f]/60 border border-white/15 rounded-full px-3 py-1"><CalendarDays className="w-3.5 h-3.5" />{fmtDay(offer.start)} – {fmtDay(offer.end)}</span>
            <span className="flex items-center gap-1.5 bg-[#5c0f0f]/60 border border-white/15 rounded-full px-3 py-1"><MapPin className="w-3.5 h-3.5" />{offer.branches.map((b) => b.label).join(' · ')}</span>
            <span className="bg-gradient-to-b from-amber-200 to-amber-400 text-[#5c0f0f] rounded-full px-3 py-1 shadow-sm">{ended ? 'Challenge closed' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</span>
          </div>
        </div>
      </div>

      <div className="px-3 sm:px-4 pt-3 pb-2 space-y-3">
        {/* KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map(({ k, v, Icon, ic, hi }) => (
            <div key={k} className={`relative overflow-hidden rounded-xl px-3.5 py-2 border flex items-center gap-3 shadow-2xs ${hi ? 'bg-[#fde9b4] border-amber-300' : 'bg-[#fffaf0] border-amber-100'}`}>
              <Icon className={`w-6 h-6 shrink-0 ${ic}`} strokeWidth={2.2} />
              <div className="min-w-0">
                <div className={`text-[10px] font-extrabold uppercase tracking-wider ${hi ? 'text-amber-900' : 'text-slate-600'}`}>{k}</div>
                <div className={`text-xl font-black tracking-tight leading-tight ${hi ? 'text-[#7f1414]' : 'text-slate-900'}`}>{v}</div>
              </div>
              <Wheat className="absolute right-2 bottom-1 w-8 h-8 text-amber-300/70" strokeWidth={1.5} aria-hidden="true" />
            </div>
          ))}
        </div>

        {/* Branch filter */}
        {scopeKind !== 'branch' && !allHrs && branchOptions.length > 1 && (
          <div className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-full bg-[#fffaf0] border border-amber-200">
            {['', ...branchOptions].map((b) => (
              <button key={b || 'all'} onClick={() => setBranchFilter(b)}
                className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${branchFilter === b ? 'bg-gradient-to-b from-[#9b1c1c] to-[#7f1414] text-white shadow-sm uppercase tracking-wide' : 'text-slate-600 hover:bg-amber-50'}`}>
                {b || 'All TN branches'}
              </button>
            ))}
          </div>
        )}

        {/* Standings */}
        <div className="rounded-xl bg-[#fffaf0]/90 border border-amber-100 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 font-bold border-b border-amber-100">
                <th className="text-left py-2 px-3 w-10">#</th>
                <th className="text-left py-2 px-2">HR</th>
                <th className="text-left py-2 px-2">Branch</th>
                <th className="text-center py-2 px-2">Admissions</th>
                <th className="text-center py-2 px-2">Target</th>
                <th className="text-center py-2 px-2">Additional</th>
                <th className="text-center py-2 px-2">Rank</th>
                <th className="text-center py-2 px-2">Bonus</th>
                <th className="text-right py-2 px-2">Total</th>
                <th className="text-left py-2 px-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={10} className="py-6 text-center text-slate-400 font-semibold">No HRs found for these branches yet.</td></tr>
              )}
              {shown.map((r) => { const i = rankOf.get(r) ?? 0; const me = isMe(r); return (
                <tr key={`${r.name}-${r.branch}`} className={`border-b border-amber-50 last:border-0 ${me ? 'bg-amber-100/70 hover:bg-amber-100' : 'hover:bg-amber-50/60'}`}>
                  <td className="py-2 px-3 text-slate-500 font-semibold">{i + 1}</td>
                  <td className="py-2 px-2 font-extrabold text-slate-900">{r.name}{me && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#8b1a1a] text-white text-[9px] font-black align-middle">YOU</span>}</td>
                  <td className="py-2 px-2 text-slate-600">{r.branch}</td>
                  <td className="py-2 px-2 text-center font-semibold">{r.admissions}</td>
                  <td className="py-2 px-2 text-center">{r.target || '—'}</td>
                  <td className="py-2 px-2 text-center font-extrabold">{r.p ? r.p.additional : '—'}</td>
                  <td className="py-2 px-2 text-center font-extrabold text-slate-800">{(r.p?.total || 0) > 0 || r.admissions > 0 ? rankLabel(i) : '—'}</td>
                  <td className="py-2 px-2 text-center">{tierChip(r.p)}</td>
                  <td className="py-2 px-2 text-right font-extrabold text-[#7f1414]">{r.p ? inr(r.p.total) : '—'}</td>
                  <td className="py-2 px-3 text-[11px] text-slate-700 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Trophy className={`w-3.5 h-3.5 ${i < 3 && (r.p?.total || 0) > 0 ? ['text-amber-500', 'text-slate-400', 'text-orange-700'][i] : 'text-[#9b1c1c]'}`} />
                      {!r.p ? 'No target' : r.p.nextTier ? `${r.p.nextTier.minAdditional - r.p.additional} more → ${r.p.nextTier.bonusPct}%` : 'Top level'}
                    </span>
                  </td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Festive footer — grass from the Pongal landscape */}
      <div className="relative h-[62px] flex items-start justify-center gap-4 pt-1.5"
        style={{ backgroundImage: `url(${pongalGrass})`, backgroundSize: '100% 100%' }}>
        <div className="flex items-center gap-2">
          {flourish(false)}
          <span className="font-serif italic text-lg text-[#8b1a1a]">Pongal Vazhthukkal!</span>
          {flourish(true)}
        </div>
        {onOpen && (
          <button onClick={onOpen} className="px-4 py-1 rounded-full bg-[#fff6e0] hover:bg-white border border-amber-300 text-[#7f1414] text-[11px] font-bold shadow-sm cursor-pointer inline-flex items-center gap-1.5">
            {compact && filtered.length > shown.length ? `View all ${filtered.length} HRs` : 'View Details'} <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
