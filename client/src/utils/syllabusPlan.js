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

// Totals of one syllabus. Two-a-day starts after the first 15 class days, as in the Timeline sheet.
export const SINGLE_DAYS = 15;
export function planTotals(sessions) {
  const n = (f) => sessions.filter(f).length;
  const exam = (s) => s.mark === 'Yes' && !s.hours; // revision, interview, practice and mock exams, rest, final
  const classes = sessions.filter((s) => !exam(s) && s.mark !== 'After class');
  const total = classes.length;
  return {
    total, hours: classes.reduce((t, s) => t + (s.hours || 0), 0),
    batch: n((s) => s.mark === 'Yes' && !exam(s)), cpc: n((s) => s.mark === 'CPC batch'), anatomy: n((s) => s.mark === 'Fresher slot'), cpt: n((s) => s.mark === 'CPT slot'),
    afterDays: sessions.filter(exam).reduce((t, s) => t + (s.days || 1), 0),
    twoADay: total <= SINGLE_DAYS ? total : SINGLE_DAYS + Math.ceil((total - SINGLE_DAYS) / 2)
  };
}
export const defaultPlans = (master) => (master.columns || []).flatMap((column, i) => {
  const split = (master.sessions || []).some((s) => s.marks?.[i] === 'Fresher slot' || (s.fresherOnly && s.marks?.[i]));
  return (split ? [false, true] : [true]).map((fresher) => ({ column, fresher, courses: [] }));
});
// Saved course choices stay; a new column gets its syllabuses, a removed one loses them
export const matchPlans = (master, plans = []) => defaultPlans(master).map((p) => ({ ...p, courses: plans.find((x) => x.column === p.column && x.fresher === p.fresher)?.courses || [] }));
export const planLabel = (master, plan) => (matchPlans(master).filter((p) => p.column === plan.column).length > 1 ? `${plan.column} \u00b7 ${plan.fresher ? 'Fresher (with anatomy)' : 'Experienced (no anatomy)'}` : plan.column);

// ---- Excel → master ----
const low = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const text = (v, max) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const heading = (v) => low(v).replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(And|Of|The|For)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
const markOf = (v) => (low(v) === 'y' ? 'Yes' : MARKS.find((m) => low(m) === low(v)) || '');
export const sameSession = (a, b) => low(a.module) === low(b.module) && low(a.subject) === low(b.subject);

