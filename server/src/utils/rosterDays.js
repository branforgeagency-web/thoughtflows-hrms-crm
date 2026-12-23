import TeamMember, { teamDataVersion } from '../models/TeamMember.js';

// ---------------------------------------------------------------------------
// Roster (Team Roster board / My Schedule) helpers shared by HR attendance, the
// staff desk / payroll attendance and leave marking.
//
// A roster day is stored like the board builds it:
//   { dayKey, dayName, dayNum, dateStr, fullDate, dayOfWeek, type, timing, isOff }
// timing 'Week Off' = week off, 'On Leave' = leave (leaveType says which kind).
// ---------------------------------------------------------------------------
const DAY_KEYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactName = (n) => new RegExp(`^\\s*${escapeRx(String(n).trim())}\\s*$`, 'i');
export const rosterNameKey = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const isWeekOffType = (t) => /week\s*-?\s*off/i.test(String(t || ''));
const OFF_RX = /week\s*off|on leave/i;

const dayKeyOf = (fullDate) => DAY_KEYS[new Date(`${fullDate}T00:00:00Z`).getUTCDay()];

// What a roster day entry means: 'Week Off' | 'On Leave' | 'work' ('' = no entry)
const kindOf = (d) => {
  if (!d) return '';
  if (d.timing === 'On Leave') return 'On Leave';
  if (d.timing === 'Week Off' || d.type === 'off' || d.isOff) return 'Week Off';
  return 'work';
};
// The saved week is also the pattern for months without a plan. A leave marked on one of
// its dates belongs to that date only, so the pattern uses the shift the day had before.
const asPattern = (w) => {
  if (!w || (w.timing !== 'On Leave' && !w.prevTiming)) return w;
  if (!w.prevTiming) return undefined;
  const { prevTiming, leaveType: _lt, ...rest } = w;
  const off = isWeekOffType(prevTiming);
  return { ...rest, timing: prevTiming, type: off ? 'off' : 'work', isOff: off };
};
const weeklyFor = (sched, dayKey) => asPattern((Array.isArray(sched?.weeklySchedule) ? sched.weeklySchedule : [])
  .find((w) => String(w?.dayKey || w?.day || w?.dayName || '').trim().slice(0, 3).toUpperCase() === dayKey));

// The roster for one date — same reading as the roster board: the month-wise plan
// for that date, then the weekly plan (by date, else weekday).
// → { kind: 'Week Off' | 'On Leave' | 'work', explicit, leaveType }
// explicit = false when nothing is set for that person/day (the board then shows its
// default: Sunday week off).
export function rosterDay(sched, fullDate) {
  if (!sched || !isDate(fullDate)) return { kind: '', explicit: false, leaveType: '' };
  const dayKey = dayKeyOf(fullDate);
  const month = sched.monthlySchedule?.[fullDate.slice(0, 7)];
  if (Array.isArray(month)) {
    const hit = month.find((d) => d?.fullDate === fullDate);
    const kind = kindOf(hit);
    if (kind) return { kind, explicit: true, leaveType: hit.leaveType || '', timing: hit.timing || '' };
  }
  if (Array.isArray(sched.weeklySchedule) && sched.weeklySchedule.length) {
    const hit = sched.weeklySchedule.find((d) => d?.fullDate === fullDate) || weeklyFor(sched, dayKey);
    const kind = kindOf(hit);
    if (kind) return { kind, explicit: true, leaveType: hit.leaveType || '', timing: hit.timing || '' };
  }
  return { kind: dayKey === 'SUN' ? 'Week Off' : 'work', explicit: false, leaveType: '', timing: '' };
}

