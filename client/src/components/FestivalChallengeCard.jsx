import React from 'react';
import { Gift, CalendarDays, MapPin } from 'lucide-react';
import { festivalPayout, istDayKey } from '../constants/festivalOffers';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtDay = (k) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

// Festival incentive challenge (e.g. Pongal for Tamil Nadu branches) on the HR's
// My Targets page. `admissions` = this HR's admissions inside the offer window.
export default function FestivalChallengeCard({ offer, admissions, target }) {
  const p = festivalPayout(offer, admissions, target);
  const today = istDayKey();
  const ended = today > offer.end;
  const daysLeft = ended ? 0 : Math.max(0, Math.round((new Date(`${offer.end}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000) + 1);
  const maxTier = offer.tiers[offer.tiers.length - 1];
  const barPct = Math.min(100, Math.round((p.additional / maxTier.minAdditional) * 100));

  return (
    <div className="rounded-2xl overflow-hidden border border-amber-300 shadow-xs bg-gradient-to-br from-amber-50 via-white to-emerald-50">
      <div className="bg-gradient-to-r from-[#8b1a1a] to-[#b45309] text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Gift className="w-5 h-5" />
          <div>
            <div className="font-extrabold text-sm sm:text-base tracking-tight">{offer.title}</div>
            <div className="text-[11px] text-amber-100 font-semibold">{offer.tagline}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span className="flex items-center gap-1 bg-white/15 rounded-full px-2.5 py-1"><CalendarDays className="w-3.5 h-3.5" />{fmtDay(offer.start)} – {fmtDay(offer.end)}</span>
          <span className="flex items-center gap-1 bg-white/15 rounded-full px-2.5 py-1"><MapPin className="w-3.5 h-3.5" />{offer.branches.map((b) => b.label).join(' · ')}</span>
          <span className="bg-amber-300 text-amber-950 rounded-full px-2.5 py-1">{ended ? 'Challenge closed' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</span>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {!target ? (
          <p className="text-sm font-semibold text-slate-700">Your monthly target isn't set yet — additional admissions are counted once it is.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                ['Additional admissions', p.additional, `${admissions} in period · target ${target}`],
                ['Regular incentive', inr(p.regular), `${inr(offer.perAdmission)} per admission`],
                ['Pongal bonus', inr(p.bonus), p.bonusPct ? `${p.bonusPct}% of regular` : `starts at ${offer.tiers[0].minAdditional} additional`],
                ['Total you earn', inr(p.total), 'regular + Pongal bonus']
              ].map(([k, v, sub], i) => (
                <div key={k} className={`rounded-xl p-3 border ${i === 3 ? 'bg-amber-100 border-amber-300' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 font-mono">{k}</div>
                  <div className={`text-2xl font-black tracking-tight mt-1 ${i === 3 ? 'text-[#8b1a1a]' : 'text-slate-900'}`}>{v}</div>
                  <div className="text-[11px] font-semibold text-slate-500">{sub}</div>
                </div>
              ))}
            </div>

            <div>
              <div className="flex justify-between text-[11px] font-bold text-slate-600 mb-1.5">
                <span>{p.nextTier
                  ? `${p.nextTier.minAdditional - p.additional} more to unlock ${p.nextTier.bonusPct}% Pongal bonus`
                  : `Top tier reached — ${maxTier.bonusPct}% Pongal bonus`}</span>
                <span className="font-mono">{p.additional} / {maxTier.minAdditional}</span>
              </div>
              <div className="h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-amber-500 to-[#8b1a1a] rounded-full transition-all duration-700" style={{ width: `${barPct}%` }} />
              </div>
            </div>
          </>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 font-mono">
                <th className="text-left py-1.5 px-2">Additional admissions</th>
                <th className="text-right py-1.5 px-2">Regular</th>
                <th className="text-right py-1.5 px-2">Pongal bonus</th>
                <th className="text-right py-1.5 px-2">Total</th>
              </tr>
            </thead>
            <tbody>
              {offer.tiers.map((t) => {
                const reg = t.minAdditional * offer.perAdmission;
                const bon = Math.round((reg * t.bonusPct) / 100);
                const on = p.tier && p.tier.minAdditional === t.minAdditional;
                return (
                  <tr key={t.minAdditional} className={`border-t border-slate-100 ${on ? 'bg-amber-100/70 font-extrabold' : ''}`}>
                    <td className="py-1.5 px-2">{t.minAdditional}{t === maxTier ? '+' : ''}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{inr(reg)}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{t.bonusPct}% – {inr(bon)}</td>
                    <td className="py-1.5 px-2 text-right font-mono text-[#8b1a1a]">{inr(reg + bon)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
