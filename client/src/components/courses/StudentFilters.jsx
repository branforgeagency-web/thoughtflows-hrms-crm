import React from 'react';
import { field } from './ui';

// Search + branch, batch, trainer and admitted course. lists: { courses, branches, batches, trainers }
export const NO_FILTER = { q: '', branch: '', batch: '', trainer: '', course: '' };
export const cleanFilter = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
const SELECTS = [['branch', 'Branch', 'All branches', 'branches'], ['batch', 'Batch', 'All batches', 'batches'], ['trainer', 'Trainer', 'All trainers', 'trainers'], ['course', 'Admitted course', 'All admitted courses', 'courses']];
export default function StudentFilters({ value, onChange, lists, children }) {
  return (
    <div className="flex flex-wrap gap-2">
      <input type="search" value={value.q} onChange={(e) => onChange({ ...value, q: e.target.value })} placeholder="Search name, mobile number, email or ID" aria-label="Search students" className={`${field} flex-1 min-w-[220px] !w-auto`} />
      {SELECTS.map(([k, label, all, from]) => (lists?.[from]?.length > 1 || value[k]) && <select key={k} value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })} aria-label={label} className={`${field} !w-auto max-w-[200px]`}><option value="">{all}</option>{lists[from].map((x) => <option key={x} value={x}>{x}</option>)}</select>)}
      {children}
    </div>
  );
}
const STATUS = { active: ['Active', 'bg-emerald-100 text-emerald-800'], suspended: ['Suspended', 'bg-amber-100 text-amber-900'], expired: ['Expired', 'bg-rose-100 text-rose-800'], upcoming: ['Starts later', 'bg-sky-100 text-sky-800'], waiting: ['Waiting for fee', 'bg-amber-100 text-amber-900'], revoked: ['Revoked', 'bg-slate-200 text-slate-700'] };
export const STATUS_OPTIONS = Object.entries(STATUS).map(([k, [l]]) => [k, l]);
export const StatusChip = ({ status }) => (STATUS[status] ? <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${STATUS[status][1]}`}>{STATUS[status][0]}</span> : <span className="text-slate-600">Not yet</span>);
