// Course Master rules, the same as the academy's Excel plan:
//   every session is written once; each course marks it Yes, one of the slots below, or blank
//   day number = running count of the "Yes" days of that course (slots run beside the batch, so they have no day)
//   "Fresher slot" sessions (anatomy) and "freshers only" sessions are left out of the experienced syllabus
// Kept in two places with the same content: client/src/utils and server/src/utils.
export const TRACK_OF = { Yes: 'day', 'CPC batch': 'cpc', 'Fresher slot': 'anatomy', 'CPT slot': 'cpt', 'After class': 'after' };
export const MARKS = Object.keys(TRACK_OF);
export const isRest = (s) => /^rest$/i.test(String(s?.subject || '').trim());

// Sessions of one syllabus, in order. plan: { column, fresher }
export function sessionsOfPlan(master, plan) {
  const col = (master.columns || []).indexOf(plan.column);
  if (col < 0) return [];
  return (master.sessions || []).map((s) => ({ ...s, mark: s.marks?.[col] || '' }))
    .filter((s) => s.mark && (plan.fresher || (s.mark !== 'Fresher slot' && !s.fresherOnly)));
}

// [{ track, days, skip }] → "Day 12", "Day 82–91", "A3", "C4", "With CPC batch", "After class".
// A list without any track (a syllabus made by hand) has no day numbers.
export function dayLabels(list) {
  if (!list.some((m) => m.track)) return list.map(() => '');
  let day = 0, anatomy = 0, cpt = 0;
  return list.map((m) => {
    if (m.track === 'cpc') return 'With CPC batch';
    if (m.track === 'after') return 'After class';
    if (m.track === 'anatomy') { anatomy += 1; return `A${anatomy}`; }
    if (m.track === 'cpt') { cpt += 1; return `C${cpt}`; }
    const from = day + (Number(m.skip) || 0) + 1;
    day = from + Math.max(1, Number(m.days) || 1) - 1;
    return day > from ? `Day ${from}\u2013${day}` : `Day ${from}`;
  });
}
export const planDays = (sessions) => dayLabels(sessions.map((s) => ({ track: TRACK_OF[s.mark], days: s.days })));

// ---- what a course syllabus keeps of a session ----
const TRACKS = Object.values(TRACK_OF);
export function moduleMeta(m = {}) {
  if (!TRACKS.includes(m.track)) return {};
  const n = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
  return { track: m.track, hours: n(m.hours, 24), days: Math.max(1, Math.round(n(m.days, 90))), skip: Math.round(n(m.skip, 90)) };
}
// module name (lower case) → { day, hours } for the screens
export function dayInfo(modules = []) {
  const labels = dayLabels(modules);
  return new Map(modules.map((m, i) => [String(m.name || '').trim().toLowerCase(), { day: labels[i], hours: Number(m.hours) || 0 }]));
}

// "Topics covered" as written in the sheet → separate topics of at most 160 letters
export function topicLines(text) {
  const out = [];
  const src = String(text || '').replace(/(^|[\s.])\d{1,2}\.\s+(?=[A-Z])/g, '$1\n');
  src.split(/\n|\u2022|;|\.\s*(?=[A-Z][a-z])/).map((t) => t.replace(/\s+/g, ' ').replace(/^[\s,.\-]+|[\s,.]+$/g, '')).filter(Boolean).forEach((t) => {
    if (t.length <= 160) { out.push(t); return; }
    let line = '';
    t.split(/,\s+/).forEach((part) => {
      const next = line ? `${line}, ${part}` : part;
      if (next.length > 150 && line) { out.push(line); line = part.replace(/^and\s+/i, ''); } else line = next;
    });
    if (line) out.push(line.slice(0, 160));
  });
  return out.map((t) => t.charAt(0).toUpperCase() + t.slice(1));
}

// The modules a course gets from the master. A rest day is not something to teach: it only moves the next day number.
export function modulesOfPlan(master, plan) {
  let skip = 0;
  const out = [];
  sessionsOfPlan(master, plan).forEach((s) => {
    const track = TRACK_OF[s.mark];
    if (isRest(s)) { if (track === 'day') skip += Math.max(1, s.days || 1); return; }
    out.push({ name: `${s.module} \u2013 ${s.subject}`, topics: topicLines(s.topics), track, hours: s.hours || 0, days: s.days || 1, skip: track === 'day' ? skip : 0 });
    if (track === 'day') skip = 0;
  });
  return out;
}