// sheets: [{ name, grid }] from readSheetFile → { columns, sessions, warnings }
export function masterFromSheets(sheets) {
  let found = null;
  for (const sh of sheets) {
    const at = sh.grid.slice(0, 30).findIndex((r) => r.some((c) => low(c) === 'module') && r.some((c) => /^(subject|session)$/.test(low(c))));
    if (at >= 0) { found = { ...sh, at }; break; }
  }
  if (!found) throw new Error('No master list found. One sheet needs a heading row with "Module", "Subject", "Topics covered", "Time" and one column for each course.');
  const head = Array.from(found.grid[found.at], (c) => text(c, 60));
  const col = (rx) => head.findIndex((h) => rx.test(low(h)));
  const at = { module: col(/^module$/), subject: col(/^(subject|session)$/), topics: col(/^topics?\b/), time: col(/^(time|hours|duration)$/), type: col(/^session type$/), ppt: col(/^ppt for/), no: col(/^(s\.? ?no\.?|no\.?|#)$/) };
  const body = found.grid.slice(found.at + 1).map((r, i) => ({ r: r || [], row: found.at + i + 2 }));
  // Course columns: next to a "<course> day" column, or holding only Yes / slot words
  const used = new Set(Object.values(at));
  const isRow = ({ r }) => text(r[at.module], 60) && text(r[at.subject], 200);
  const courseCols = head.map((h, i) => i).filter((i) => {
    if (!head[i] || used.has(i)) return false;
    if (head.some((h) => low(h) === `${low(head[i])} day`)) return true;
    const vals = body.filter(isRow).map(({ r }) => low(r[i])).filter(Boolean);
    return vals.includes('yes') && vals.every((v) => v === 'no' || markOf(v));
  });
  if (!courseCols.length) throw new Error('No course columns found. Add one column for each course (for example CCS, CIC, IP-DRG) and write Yes in the sessions it needs.');
  const columns = courseCols.map((i) => head[i]);
  const warnings = [];
  const sessions = [];
  body.filter(isRow).forEach(({ r, row }) => {
    const s = {
      module: text(r[at.module], 45), subject: text(r[at.subject], 110), topics: at.topics < 0 ? '' : text(r[at.topics], 2000),
      hours: at.time < 0 ? 2 : Number((String(r[at.time] ?? '').match(/\d+(\.\d+)?/) || [])[0]) || 0,
      kind: at.type < 0 ? '' : text(r[at.type], 40), ppt: at.ppt >= 0 && /^https:\/\//i.test(text(r[at.ppt], 500)) ? text(r[at.ppt], 500) : '', days: 1, fresherOnly: false,
      marks: courseCols.map((i) => {
        const v = text(r[i], 40);
        const m = markOf(v);
        if (v && !m && !/^(no|-)$/i.test(v)) warnings.push(`Row ${row}, ${head[i]}: "${v}" is not Yes or a known slot, so it was left blank.`);
        return m;
      })
    };
    // The sheet's own rule: medical terminology with the CPC batch is for freshers only
    s.fresherOnly = /^medical terminology/i.test(s.subject) && s.marks.includes('CPC batch');
    if (sessions.some((x) => sameSession(x, s))) warnings.push(`Row ${row}: "${s.subject}" is there twice in ${s.module}. The second one was left out.`);
    else sessions.push(s);
  });
  if (!sessions.length) throw new Error('The master sheet has no sessions.');

  // Career development, revision, practice and mock exams, final: they are only in the course's own sheet, after the last class day
  columns.forEach((name, ci) => {
    const sh = sheets.find((x) => x !== found && low(x.name) === low(name) && x.name !== found.name);
    if (!sh) return;
    const hAt = sh.grid.findIndex((r) => r.some((c) => low(c) === 'day') && r.some((c) => low(c) === 'subject'));
    if (hAt < 0) return;
    const h = Array.from(sh.grid[hAt], low);
    const dCol = h.indexOf('day'), sCol = h.indexOf('subject');
    const classDays = sessions.filter((s) => s.marks[ci] === 'Yes' && s.hours).length;
    const extra = [];
    let block = '';
    sh.grid.slice(hAt + 1).forEach((r) => {
      const filled = (r || []).map((c) => text(c, 200)).filter(Boolean);
      if (!filled.length) return;
      if (filled.length === 1) { if (filled[0] === filled[0].toUpperCase()) block = heading(filled[0]); return; }
      const subject = text(r[sCol], 110), d = text(r[dCol], 20);
      const day = Number((d.match(/^day\s*(\d+)$/i) || [])[1]);
      if (subject && day > classDays) extra.push({ module: block.slice(0, 45) || 'After the sessions', subject, day, mark: 'Yes' });
      else if (subject && /^\d+$/.test(d) && /career/i.test(block)) extra.push({ module: block.slice(0, 45), subject, day: 0, mark: 'After class' });
    });
    const dated = extra.filter((x) => x.day);
    dated.forEach((x, i) => { x.days = Math.max(1, (dated[i + 1]?.day || x.day + 1) - x.day); });
    let prev = -1;
    extra.forEach((x) => {
      let i = sessions.findIndex((s) => sameSession(s, x) && !s.hours);
      if (i < 0) {
        // after this course's previous item, but inside its own block when another course already has that block
        const own = sessions.findIndex((s) => low(s.module) === low(x.module));
        i = prev < 0 ? (own < 0 ? sessions.length : own) : Math.max(prev + 1, own);
        sessions.splice(i, 0, { module: x.module, subject: x.subject, topics: '', hours: 0, kind: '', ppt: '', days: x.days || 1, fresherOnly: false, marks: columns.map(() => '') });
      }
      sessions[i].marks[ci] = x.mark;
      prev = i;
    });
  });
  return { columns, sessions, warnings, sheet: found.name };
}
