import { rosterDay, shiftStartMin } from './rosterDays.js';

// ---------------------------------------------------------------------------
// Part-time trainers teach a set number of hours a day (2 hrs, 4 hrs …), set on the
// Team Roster board: the "Duration" of the person, or a different one for one date.
// Used by the logout reminder, attendance and payroll (paid by the hour).
// ---------------------------------------------------------------------------
export const isPartTimeRole = (role) => /part.?time/i.test(String(role || ''));

// '2 hrs/day' → 120 · '1 hr 30 min' → 90 · '9–1' → 240 · '6:30-8 pm' → 90 · '9-10, 4-5' → 120
// null when it is not a duration ('General Shift', 'Week Off' …)
export function durationMinutes(text) {
  const t = String(text || '').toLowerCase();
  let total = 0;
  const ranges = /(\d{1,2})(?:[:.](\d{2}))?\s*(?:am|pm)?\s*(?:[–—-]|to)\s*(\d{1,2})(?:[:.](\d{2}))?(?!\d|\s*h)/g;
  for (const m of t.matchAll(ranges)) {
    const start = Number(m[1]) * 60 + Number(m[2] || 0), end = Number(m[3]) * 60 + Number(m[4] || 0);
    total += (end - start + 1440) % 720 || 720;
  }
  if (!total) {
    const h = t.match(/(\d+(?:\.\d+)?)\s*h/), m = t.match(/(\d+)\s*m/);
    total = Math.round(Number(h?.[1] || 0) * 60) + Number(m?.[1] || 0);
    if (!total && /^\s*\d{1,2}(\.\d+)?\s*$/.test(t)) total = Math.round(Number(t) * 60); // just "2"
  }
  return total > 0 && total <= 720 ? total : null;
}

// Hours planned for one date → { minutes (null = not set), startMin (null = no fixed start) }.
// The date's own roster timing first, then the person's Duration. A full-day timing
// (8 hrs or more, e.g. the board's default 10–7) is never a part-time plan.
export function partTimePlan(sched, date) {
  const day = sched ? rosterDay(sched, date) : null;
  for (const text of [day?.explicit && day.kind === 'work' ? day.timing : '', sched?.partTimeShift]) {
    const minutes = durationMinutes(text);
    if (minutes && minutes < 480) return { minutes, startMin: shiftStartMin(text) };
  }
  return { minutes: null, startMin: null };
}

export const hoursLabel = (min) => {
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h} hr${h === 1 ? '' : 's'}` : '', m ? `${m} mins` : ''].filter(Boolean).join(' ') || '0 hrs';
};
