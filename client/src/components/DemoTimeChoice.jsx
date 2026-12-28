import React from 'react';
import { demoTimeOpen, demoTimeOptions } from '../utils/demoTimes';

// "Which of the student's times?" in the assign / reassign dialogs. Nothing when only one was booked.
export default function DemoTimeChoice({ demo, value, onChange, trainerId }) {
  const options = demoTimeOptions(demo);
  if (!options.length) return null;
  const free = (demo.availableTrainersAtBooking || []).find((t) => t.trainerId === trainerId)?.slots;
  const picked = value || demo.timeSlot;
  return (
    <div className="space-y-1.5" role="radiogroup" aria-label="Demo time">
      <div className="text-xs font-bold text-slate-700">{demoTimeOpen(demo) ? 'Fix the demo time *' : 'Demo time'}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={picked === s} onClick={() => onChange(s)}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${picked === s ? 'bg-[#0e6977] text-white border-[#0e6977]' : 'bg-white border-teal-300 text-[#00695c] hover:border-teal-500'}`}>
            {s}{free && !free.includes(s) && <span className={picked === s ? 'text-amber-200' : 'text-amber-700'}> · busy at booking</span>}
          </button>
        ))}
      </div>
      <div className="text-[10px] text-slate-500">The student can attend at any of these times.</div>
    </div>
  );
}