// Every roster record, merged per person (any department, newest edit first):
// per month the newest non-empty month plan, and the newest non-empty weekly plan.
// keyFn lets callers use their own name normalisation. Only the months of from..to
// are read (each record holds every month ever planned, which is slow to download),
// and the result is reused for up to 30 s, or until a roster record changes here.
const ROSTER_TTL_MS = 30 * 1000;
const rosterCache = new Map(); // 'YYYY-MM,…' → { at, version, docs: Promise }
function rosterDocs(from, to) {
  const months = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  for (let i = 0; i < 24; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > to.slice(0, 7)) break;
    months.push(k);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  const key = months.join(',');
  const hit = rosterCache.get(key);
  if (hit && hit.version === teamDataVersion() && Date.now() - hit.at < ROSTER_TTL_MS) return hit.docs;
  const docs = TeamMember.find({}).select(['name', 'role', 'shift', 'weeklySchedule', 'updatedAt', ...months.map((k) => `monthlySchedule.${k}`)].join(' ')).lean()
    .then((list) => list.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)));
  if (rosterCache.size > 20) rosterCache.clear();
  const entry = { at: Date.now(), version: teamDataVersion(), docs };
  rosterCache.set(key, entry);
  docs.catch(() => { if (rosterCache.get(key) === entry) rosterCache.delete(key); });
  return docs;
}
export async function loadRosterSchedules(keyFn, from, to = from) {
  const docs = await rosterDocs(from, to);
  const out = new Map();
  for (const d of docs) {
    const key = keyFn(d.name);
    if (!key) continue;
    const cur = out.get(key) || { weeklySchedule: null, monthlySchedule: {} };
    if (!cur.weeklySchedule && Array.isArray(d.weeklySchedule) && d.weeklySchedule.length) cur.weeklySchedule = d.weeklySchedule;
    // Part-time trainers: hours a day set as their Duration (utils/partTime.js)
    if (!cur.partTimeShift && d.shift && /part.?time/i.test(d.role || '')) cur.partTimeShift = d.shift;
    if (d.monthlySchedule && typeof d.monthlySchedule === 'object') {
      for (const [mk, days] of Object.entries(d.monthlySchedule)) {
        if (!cur.monthlySchedule[mk] && Array.isArray(days) && days.length) cur.monthlySchedule[mk] = days;
      }
    }
    out.set(key, cur);
  }
  return out;
}

