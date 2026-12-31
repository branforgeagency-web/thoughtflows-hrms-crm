import React from 'react';

// Where a trainer works from: Online = work from home, Offline = at the academy.
// Set on the Team Roster (Shifts & Week-offs) by the Head of Training, shown there and in Trainer Attendance.
export const WORK_MODES = [['wfh', 'Online (WFH)'], ['academy', 'Offline (Academy)']];
const LOOK = {
  wfh: ['Online (WFH)', 'bg-sky-50 text-sky-800 border-sky-300'],
  academy: ['Offline (Academy)', 'bg-emerald-50 text-emerald-800 border-emerald-300']
};

export function WorkModeBadge({ mode }) {
  const [label, cls] = LOOK[mode] || ['Online / Offline not set', 'bg-white text-slate-500 border-slate-300 border-dashed'];
  return <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${cls}`}>{label}</span>;
}

// In the account forms (Admin → User Accounts). Trainer Attendance is split by this
export function WorkModeChoice({ value, onChange }) {
  const HINT = { wfh: 'Works from home', academy: 'Works at the academy' };
  return (
    <>
      <div role="radiogroup" aria-label="Online or offline trainer" className="grid grid-cols-2 gap-2">
        {WORK_MODES.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
            className={`px-3 py-2.5 rounded-xl border text-left text-sm font-bold cursor-pointer ${value === k ? LOOK[k][1] : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'}`}>
            {value === k ? '✓ ' : ''}{label}<span className="block text-[11px] font-medium text-slate-600">{HINT[k]}</span>
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-600 mt-1.5">{value ? 'Attendance shows this trainer in that list.' : 'Not chosen yet. Attendance shows this trainer only in the full list.'}</p>
    </>
  );
}

// value: '' = nothing chosen yet. onPick(mode)
export function WorkModePicker({ value, name, disabled, onPick }) {
  return (
    <div role="group" aria-label={`Where ${name} works from`} className="mt-2.5 inline-flex items-center gap-1.5 flex-wrap">
      <span className="text-[11px] font-bold text-slate-600">Works from:</span>
      {WORK_MODES.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} disabled={disabled} onClick={() => value !== k && onPick(k)}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50 ${value === k ? LOOK[k][1] : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
          {value === k ? '✓ ' : ''}{label}
        </button>
      ))}
    </div>
  );
}

export const modeFits = (filter, mode) => filter === 'all' || (filter === 'none' ? !mode : mode === filter);

// Attendance lists: everyone · online trainers · offline trainers (part-time trainers are in the one they work in)
export const GROUPS = { all: 'All trainers', wfh: 'Online trainers', academy: 'Offline trainers' };
export const groupFits = (group, workMode) => group === 'all' || workMode === group;

// people: the trainers, [{ workMode }]
// others: number of employees outside training, on Admin's sheet of the whole company (undefined = trainers only)
export function AttendanceGroups({ people, others, group, onGroup }) {
  const count = (k) => people.filter((p) => groupFits(k, p.workMode)).length;
  const unmarked = people.filter((p) => !p.workMode).length;
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Whose attendance" className="flex flex-wrap gap-2">
        {Object.keys(GROUPS).map((k) => (
          <button key={k} type="button" aria-pressed={group === k} onClick={() => onGroup(k)}
            className={`px-4 py-2 rounded-xl border text-sm font-bold cursor-pointer ${group === k ? 'bg-[#0f212d] text-white border-[#0f212d]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>
            {k === 'all' && others !== undefined ? 'All employees' : GROUPS[k]} <span className="opacity-75">({count(k) + (k === 'all' ? others || 0 : 0)})</span>
          </button>
        ))}
      </div>
      {unmarked > 0 && <p className="text-xs text-amber-800">{unmarked} trainer{unmarked === 1 ? ' is' : 's are'} not marked Online or Offline yet, so {unmarked === 1 ? 'this trainer shows' : 'they show'} only in the first list. Admin can set it in User Accounts, the Head in Shifts &amp; Week-offs.</p>}
    </div>
  );
}
