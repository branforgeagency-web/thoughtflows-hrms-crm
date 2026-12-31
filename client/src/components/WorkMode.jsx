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

// Attendance is kept apart: academy trainers · online trainers · part-time trainers. Everyone is in one group:
// part-time trainers are always in their own, wherever they work from.
const isPartTime = (role) => /part.?time/i.test(String(role || ''));
export const groupOf = (role, mode) => (isPartTime(role) ? 'part_time' : mode || 'none');
export const GROUPS = {
  all: 'All trainers', academy: 'Academy trainers (Offline)', wfh: 'Online trainers (WFH)', part_time: 'Part-time trainers', none: 'Not set'
};
// group: a key of GROUPS · mode: only inside Part-time (all, wfh, academy, none)
export const groupFits = (group, mode, role, workMode) => group === 'all' || group === 'trainers'
  || (groupOf(role, workMode) === group && (group !== 'part_time' || modeFits(mode, workMode)));

// people: [{ role, workMode }]
// others: number of employees outside training, on Admin's sheet of the whole company (undefined = trainers only)
export function AttendanceGroups({ people, others, group, mode, onGroup, onMode }) {
  const company = others !== undefined;
  const count = (g, m = 'all') => people.filter((p) => groupFits(g, m, p.role, p.workMode)).length;
  const keys = Object.keys(GROUPS).filter((k) => k !== 'none' || count('none') > 0 || group === 'none');
  if (company) keys.splice(1, 0, 'trainers');
  const label = (k) => (!company ? GROUPS[k] : k === 'all' ? 'All employees' : k === 'trainers' ? GROUPS.all : k === 'none' ? 'Trainers not set' : GROUPS[k]);
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Whose attendance" className="flex flex-wrap gap-2">
        {keys.map((k) => (
          <button key={k} type="button" aria-pressed={group === k} onClick={() => { onGroup(k); onMode('all'); }}
            className={`px-4 py-2 rounded-xl border text-sm font-bold cursor-pointer ${group === k ? 'bg-[#0f212d] text-white border-[#0f212d]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>
            {label(k)} <span className="opacity-75">({company && k === 'all' ? people.length + others : count(k)})</span>
          </button>
        ))}
      </div>
      {group === 'part_time' && (
        <div role="group" aria-label="Part-time trainers: online or offline" className="flex flex-wrap gap-1.5">
          {[['all', 'All part-time'], ...WORK_MODES, ...(count('part_time', 'none') ? [['none', 'Not set']] : [])].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => onMode(k)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${mode === k ? 'bg-teal-50 text-teal-900 border-teal-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>{label} ({count('part_time', k)})</button>
          ))}
        </div>
      )}
      {group === 'none' && <p className="text-xs text-amber-800">Choose Online (WFH) or Offline (Academy) for these trainers in Shifts &amp; Week-offs, and they move to their own list.</p>}
    </div>
  );
}
