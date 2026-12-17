// Course deadlines on the client — same rule as server/src/utils/courseDeadline.js
//   course length: from the course list (CPC 45 Days, ED 20 Days, AMCT Intermediate 3 Months …)
//   batch end    = start date + course days (day 1 = start day)
//   student      = trainer allocation date + course days (worked out by the server: trainingDeadline …)
import { useEffect, useState } from 'react';
import { getCourseFeeRates } from '../services/api';

const lc = (v) => String(v || '').toLowerCase().trim();

export function parseDurationDays(text) {
  const t = String(text || '').toLowerCase();
  const nums = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => n > 0);
  if (!nums.length) return 0;
  const n = Math.max(...nums);
  if (/month/.test(t)) return Math.round(n * 30);
  if (/week/.test(t)) return Math.round(n * 7);
  if (/year/.test(t)) return Math.round(n * 365);
  return Math.round(n);
}

export function courseDaysFrom(list, course) {
  const c = lc(course);
  if (!c || !list?.length) return 0;
  const hit = list.find((r) => lc(r.code) === c || lc(r.name) === c)
    || list.find((r) => lc(r.name).startsWith(`${c} `) || lc(r.code).startsWith(`${c} `))
    || list.find((r) => c.startsWith(`${lc(r.code)} `) || c.startsWith(`${lc(r.name)} `))
    || list.find((r) => lc(r.name).includes(c));
  return hit ? parseDurationDays(hit.duration) : 0;
}

export function addDaysYmd(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const batchEndFor = (startYmd, days) => (/^\d{4}-\d{2}-\d{2}$/.test(String(startYmd || '')) && days > 0 ? addDaysYmd(startYmd, days - 1) : '');

// Course list loaded once per page
let ratesPromise = null;
export function useCourseDurations() {
  const [list, setList] = useState([]);
  useEffect(() => {
    let alive = true;
    if (!ratesPromise) ratesPromise = getCourseFeeRates().catch(() => { ratesPromise = null; return []; });
    ratesPromise.then((r) => { if (alive) setList(Array.isArray(r) ? r : []); });
    return () => { alive = false; };
  }, []);
  return list;
}

// Badge for a student's trainingStatus (set by the server on trainer student lists)
export const DEADLINE_STATUS = {
  overdue: { label: 'Overdue', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  behind: { label: 'Behind', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  due_soon: { label: 'Due soon', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  on_track: { label: 'On track', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  completed: { label: 'Completed', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  on_break: { label: 'On break', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
  not_started: { label: 'Not started', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
  no_deadline: { label: 'No course length', cls: 'bg-slate-50 text-slate-400 border-slate-200' }
};
export const fmtShortDate = (ymd) => (ymd ? new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
export function daysLeftText(n) {
  if (n === null || n === undefined) return '';
  if (n < 0) return `${-n} day${n === -1 ? '' : 's'} late`;
  if (n === 0) return 'due today';
  return `${n} day${n === 1 ? '' : 's'} left`;
}
