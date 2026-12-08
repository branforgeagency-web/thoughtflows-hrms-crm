import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays, MapPin, Users, Coins, FileCheck2, UserPlus, Target, IndianRupee, CalendarCheck,
  TrendingUp, Wallet, Check, Gift, Crown, Medal, Trophy, ArrowRight, Sparkles
} from 'lucide-react';
import { getFestivalStandings, onDataUpdate } from '../services/api';
import { useIncentivePolicy } from '../utils/incentive';
import { matchesHrOwnerName, normHrName } from '../utils/hrNameMatch';
import { istDayKey, offerCoversBranch, offerBranchLabel } from '../constants/festivalOffers';
import { bingoMetrics, bingoResult } from '../utils/festivalBingo';
import xmasLeft from '../assets/christmas/xmas-left.jpg';
import xmasRight from '../assets/christmas/xmas-right.jpg';
import xmasMoon from '../assets/christmas/xmas-moon.jpg';
import xmasCornerLeft from '../assets/christmas/xmas-corner-left.jpg';
import xmasCornerRight from '../assets/christmas/xmas-corner-right.jpg';

const ICONS = { Users, Coins, FileCheck2, UserPlus, Target, IndianRupee, CalendarCheck, TrendingUp, Wallet };
// Pastel tiles like the campaign poster
const TILE = [
  'bg-violet-50 border-violet-200 text-violet-800',
  'bg-amber-50 border-amber-200 text-amber-800',
  'bg-sky-50 border-sky-200 text-sky-800',
  'bg-emerald-50 border-emerald-200 text-emerald-800',
  'bg-rose-50 border-rose-200 text-rose-800',
  'bg-orange-50 border-orange-200 text-orange-800',
  'bg-blue-50 border-blue-200 text-blue-800',
  'bg-yellow-50 border-yellow-200 text-yellow-800',
  'bg-teal-50 border-teal-200 text-teal-800'
];
const REWARD_ICON = [Medal, Medal, Crown];
const REWARD_TONE = ['text-orange-600', 'text-slate-400', 'text-amber-500'];

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDay = (k) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const fmtVal = (t, v) => (t.unit === 'inr' ? inr(v) : t.unit === 'pct' ? `${v}%` : `${v}`);
const fmtGoal = (t) => (t.unit === 'inr' ? inr(t.goal) : t.unit === 'pct' ? `${t.goal}%` : `${t.goal}`);

// Same target rule as the Pongal standings: own named admission target, else "All HR"
// (same branch first), else Admin's default target.
function targetFor(rows, hr, policyTarget) {
  const own = rows.find((t) => matchesHrOwnerName(t.assignedTo, normHrName(hr.name), t.branch || '', hr.branch || ''));
  const isAll = (t) => /^all\b/i.test(String(t.assignedTo || '').trim());
  const all = rows.find((t) => isAll(t) && t.branch && hr.branch && String(t.branch).toLowerCase().includes(String(hr.branch).toLowerCase()))
    || rows.find((t) => isAll(t) && !t.branch) || rows.find(isAll);
  const pick = own || all;
  return pick && Number(pick.target) > 0 ? Number(pick.target) : policyTarget;
}

