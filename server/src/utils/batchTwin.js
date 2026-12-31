// One trainer takes one class at a time: a running batch with the same trainer, course, time and days is
// THE batch, whatever it is called. Every place that makes a batch asks here first, so that a student
// allocated under another batch name joins it instead of a second batch being made.
import { courseSyllabusKeys } from './courseSyllabusFor.js';

export const RUNNING_BATCH = ['Forming', 'Active'];
const keyOf = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// "02:00PM- 04:00PM", "2:00 PM – 4:00 PM", "2 pm to 4pm" → "840-960" (minutes); '' if unreadable
export function timeSlotKey(t) {
  const toks = [...String(t || '').toLowerCase().matchAll(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/g)].slice(0, 2);
  if (toks.length < 2) return '';
  const end = toks[1];
  const at = (tk, ap) => {
    let h = Number(tk[1]) % 12;
    if (ap === 'pm') h += 12;
    return h * 60 + Number(tk[2] || 0);
  };
  const endMin = at(end, end[3] || '');
  // Start without am/pm takes the end's ("2:00 – 4:00 PM"), unless that puts it after the end ("11 – 1 PM")
  let startMin = at(toks[0], toks[0][3] || end[3] || '');
  if (!toks[0][3] && startMin > endMin) startMin = at(toks[0], 'am');
  return `${startMin}-${endMin}`;
}

// "CPC" = "CPC – Certified Professional Coder"; never "CPC Fast Track"
export function sameCourse(a, b) {
  if (keyOf(a) === keyOf(b)) return true;
  const mine = new Set(courseSyllabusKeys(a));
  return courseSyllabusKeys(b).some((k) => mine.has(k));
}
const sameTime = (a, b) => (timeSlotKey(a) || keyOf(a) || 'flexible') === (timeSlotKey(b) || keyOf(b) || 'flexible');
// Only Saturday / Sunday = weekend; "Mon–Sat" is a weekday batch. '' = not known, fits both
const dayKind = (d) => {
  const t = String(d || '').toLowerCase();
  if (!t.trim()) return '';
  return /week\s*end/.test(t) || (/sat|sun/.test(t) && !/mon|tue|wed|thu|fri|week\s*day/.test(t)) ? 'weekend' : 'weekday';
};
const sameDays = (a, b) => !dayKind(a) || !dayKind(b) || dayKind(a) === dayKind(b);
const modeOf = (m) => (m === 'Classroom' ? 'Classroom' : 'Online');

// want: { course, time, days?, mode? } (mode left out = any). list = the trainer's batches
export const twinIn = (list, want) => list.find((b) => RUNNING_BATCH.includes(b.status || 'Active')
  && sameCourse(b.course, want.course) && sameTime(b.scheduledTime, want.time) && sameDays(b.days, want.days)
  && (!want.mode || modeOf(b.mode) === modeOf(want.mode))) || null;

// For the batch lists: the batches that repeat another one → Map(id → name of the one to keep).
// The one with more students is kept, else the older one. rows: { id, trainerId, name, students, createdAt, … }
export function repeatedBatches(rows) {
  const out = new Map();
  const kept = new Map(); // trainerId → rows
  [...rows].filter((r) => r.trainerId && timeSlotKey(r.scheduledTime) && RUNNING_BATCH.includes(r.status || 'Active'))
    .sort((a, b) => b.students - a.students || new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
    .forEach((r) => {
      const mine = kept.get(r.trainerId) || [];
      const first = twinIn(mine, { course: r.course, time: r.scheduledTime, days: r.days, mode: r.mode });
      if (first) out.set(r.id, first.name); else kept.set(r.trainerId, [...mine, r]);
    });
  return out;
}
