import React from 'react';
import { X } from 'lucide-react';

// Bad · Average · Good · Excellent, with emojis: class rating (students) and "How was today?" (HR EOD).
// score keeps class ratings on the 1–5 scale of the trainer-quality reports.
export const FEELINGS = [
  { key: 'bad', score: 1, emoji: '😞', label: 'Bad', on: 'border-rose-400 bg-rose-50 text-rose-700' },
  { key: 'average', score: 3, emoji: '😐', label: 'Average', on: 'border-amber-400 bg-amber-50 text-amber-800' },
  { key: 'good', score: 4, emoji: '😊', label: 'Good', on: 'border-emerald-400 bg-emerald-50 text-emerald-700' },
  { key: 'excellent', score: 5, emoji: '🤩', label: 'Excellent', on: 'border-indigo-400 bg-indigo-50 text-indigo-700' }
];
export const feelingOf = (key) => FEELINGS.find((f) => f.key === key) || null;
// A 1–5 rating (older ratings were given in stars) → its emoji
export const feelingOfScore = (n) => (!n ? null : n <= 2 ? FEELINGS[0] : n === 3 ? FEELINGS[1] : n === 4 ? FEELINGS[2] : FEELINGS[3]);

export function EmojiChoice({ value = '', onChange, label = 'Rating', disabled = false }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-4 gap-2">
      {FEELINGS.map((f) => (
        <button key={f.key} type="button" role="radio" aria-checked={value === f.key} disabled={disabled} onClick={() => onChange(f)}
          className={`flex flex-col items-center gap-1 py-3 px-1 rounded-2xl border-2 text-xs font-bold transition cursor-pointer disabled:opacity-60 ${value === f.key ? f.on : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}>
          <span className="text-3xl leading-none" aria-hidden="true">{f.emoji}</span>{f.label}
        </button>
      ))}
    </div>
  );
}

// Small read-only tag: 😊 Good
export function FeelingTag({ feeling, prefix = '' }) {
  if (!feeling) return null;
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${feeling.on}`}><span aria-hidden="true">{feeling.emoji}</span>{prefix}{feeling.label}</span>;
}

// Asked when the EOD is submitted. onPick(key) · onSkip (only where the EOD goes out anyway) · onClose = don't submit
export function HowWasTodayModal({ name = '', onPick, onSkip, onClose }) {
  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="How was today?">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 relative text-left">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
        <h3 className="text-lg font-extrabold text-slate-900 pr-8">How was today{name ? `, ${String(name).trim().split(/\s+/)[0]}` : ''}?</h3>
        <p className="text-xs text-slate-500 mt-1 mb-4">Tap one to submit your EOD. Your Team Lead, Branch Head and HR Head can see it.</p>
        <EmojiChoice label="How was today?" onChange={(f) => onPick(f.key)} />
        {onSkip && <button type="button" onClick={onSkip} className="mt-4 w-full py-2 text-xs font-bold text-slate-500 hover:text-slate-700 cursor-pointer">Skip and submit</button>}
      </div>
    </div>
  );
}