// Kerala Christmas & New Year Bingo Reward Challenge — HR / HR TL get their own bingo
// card plus the standings; Branch Head / Department Head get the team standings.
export default function ChristmasBingoBoard({ offer, currentUser, scopeKind, branch = '', compact = false, onOpen }) {
  const policy = useIncentivePolicy();
  const [data, setData] = useState({ hrs: [], students: [], targets: [] });
  const [branchFilter, setBranchFilter] = useState('');
  const viewerBranch = branch || currentUser?.branch || '';
  const isHead = scopeKind === 'branch' || scopeKind === 'all';
  const myName = isHead ? '' : (currentUser?.name || '');

  useEffect(() => {
    if (!offer) return undefined;
    const load = () => getFestivalStandings({ start: offer.start, end: offer.end, fees: 1, month: offer.start.slice(0, 7) })
      .then((r) => setData({
        hrs: (Array.isArray(r?.hrs) ? r.hrs : []).filter((h) => offerCoversBranch(offer, h.branch)),
        students: Array.isArray(r?.students) ? r.students : [],
        targets: Array.isArray(r?.targets) ? r.targets : []
      }))
      .catch(() => {});
    load();
    return onDataUpdate((e) => { if (e === 'students' || e === 'targets') load(); });
  }, [offer]);

  const policyTarget = Number(policy?.defaultTarget) > 0 ? Number(policy.defaultTarget) : null;
  const viewerLabel = offerBranchLabel(offer, viewerBranch);

  const rows = useMemo(() => {
    if (!offer) return [];
    let hrs = data.hrs;
    // Branch Head, HR and HR TL: their own branch only (Department Head sees every branch)
    if (scopeKind !== 'all') hrs = hrs.filter((h) => offerBranchLabel(offer, h.branch) === viewerLabel);
    return hrs.map((hr) => {
      const mine = data.students.filter((s) => matchesHrOwnerName(s.hrName, normHrName(hr.name), s.branch || s.leadBranch || s.location || '', hr.branch || ''));
      const target = targetFor(data.targets, hr, policyTarget);
      const m = bingoMetrics(offer, mine, target);
      return { name: hr.name, branch: offerBranchLabel(offer, hr.branch), m, res: bingoResult(offer, m) };
    }).sort((a, b) => b.res.doneCount - a.res.doneCount || b.m.admissions - a.m.admissions || b.m.totalFee - a.m.totalFee);
  }, [offer, data, policyTarget, scopeKind, viewerLabel]);

  if (!offer || !offerCoversBranch(offer, viewerBranch) && scopeKind !== 'all') return null;

  const isMe = (r) => Boolean(myName) && matchesHrOwnerName(r.name, normHrName(myName));
  const me = rows.find(isMe);
  const branchOptions = Array.from(new Set(rows.map((r) => r.branch))).sort();
  const filtered = branchFilter ? rows.filter((r) => r.branch === branchFilter) : rows;
  const rankOf = new Map(filtered.map((r, i) => [r, i]));
  let shown = compact ? filtered.slice(0, 5) : filtered;
  if (compact && me && filtered.includes(me) && !shown.includes(me)) shown = [...shown, me];
  // Fee amounts: own branch only (Department Head sees every branch)
  const canSeeFees = (r) => scopeKind === 'all' || r.branch === viewerLabel;
  const today = istDayKey();
  const ended = today > offer.end;
  const totalDays = Math.round((new Date(`${offer.end}T00:00:00`) - new Date(`${offer.start}T00:00:00`)) / 86400000) + 1;
  const daysLeft = ended ? 0 : Math.round((new Date(`${offer.end}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000) + 1;
  const sum = (f) => filtered.reduce((a, r) => a + (f(r) || 0), 0);

  return (
    <div className="rounded-2xl overflow-hidden border border-rose-200 shadow-sm bg-[#fffaf6]">
      {/* Festive strip: snowy house & snowman · moon with Santa · 2027 clock & gifts */}
      <div className="relative h-[100px] overflow-hidden bg-gradient-to-b from-[#023a7e] via-[#1d63b4] to-[#a9c4ea]" role="img" aria-label="Merry Christmas and Happy New Year 2027">
        <img src={xmasMoon} alt="" className="absolute left-1/2 -translate-x-1/2 top-0 h-[78px] w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'radial-gradient(ellipse at center, #000 50%, transparent 78%)', maskImage: 'radial-gradient(ellipse at center, #000 50%, transparent 78%)' }} />
        <img src={xmasLeft} alt="" className="absolute left-0 bottom-0 h-full w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'linear-gradient(to right, #000 72%, transparent)', maskImage: 'linear-gradient(to right, #000 72%, transparent)' }} />
        <img src={xmasRight} alt="" className="absolute right-0 bottom-0 h-full w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'linear-gradient(to left, #000 72%, transparent)', maskImage: 'linear-gradient(to left, #000 72%, transparent)' }} />
      </div>

      {/* Title bar */}
      <div className="px-3 sm:px-4 -mt-4 relative">
        <div className="rounded-xl bg-gradient-to-r from-[#8f0f1c] via-[#b3121f] to-[#8f0f1c] text-white px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-3 shadow-md border border-amber-300/50">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-white/15 border border-amber-200/40 flex items-center justify-center shrink-0">
              <Gift className="w-[18px] h-[18px] text-amber-200" />
            </span>
            <div className="min-w-0">
              <div className="font-extrabold text-sm sm:text-base tracking-tight truncate">Christmas &amp; New Year 2027 · Bingo Reward Challenge</div>
              <div className="text-[11px] sm:text-xs text-amber-100 italic font-serif truncate">{offer.tagline}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="flex items-center gap-1.5 bg-black/20 border border-white/15 rounded-full px-3 py-1"><CalendarDays className="w-3.5 h-3.5" />{fmtDay(offer.start)} – {fmtDay(offer.end)} ({totalDays} days)</span>
            <span className="flex items-center gap-1.5 bg-black/20 border border-white/15 rounded-full px-3 py-1"><MapPin className="w-3.5 h-3.5" />{offer.branches.map((b) => b.label).join(' · ')}</span>
            <span className="bg-gradient-to-b from-amber-200 to-amber-400 text-[#6b0a14] rounded-full px-3 py-1 shadow-sm">{ended ? 'Challenge closed' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</span>
          </div>
        </div>
      </div>

      <div className="px-3 sm:px-4 pt-3 pb-2 space-y-3">
        {/* HR / HR TL: my bingo card + rewards */}
        {me && (
          <div className="grid lg:grid-cols-[1.6fr_1fr] gap-3">
            <div className="rounded-xl border border-emerald-200 bg-white p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#0f6b3a] to-[#15803d] text-white text-[11px] font-black uppercase tracking-wide">
                  <Target className="w-3.5 h-3.5" /> 9 Bingo Challenges
                </span>
                <span className="text-xs font-extrabold text-[#0f6b3a]">{me.res.doneCount} / 9 done</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {me.res.tasks.map((t, i) => {
                  const Icon = ICONS[t.icon] || Target;
                  return (
                    <div key={t.key} className={`relative rounded-lg border px-2 py-2 text-center ${t.done ? 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-400 text-emerald-800' : TILE[i]}`}>
                      {t.done && <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center"><Check className="w-3 h-3" strokeWidth={3} /></span>}
                      <Icon className="w-5 h-5 mx-auto" />
                      <div className="text-[12px] font-black leading-tight mt-1">{t.label}</div>
                      <div className="text-[10px] text-slate-600 leading-tight">{t.sub}</div>
                      <div className="mt-1.5 h-1 rounded-full bg-black/10 overflow-hidden">
                        <div className={`h-full rounded-full ${t.done ? 'bg-emerald-600' : 'bg-current opacity-60'}`} style={{ width: `${t.pct}%` }} />
                      </div>
                      <div className="text-[10px] font-bold mt-0.5 text-slate-700">
                        {t.noTarget ? 'Target not set' : `${fmtVal(t, t.value)} / ${fmtGoal(t)}`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-white p-3 flex flex-col">
              <span className="self-start inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#8f0f1c] to-[#b3121f] text-white text-[11px] font-black uppercase tracking-wide mb-2">
                <Gift className="w-3.5 h-3.5" /> Unlock your incentives
              </span>
              <div className="space-y-2 flex-1">
                {offer.rewards.map((rw, i) => {
                  const Icon = REWARD_ICON[i] || Medal;
                  const got = me.res.reward && me.res.reward.tasks === rw.tasks;
                  const passed = me.res.doneCount >= rw.tasks;
                  return (
                    <div key={rw.tasks} className={`flex items-center justify-between rounded-lg border px-3 py-2 ${got ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-400' : passed ? 'bg-emerald-50/60 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                      <span className="flex items-center gap-2 text-sm font-extrabold text-slate-800">
                        <Icon className={`w-5 h-5 ${REWARD_TONE[i]}`} />{rw.label}
                      </span>
                      <span className={`text-sm font-black px-2.5 py-0.5 rounded-md ${got ? 'bg-amber-300 text-[#6b0a14]' : 'bg-amber-100 text-amber-900'}`}>{inr(rw.amount)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 text-[11px] font-semibold text-slate-600">
                {me.res.reward
                  ? <>You've unlocked <strong className="text-[#8f0f1c]">{inr(me.res.amount)}</strong>{me.res.next ? ` · ${me.res.next.tasks - me.res.doneCount} more task${me.res.next.tasks - me.res.doneCount === 1 ? '' : 's'} → ${inr(me.res.next.amount)}` : ' · Full bingo! 🎉'}</>
                  : <>{3 - me.res.doneCount} more task{3 - me.res.doneCount === 1 ? '' : 's'} to unlock {inr(offer.rewards[0].amount)}</>}
              </div>
            </div>
          </div>
        )}

        {/* Heads: team KPIs */}
        {isHead && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { k: 'HRs in challenge', v: filtered.length, Icon: Users, ic: 'text-[#0f6b3a]' },
              { k: 'Tasks completed', v: sum((r) => r.res.doneCount), Icon: Check, ic: 'text-emerald-600' },
              { k: 'HRs with a reward', v: filtered.filter((r) => r.res.amount > 0).length, Icon: Sparkles, ic: 'text-amber-500' },
              { k: 'Total reward payout', v: inr(sum((r) => r.res.amount)), Icon: Trophy, ic: 'text-amber-600', hi: true }
            ].map(({ k, v, Icon, ic, hi }) => (
              <div key={k} className={`rounded-xl px-3.5 py-2 border flex items-center gap-3 ${hi ? 'bg-[#fdebc0] border-amber-300' : 'bg-white border-rose-100'}`}>
                <Icon className={`w-6 h-6 shrink-0 ${ic}`} strokeWidth={2.2} />
                <div className="min-w-0">
                  <div className={`text-[10px] font-extrabold uppercase tracking-wider ${hi ? 'text-amber-900' : 'text-slate-600'}`}>{k}</div>
                  <div className={`text-xl font-black tracking-tight leading-tight ${hi ? 'text-[#8f0f1c]' : 'text-slate-900'}`}>{v}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Branch filter */}
        {scopeKind === 'all' && branchOptions.length > 1 && (
          <div className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-full bg-white border border-rose-200">
            {['', ...branchOptions].map((b) => (
              <button key={b || 'all'} onClick={() => setBranchFilter(b)}
                className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${branchFilter === b ? 'bg-gradient-to-b from-[#b3121f] to-[#8f0f1c] text-white shadow-sm uppercase tracking-wide' : 'text-slate-600 hover:bg-rose-50'}`}>
                {b || 'All Kerala branches'}
              </button>
            ))}
          </div>
        )}

        {/* Standings */}
        <div className="rounded-xl bg-white border border-rose-100 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 font-bold border-b border-rose-100">
                <th className="text-left py-2 px-3 w-10">#</th>
                <th className="text-left py-2 px-2">HR</th>
                <th className="text-left py-2 px-2">Branch</th>
                <th className="text-center py-2 px-2">Admissions</th>
                <th className="text-right py-2 px-2">Fees collected</th>
                <th className="text-left py-2 px-2">Bingo tasks</th>
                <th className="text-right py-2 px-3">Reward</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={7} className="py-6 text-center text-slate-400 font-semibold">No HRs found for the Kerala branches yet.</td></tr>
              )}
              {shown.map((r) => {
                const i = rankOf.get(r) ?? 0;
                const mine = isMe(r);
                return (
                  <tr key={`${r.name}-${r.branch}`} className={`border-b border-rose-50 last:border-0 ${mine ? 'bg-amber-50' : 'hover:bg-rose-50/40'}`}>
                    <td className="py-2 px-3 text-slate-500 font-semibold">{i + 1}</td>
                    <td className="py-2 px-2 font-extrabold text-slate-900">
                      {r.name}{mine && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#8f0f1c] text-white text-[9px] font-black align-middle">YOU</span>}
                    </td>
                    <td className="py-2 px-2 text-slate-600">{r.branch}</td>
                    <td className="py-2 px-2 text-center font-semibold">{r.m.admissions}</td>
                    <td className="py-2 px-2 text-right font-semibold">{canSeeFees(r) ? inr(r.m.totalFee) : '—'}</td>
                    <td className="py-2 px-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-flex gap-0.5">
                          {r.res.tasks.map((t) => (
                            <span key={t.key} title={`${t.label} ${t.sub}`} className={`w-2 h-2 rounded-full ${t.done ? 'bg-emerald-600' : 'bg-slate-200'}`} />
                          ))}
                        </span>
                        <span className="font-extrabold text-slate-800">{r.res.doneCount}/9</span>
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {r.res.amount > 0
                        ? <span className="inline-flex items-center gap-1 font-extrabold text-[#8f0f1c]"><Trophy className="w-3.5 h-3.5 text-amber-500" />{inr(r.res.amount)}</span>
                        : <span className="text-slate-400 text-[11px]">{3 - r.res.doneCount} to unlock</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer — pine & bauble corners from the Christmas backdrop */}
      <div className="relative h-[64px] bg-gradient-to-b from-[#fffaf6] to-[#f3effa] flex items-center justify-center gap-4 overflow-hidden">
        <img src={xmasCornerLeft} alt="" aria-hidden="true" className="absolute left-0 bottom-0 h-full w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'linear-gradient(to right, #000 60%, transparent)', maskImage: 'linear-gradient(to right, #000 60%, transparent)' }} />
        <img src={xmasCornerRight} alt="" aria-hidden="true" className="absolute right-0 bottom-0 h-full w-auto pointer-events-none select-none"
          style={{ WebkitMaskImage: 'linear-gradient(to left, #000 60%, transparent)', maskImage: 'linear-gradient(to left, #000 60%, transparent)' }} />
        <span className="relative font-serif italic text-lg text-[#8f0f1c]">Merry Christmas &amp; Happy New Year 2027!</span>
        {onOpen && (
          <button onClick={onOpen} className="relative px-4 py-1 rounded-full bg-white hover:bg-rose-50 border border-rose-200 text-[#8f0f1c] text-[11px] font-bold shadow-sm cursor-pointer inline-flex items-center gap-1.5">
            {compact && filtered.length > shown.length ? `View all ${filtered.length} HRs` : 'View Details'} <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
