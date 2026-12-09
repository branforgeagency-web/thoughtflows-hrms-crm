import React from 'react';
import { NEW_YEAR_2027_OFFER, isOfferActive } from '../constants/feeOffers';

const inr = (n) => `₹${Math.max(0, Number(n) || 0).toLocaleString('en-IN')}`;

// "New Year 2027 Instant Offer — ₹2,027 off" switch for the fee forms.
// Shows while the offer is running, or when the student already has it (so it
// can still be seen / removed after the offer ends).
export default function NewYearOfferToggle({ applied, onChange, baseFee = 0, alreadyApplied = false }) {
  const active = isOfferActive(NEW_YEAR_2027_OFFER);
  if (!active && !alreadyApplied) return null;
  const amount = NEW_YEAR_2027_OFFER.amount;
  const base = Number(baseFee) || 0;
  const canTurnOn = active || alreadyApplied;

  return (
    <div className={`rounded-2xl border-2 p-3.5 space-y-2 ${applied ? 'border-amber-400 bg-gradient-to-r from-amber-50 to-rose-50' : 'border-dashed border-amber-300 bg-amber-50/50'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-black text-amber-900 flex items-center gap-1.5">
            <span>🎉</span>
            <span>{NEW_YEAR_2027_OFFER.name} · {inr(amount)} OFF</span>
          </div>
          <div className="text-[10.5px] text-amber-800 font-medium mt-0.5">
            All courses · {active ? 'valid till 1 Jan 2027' : 'offer ended — already applied to this student'}
          </div>
        </div>
        <label className={`flex items-center gap-2 shrink-0 ${canTurnOn ? 'cursor-pointer' : 'opacity-50'}`}>
          <input
            type="checkbox"
            checked={applied}
            disabled={!canTurnOn && !applied}
            onChange={(e) => onChange(e.target.checked)}
            className="w-4 h-4 accent-amber-600 cursor-pointer"
          />
          <span className="text-[11px] font-black text-amber-900">{applied ? 'Applied' : 'Apply offer'}</span>
        </label>
      </div>
      {applied && (
        <div className="grid grid-cols-3 gap-2 text-center text-[11px] pt-1">
          <div className="bg-white rounded-lg border border-amber-200 py-1.5">
            <div className="text-[9.5px] font-bold text-slate-500 uppercase">Course fee</div>
            <div className="font-mono font-bold text-slate-500 line-through">{inr(base)}</div>
          </div>
          <div className="bg-white rounded-lg border border-amber-200 py-1.5">
            <div className="text-[9.5px] font-bold text-rose-600 uppercase">Offer</div>
            <div className="font-mono font-black text-rose-700">− {inr(Math.min(amount, base))}</div>
          </div>
          <div className="bg-emerald-50 rounded-lg border border-emerald-300 py-1.5">
            <div className="text-[9.5px] font-bold text-emerald-700 uppercase">Final fee</div>
            <div className="font-mono font-black text-emerald-800">{inr(base - amount)}</div>
          </div>
        </div>
      )}
    </div>
  );
}
