// Course deadlines — every course has its own length in the course list
// (CPC 45 Days, ED 20 Days, AMCT Intermediate 3 Months …). One place turns that
// into days and works out each student's training deadline:
//   deadline = trainer allocation date + course days
// Used by: batch end dates, student lists, syllabus pace, the trainer Home and
// the daily deadline alerts.
import CourseFeeRate from '../models/CourseFeeRate.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';

const IST = 330 * 60000;
export const istDate = (d = new Date()) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);
export const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
export const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
export const ymdOf = (v) => {
  if (!v) return '';
  if (isYmd(v)) return v;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? '' : istDate(t);
};
const lc = (v) => String(v || '').toLowerCase().trim();

// '45 Days' → 45 · '3 Months' → 90 · '2 weeks' → 14 · '20-25 days' / '25 to 30 days' → the longer one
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

// Course list = saved fee rates (editable) over the built-in defaults; cached 5 min
let cache = { at: 0, list: null };
export async function loadCourseDurations() {
  if (cache.list && Date.now() - cache.at < 5 * 60000) return cache.list;
  const saved = await CourseFeeRate.find().select('code name duration').lean().catch(() => []);
  const byCode = new Map();
  [...DEFAULT_COURSE_FEE_RATES, ...saved].forEach((r) => {
    const days = parseDurationDays(r.duration);
    if (r.code) byCode.set(lc(r.code), { code: r.code, name: r.name || r.code, duration: r.duration || '', days });
  });
  cache = { at: Date.now(), list: [...byCode.values()] };
  return cache.list;
}
export const clearCourseDurationCache = () => { cache = { at: 0, list: null }; };

// Days for a course name/code as students and batches store it (0 = unknown)
export function courseDaysFrom(list, course) {
  const c = lc(course);
  if (!c) return 0;
  const hit = list.find((r) => lc(r.code) === c || lc(r.name) === c)
    || list.find((r) => lc(r.name).startsWith(`${c} `) || lc(r.code).startsWith(`${c} `))
    || list.find((r) => c.startsWith(`${lc(r.code)} `) || c.startsWith(`${lc(r.name)} `))
    || list.find((r) => lc(r.name).includes(c));
  return hit?.days || 0;
}
export async function courseDaysFor(course) { return courseDaysFrom(await loadCourseDurations(), course); }

// Batch end date = start + course days (inclusive, so a 45-day course ends on day 45)
export function batchEndFor(startYmd, days) {
  return isYmd(startYmd) && days > 0 ? addDays(startYmd, days - 1) : '';
}

// "Due soon" window: 15% of the course, at least 2 days, at most 7
export const dueSoonDays = (days) => Math.min(7, Math.max(2, Math.round((days || 0) * 0.15)));

// One student's deadline and where they stand.
// status: completed · on_break · not_started · overdue · behind · due_soon · on_track · no_deadline
export function studentDeadline(s, days, today = istDate(), now = Date.now()) {
  const start = ymdOf(s.allocatedTrainerAt) || ymdOf(s.handedOverAt) || ymdOf(s.batchDate) || '';
  const deadline = start && days > 0 ? addDays(start, days - 1) : ''; // day 1 = allocation day
  const progress = s.syllabusCompleted ? 100 : Math.max(0, Math.min(100, Number(s.syllabusProgressPct) || 0));
  const completed = Boolean(s.syllabusCompleted);
  const onBreak = s.breakStatus === 'approved' || s.statusGroup === 'on_hold';
  let expected = null;
  if (start && deadline) {
    const total = new Date(`${deadline}T00:00:00+05:30`) - new Date(`${start}T00:00:00+05:30`);
    expected = Math.round(Math.max(0, Math.min(100, ((now - new Date(`${start}T00:00:00+05:30`)) / total) * 100)));
  }
  const daysLeft = deadline ? daysBetween(today, deadline) : null;
  let status = 'on_track';
  if (completed) status = 'completed';
  else if (onBreak) status = 'on_break';
  else if (!deadline) status = days > 0 ? 'not_started' : 'no_deadline';
  else if (start > today) status = 'not_started';
  else if (daysLeft < 0) status = 'overdue';
  else if (expected !== null && progress < expected - 20) status = 'behind';
  else if (daysLeft <= dueSoonDays(days)) status = 'due_soon';
  return { courseDays: days || 0, start, deadline, daysLeft, progress, expected, status, completed, onBreak };
}

// Adds trainingDeadline fields to a list of plain student objects
export async function withDeadlines(list) {
  const durations = await loadCourseDurations();
  const today = istDate();
  const now = Date.now();
  return list.map((s) => {
    const d = studentDeadline(s, courseDaysFrom(durations, s.course), today, now);
    return {
      ...s,
      courseDays: d.courseDays,
      trainingStart: d.start,
      trainingDeadline: d.deadline,
      trainingDaysLeft: d.daysLeft,
      trainingExpectedPct: d.expected,
      trainingStatus: d.status
    };
  });
}