// ---- writing leave / week off onto the roster ----
const defaultDay = (fullDate) => {
  const d = new Date(`${fullDate}T00:00:00Z`);
  const dayOfWeek = d.getUTCDay();
  const dayKey = DAY_KEYS[dayOfWeek];
  const off = dayKey === 'SUN';
  return {
    dayKey, dayName: DAY_NAMES[dayOfWeek], dayNum: d.getUTCDate(),
    dateStr: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`, fullDate, dayOfWeek,
    type: off ? 'off' : 'work', timing: off ? 'Week Off' : '10–7', isOff: off
  };
};
// Normal working shift for that date: the weekly plan's shift for the weekday, else the default
const workTiming = (doc, fullDate) => {
  const base = defaultDay(fullDate);
  const w = weeklyFor(doc, base.dayKey);
  if (w && w.timing && !OFF_RX.test(w.timing) && w.type !== 'off' && !w.isOff) return w.timing;
  return base.isOff ? '10–7' : base.timing;
};
// Whole month as the board builds it: weekly plan projected on the default month
const monthDays = (doc, monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  const days = [];
  for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d++) {
    const base = defaultDay(`${monthKey}-${String(d).padStart(2, '0')}`);
    const w = weeklyFor(doc, base.dayKey);
    if (w) {
      const off = w.timing === 'Week Off' || w.timing === 'On Leave' || w.type === 'off' || Boolean(w.isOff);
      days.push({ ...base, timing: w.timing || base.timing, type: off ? 'off' : 'work', isOff: off });
    } else days.push(base);
  }
  return days;
};
// Set one day to `kind` ('Week Off' | 'On Leave' | null = back to work). Marking a
// working day off remembers its shift (prevTiming) so clearing it gives that shift back.
const applyKind = (cur, kind, leaveType, fallbackTiming) => {
  const wasWork = cur && cur.timing && !OFF_RX.test(cur.timing) && cur.type !== 'off' && !cur.isOff;
  const { prevTiming, leaveType: _lt, ...rest } = cur || {};
  // Clearing: only a day that is off because of leave (or a week off that leave / the
  // attendance desk set, which remembers the shift) goes back to work
  if (!kind && !(cur?.timing === 'On Leave' || (prevTiming && (cur?.isOff || cur?.type === 'off' || cur?.timing === 'Week Off')))) return cur;
  if (kind) {
    return {
      ...rest, timing: kind, type: 'off', isOff: true,
      ...(kind === 'On Leave' && leaveType ? { leaveType: String(leaveType).slice(0, 60) } : {}),
      // A week off covered by leave is remembered too, so it comes back as a week off
      ...(wasWork ? { prevTiming: cur.timing }
        : prevTiming ? { prevTiming }
          : kind === 'On Leave' && kindOf(cur) === 'Week Off' ? { prevTiming: 'Week Off' } : {})
    };
  }
  const timing = prevTiming || fallbackTiming;
  const off = isWeekOffType(timing);
  return { ...rest, timing, type: off ? 'off' : 'work', isOff: off };
};

// Put leave / week off on (or take it off) every roster record of this person for
// each date from..to (max 400 days, for long breaks). Clearing only touches days that are off because
// of leave / week off set here or on the board.
export async function setRosterDays(name, from, to, kind, leaveType = '') {
  if (!name || !isDate(from) || !isDate(to) || to < from) return 0;
  const dates = [];
  for (let d = new Date(`${from}T00:00:00Z`), i = 0; i < 400; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const k = d.toISOString().slice(0, 10);
    if (k > to) break;
    dates.push(k);
  }
  const docs = await TeamMember.find({ name: exactName(name) });
  for (const doc of docs) {
    const monthly = (doc.monthlySchedule && typeof doc.monthlySchedule === 'object') ? { ...doc.monthlySchedule } : {};
    for (const fullDate of dates) {
      const mk = fullDate.slice(0, 7);
      const days = Array.isArray(monthly[mk]) && monthly[mk].length ? monthly[mk].map((x) => ({ ...x })) : monthDays(doc, mk);
      const i = days.findIndex((x) => x?.fullDate === fullDate);
      // Day missing from a saved month plan → that weekday's day from the weekly plan
      const cur = i >= 0 ? days[i] : (monthDays(doc, mk).find((x) => x.fullDate === fullDate) || defaultDay(fullDate));
      const next = applyKind(cur, kind, leaveType, workTiming(doc, fullDate));
      if (i >= 0) days[i] = next; else days.push(next);
      monthly[mk] = days.sort((a, b) => String(a.fullDate).localeCompare(String(b.fullDate)));
    }
    doc.monthlySchedule = monthly;
    doc.markModified('monthlySchedule');
    if (Array.isArray(doc.weeklySchedule)) {
      doc.weeklySchedule = doc.weeklySchedule.map((w) => (w?.fullDate && dates.includes(w.fullDate)
        ? applyKind(w, kind, leaveType, workTiming(doc, w.fullDate))
        : w));
      doc.markModified('weeklySchedule');
    }
    await doc.save();
  }
  return docs.length;
}

// Long Break: a leave of weeks or months with a start and end date (e.g. 10 Dec to 20 Feb).
// Unpaid like any leave that is not medical.
export const LONG_BREAK = 'Long Break';
export const isLongBreak = (t) => /long\s*break/i.test(String(t || ''));
// A person's long breaks, read from their month rosters → [{ from, to }]
export function longBreakRanges(monthlySchedule) {
  const dates = Object.values(monthlySchedule && typeof monthlySchedule === 'object' ? monthlySchedule : {})
    .flatMap((days) => (Array.isArray(days) ? days : []))
    .filter((d) => d?.timing === 'On Leave' && isLongBreak(d.leaveType) && isDate(d.fullDate)).map((d) => d.fullDate);
  const out = [];
  for (const d of [...new Set(dates)].sort()) {
    const last = out[out.length - 1];
    if (last && (new Date(d) - new Date(last.to)) === 864e5) last.to = d; else out.push({ from: d, to: d });
  }
  return out;
}

// Roster kind for a leave type: Week Off, or On Leave for every other leave
export const rosterKindForLeave = (leaveType) => (isWeekOffType(leaveType) ? 'Week Off' : 'On Leave');

// Start of a roster shift in minutes from midnight: '8–5' → 480, '8:30–5:30' → 510,
// '9:30–6:30' → 570, '10–7' → 600. Shifts start in the morning (before noon); a start
// hour below 7 is read as PM (e.g. an old '1–10'). null when the timing is not a shift.
export function shiftStartMin(timing) {
  const m = String(timing || '').trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*[–-]/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (/pm/i.test(m[3] || '') && h < 12) h += 12;
  else if (!m[3] && h < 7) h += 12;
  return h * 60 + min;
}
