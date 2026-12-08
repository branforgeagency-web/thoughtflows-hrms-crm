import React, { useEffect, useMemo, useState } from 'react';
import { Gift, CalendarDays, MapPin, Trophy } from 'lucide-react';
import { getStudents, getHrTargets, getHrTargetProgress, onDataUpdate } from '../services/api';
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
export default function FestivalTeamBoard({ students: propStudents, scopeKind, branch = '', compact = false, onOpen }) {
  const offer = useMemo(
    () => (scopeKind === 'branch' ? activeFestivalOffer(branch) : (branch ? activeFestivalOffer(branch) : liveFestivalOffers()[0] || null)),
    [scopeKind, branch]
  );
  const policy = useIncentivePolicy();
  const [students, setStudents] = useState(propStudents || []);
  const [hrs, setHrs] = useState([]);
  const [targets, setTargets] = useState([]);
  const [branchFilter, setBranchFilter] = useState('');

  useEffect(() => {
    if (!offer) return undefined;
    if (propStudents !== undefined) { setStudents(propStudents); return undefined; }
    const load = () => getStudents().then((r) => { if (Array.isArray(r)) setStudents(r); }).catch(() => {});
    load();
    return onDataUpdate((e) => { if (e === 'students') load(); });
  }, [offer, propStudents]);

  useEffect(() => {
    if (!offer) return undefined;
    const load = () => {
      getHrTargetProgress({ ...(branch ? { branch } : {}) })
        .then((res) => setHrs((Array.isArray(res?.hrs) ? res.hrs : []).filter((h) => offerCoversBranch(offer, h.branch))))
        .catch(() => {});
      getHrTargets({ period: 'month' }).then((r) => setTargets(Array.isArray(r) ? r : [])).catch(() => {});
    };
    load();
    return onDataUpdate((e) => { if (e === 'targets') load(); });
  }, [offer, branch]);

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

  if (!offer || (scopeKind === 'branch' && !offerCoversBranch(offer, branch))) return null;

  const branchOptions = Array.from(new Set(rows.map((r) => r.branch))).sort();
  const filtered = branchFilter ? rows.filter((r) => r.branch === branchFilter) : rows;
  const shown = compact ? filtered.slice(0, 5) : filtered;
  const sum = (f) => filtered.reduce((a, r) => a + (f(r) || 0), 0);
  const today = istDayKey();
  const ended = today > offer.end;
  const daysLeft = ended ? 0 : Math.round((new Date(`${offer.end}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000) + 1;
  const tierChip = (p) => (!p ? <span className="text-slate-400">no target</span>
    : p.bonusPct ? <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-extrabold">{p.bonusPct}%</span>
    : <span className="text-slate-400">—</span>);

  return (
    <div className="rounded-2xl overflow-hidden border border-amber-300 shadow-xs bg-white">
      <div className="bg-gradient-to-r from-[#8b1a1a] to-[#b45309] text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Gift className="w-5 h-5" />
          <div>
            <div className="font-extrabold text-sm sm:text-base tracking-tight">{offer.title} · Team Standings</div>
            <div className="text-[11px] text-amber-100 font-semibold">₹{offer.perAdmission} per additional admission + Pongal bonus · {offer.region}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span className="flex items-center gap-1 bg-white/15 rounded-full px-2.5 py-1"><CalendarDays className="w-3.5 h-3.5" />{fmtDay(offer.start)} – {fmtDay(offer.end)}</span>
          <span className="flex items-center gap-1 bg-white/15 rounded-full px-2.5 py-1"><MapPin className="w-3.5 h-3.5" />{offer.branches.map((b) => b.label).join(' · ')}</span>
          <span className="bg-amber-300 text-amber-950 rounded-full px-2.5 py-1">{ended ? 'Challenge closed' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</span>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            ['HRs in challenge', filtered.length],
            ['Additional admissions', sum((r) => r.p?.additional)],
            ['Pongal bonus', inr(sum((r) => r.p?.bonus))],
            ['Total payout', inr(sum((r) => r.p?.total))]
          ].map(([k, v], i) => (
            <div key={k} className={`rounded-xl p-3 border ${i === 3 ? 'bg-amber-100 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 font-mono">{k}</div>
              <div className={`text-2xl font-black tracking-tight mt-1 ${i === 3 ? 'text-[#8b1a1a]' : 'text-slate-900'}`}>{v}</div>
            </div>
          ))}
        </div>

        {scopeKind !== 'branch' && branchOptions.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {['', ...branchOptions].map((b) => (
              <button key={b || 'all'} onClick={() => setBranchFilter(b)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${branchFilter === b ? 'bg-[#8b1a1a] text-white border-[#8b1a1a]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                {b || 'All TN branches'}
              </button>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 font-mono border-b border-slate-200">
                <th className="text-left py-2 px-2">HR</th>
                <th className="text-left py-2 px-2">Branch</th>
                <th className="text-right py-2 px-2">Admissions</th>
                <th className="text-right py-2 px-2">Target</th>
                <th className="text-right py-2 px-2">Additional</th>
                <th className="text-right py-2 px-2">Regular</th>
                <th className="text-center py-2 px-2">Bonus</th>
                <th className="text-right py-2 px-2">Total</th>
                <th className="text-left py-2 px-2">Next level</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={9} className="py-6 text-center text-slate-400 font-semibold">No HRs found for these branches yet.</td></tr>
              )}
              {shown.map((r, i) => (
                <tr key={`${r.name}-${r.branch}`} className="border-b border-slate-100 hover:bg-amber-50/40">
                  <td className="py-2 px-2 font-bold text-slate-900">
                    <span className="inline-flex items-center gap-1.5">
                      {i < 3 && (r.p?.total || 0) > 0 && <Trophy className={`w-3.5 h-3.5 ${['text-amber-500', 'text-slate-400', 'text-orange-700'][i]}`} />}
                      {r.name}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-slate-600">{r.branch}</td>
                  <td className="py-2 px-2 text-right font-mono">{r.admissions}</td>
                  <td className="py-2 px-2 text-right font-mono">{r.target || '—'}</td>
                  <td className="py-2 px-2 text-right font-mono font-bold">{r.p ? r.p.additional : '—'}</td>
                  <td className="py-2 px-2 text-right font-mono">{r.p ? inr(r.p.regular) : '—'}</td>
                  <td className="py-2 px-2 text-center">{tierChip(r.p)}</td>
                  <td className="py-2 px-2 text-right font-mono font-extrabold text-[#8b1a1a]">{r.p ? inr(r.p.total) : '—'}</td>
                  <td className="py-2 px-2 text-[11px] text-slate-500">
                    {!r.p ? '' : r.p.nextTier ? `${r.p.nextTier.minAdditional - r.p.additional} more → ${r.p.nextTier.bonusPct}%` : 'Top level'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {compact && onOpen && (
          <button onClick={onOpen} className="w-full py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-[#8b1a1a] border border-amber-200 text-xs font-bold cursor-pointer">
            {filtered.length > shown.length ? `View all ${filtered.length} HRs →` : 'Open in Targets →'}
          </button>
        )}
      </div>
    </div>
  );
}
