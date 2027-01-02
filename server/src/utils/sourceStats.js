import crypto from 'crypto';
import mongoose from 'mongoose';
import Student from '../models/Student.js';
import StudentLead from '../models/StudentLead.js';
import { canonicalLeadSource } from '../constants/leadSourceCanon.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';
import { brandforgeConfigured, getSourceStatsState, pushSourceStatsMonth, finishSourceStats } from './brandforgeClient.js';

// ============================================================================
// ENQUIRIES & ADMISSIONS BY SOURCE → BrandForge HRMS ("TF Enquiry Sources" page).
//
// COUNTS ONLY leave this server: day, source, branch, course, enquiries, admissions. No name,
// phone, email or record id is sent. The source is always one of the 33 on the Add Enquiry form:
// misspellings are put right, and a text that fits none of them is "Not Mentioned". A course text
// used by REPEATED or more records is sent as written, a rarer one as "Course typed by hand (rare)".
//
// Every 5 minutes the counts are worked out again if anything changed, and only the months that
// differ from BrandForge's copy are sent, so a failed send or an emptied copy repairs itself.
//
//   Enquiry     counted in its enquiry month (as on the HR dashboards), on its enquiry date when
//               that is known, else the day it was added, else the 1st of that month.
//   Admission   a student, on registeredAt → admissionDate → createdAt (as in the Leadership Hub).
// ============================================================================

const IST = 'Asia/Kolkata';
const EVERY_MS = 5 * 60000;
const FULL_MS = 60 * 60000;
export const NOT_MENTIONED = 'Not mentioned';
export const NO_SOURCE = 'Not Mentioned'; // #33 on the form
export const OTHER_COURSE = 'Course typed by hand (rare)';
export const OTHER_BRANCH = 'Branch not recognised';
const REPEATED = 5;

// KEEP IN SYNC with client/src/constants/leadSources.js (ALL_LEAD_SOURCES)
export const SOURCES = new Set([
  'Google Calls / GMB', 'Direct Call', 'Referral', 'Justdial', 'WhatsApp — Direct from Student', 'Direct Walk-in',
  'Instagram Chatting', 'Old SMO Follow-up', 'LinkedIn Chatting', 'Website Enquiry Form', 'Workshop', 'Old Student (Repeat)',
  'LinkedIn Direct Call', 'Facebook Chatting', 'Email Enquiry', 'Instagram Direct Call', 'Facebook Direct Call', 'YouTube DM',
  'Corporate Referrals', 'College Bulk Demo', 'Facebook Job Post', 'FB Messenger', 'FB Comments', 'Instagram Comments',
  'LinkedIn Comments', 'YouTube Comments', 'Google My Business', 'Telegram', 'Webinars', 'Job Portals (Naukri)',
  'Consulting Firms', 'Ads', 'Pre-COVID Old Follow-up', NO_SOURCE
]);
// Misspellings found in the branch MIS sheets
const SPELLING = [
  [/\bref+[aeiou]*r+[aeiou]*l+\w*/g, 'referral'],
  [/\bw(h)?ats?\s*[au]p+s?\b/g, 'whatsapp'],
  [/\bjust?\s*da?i+a?l\b|\bjustail\b/g, 'justdial'],
  [/\bin[sa]{2}t?[ag]*ram\b/g, 'instagram'],
  [/\bg[o0]{2,}gle\b/g, 'google'],
  [/\bwebside\b/g, 'website'],
  [/\bwa[il]k\s*-?\s*i[mn]\b/g, 'walkin'],
  [/\bwork\s+shop\b/g, 'workshop']
];
// Other wordings of a source on the form
const ALSO = [
  [/^campus\s*[—-]|\b(college|colleges|clg)\b/, 'College Bulk Demo'],
  [/direct call.*smo/, 'Direct Call'],
  [/existing\s*stu|word of mouth/, 'Referral'], // the form marks Referral as "Existing student"
  [/^old\s*stu|^course store/, 'Old Student (Repeat)'],
  [/^old\s*(candidate|enquir|fol+ow?\s*-?\s*up)/, 'Old SMO Follow-up'],
  [/^mail$/, 'Email Enquiry']
];
// A record with only the form's tag and no source name
const BADGES = { 'SMO TEAM': 'Direct Call', BRANCH: 'Direct Walk-in', RECYCLE: 'Old SMO Follow-up', 'DM TEAM': 'Website Enquiry Form', 'COLLEGE VISIT': 'Workshop', REPEAT: 'Old Student (Repeat)', 'JOB BOARD': 'Job Portals (Naukri)', DORMANT: 'Pre-COVID Old Follow-up', EVENT: 'Webinars' };
// "Call Allocate", "Self Registration", "Direct Admission", sheet imports and campaign names do not
// say where the person came from, so they are Not Mentioned like any other unknown text.
export function sourceLabel(raw) {
  let v = String(raw || '').replace(/\s+/g, ' ').trim();
  if (BADGES[v]) return BADGES[v];
  v = v.toLowerCase();
  SPELLING.forEach(([rx, to]) => { v = v.replace(rx, to); });
  const campus = ALSO[0][0].test(v) && !/workshop|work shop/.test(v);
  const known = campus ? ALSO[0][1] : canonicalLeadSource(v);
  if (SOURCES.has(known)) return known;
  return ALSO.find(([rx]) => rx.test(v))?.[1] || NO_SOURCE;
}
// Sent as written only when many records share it and it holds no phone number or email
const keepTyped = (typed, n) => n >= REPEATED && typed.length <= 60 && !/@|(\d[\s-]*){6}/.test(typed);
// rows → value → label, for a field that people can type anything into
function labelsFor(rows, field, read, rare) {
  const seen = new Map();
  rows.forEach((r) => { const k = String(r[field] || ''); if (!seen.has(k)) seen.set(k, { ...read(k), n: 0 }); seen.get(k).n += r.n || 1; });
  const uses = new Map();
  seen.forEach((x) => { if (x.typed) uses.set(x.typed, (uses.get(x.typed) || 0) + x.n); });
  return (v) => { const x = seen.get(String(v || '')); return x.name || (keepTyped(x.typed, uses.get(x.typed)) ? x.typed : rare); };
}

// Course families; the one written first wins ("AMCT / CPC" → AMCT). Any other course on the
// rate card ("E/M", "HCC") keeps its own code.
const COURSES = ['AMCT', 'CPC', 'CIC', 'CCS', 'COC', 'CPMA', 'CIRCC', 'CRC', 'CPB', 'CGSC', 'IP-DRG', 'IR-DRG', 'Surgery'];
const COURSE_RX = COURSES.map((c) => [c, new RegExp(`(^|[^a-z])${c.toLowerCase().replace('-', '[\\s-]*')}([^a-z]|$)`)]);
const compact = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const RATE_CARD = new Map(DEFAULT_COURSE_FEE_RATES.flatMap((c) => [[compact(c.name), c.code], [compact(c.code), c.code]]));
function readCourse(raw) {
  const v = String(raw || '').toLowerCase();
  if (!/[a-z]/.test(v) || /^\s*(not\s*(mentioned|set|decided)|n\/?a|none|nil)\s*$/.test(v)) return { name: NOT_MENTIONED };
  const hits = COURSE_RX.map(([name, rx]) => [name, v.search(rx)]).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]);
  const name = hits[0]?.[0] || RATE_CARD.get(compact(raw));
  return name ? { name } : { typed: String(raw).replace(/\s+/g, ' ').trim().toUpperCase() };
}

const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const isMonth = (v) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
export function enquiryDay({ date, month, added }, today) {
  const d = String(date || '').slice(0, 10);
  const day = isDay(d) && d >= '2000-01-01' && d <= today ? d : '';
  const m = isMonth(String(month || '')) && month <= today.slice(0, 7) ? month : (day || added || '').slice(0, 7);
  if (!m) return '';
  if (day.startsWith(m)) return day;
  return added?.startsWith(m) ? added : `${m}-01`;
}

// enquiries: [{ date, month, added, branch, course, source, n }] ; admissions: [{ day, branch, course, source }]
// → Map "YYYY-MM" → { hash, rows: [{ day, source, branch, course, enquiries, admissions }] }
export function buildMonths({ enquiries, admissions, branchName, today }) {
  const memo = new Map();
  const branchOf = (v) => {
    const k = String(v || '').trim();
    if (!memo.has(k)) memo.set(k, branchName(k) || (!/[a-z]/i.test(k) || /^(not\s*mentioned|n\/?a|none|nil)$/i.test(k) ? NOT_MENTIONED : OTHER_BRANCH));
    return memo.get(k);
  };
  const every = [...enquiries, ...admissions];
  const courseOf = labelsFor(every, 'course', readCourse, OTHER_COURSE);
  const cells = new Map();
  const add = (day, r, field, n) => {
    if (!day) return;
    const row = { day, source: sourceLabel(r.source), branch: branchOf(r.branch), course: courseOf(r.course) };
    const key = Object.values(row).join('|');
    if (!cells.has(key)) cells.set(key, { ...row, enquiries: 0, admissions: 0 });
    cells.get(key)[field] += n;
  };
  enquiries.forEach((r) => add(enquiryDay(r, today), r, 'enquiries', r.n));
  admissions.forEach((r) => add(r.day, r, 'admissions', 1));
  const months = new Map();
  [...cells.keys()].sort().forEach((k) => {
    const row = cells.get(k);
    const m = row.day.slice(0, 7);
    if (!months.has(m)) months.set(m, { rows: [] });
    months.get(m).rows.push(row);
  });
  months.forEach((m) => { m.hash = crypto.createHash('sha1').update(JSON.stringify(m.rows)).digest('hex'); });
  return months;
}

// ---- reading the records ---------------------------------------------------------
const leadGroups = () => StudentLead.aggregate([
  { $group: {
    _id: {
      date: '$enquiryDate', month: '$enquiryMonth', added: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: IST } },
      branch: '$branch', course: '$course', source: { $cond: [{ $in: [{ $ifNull: ['$sourceName', ''] }, ['', null]] }, '$sourceBadge', '$sourceName'] }
    },
    n: { $sum: 1 }
  } }
]).allowDiskUse(true);

// Student records are large: read once, then only what changed (and the ids, to drop deleted ones)
const FIELDS = 'branch leadBranch location course source leadId registeredAt admissionDate createdAt';
let held = null;
async function studentRows() {
  const at = Date.now();
  if (!held || at - held.fullAt > FULL_MS) {
    const rows = await Student.find({}).select(FIELDS).lean();
    held = { byId: new Map(rows.map((r) => [String(r._id), r])), at, fullAt: at };
  } else {
    const [changed, ids] = await Promise.all([
      Student.find({ updatedAt: { $gte: new Date(held.at - 60000) } }).select(FIELDS).lean(),
      Student.find({}).select('_id').hint({ _id: 1 }).lean()
    ]);
    changed.forEach((r) => held.byId.set(String(r._id), r));
    const live = new Set(ids.map((r) => String(r._id)));
    held.byId.forEach((_, k) => { if (!live.has(k)) held.byId.delete(k); });
    held.at = at;
  }
  return [...held.byId.values()];
}

// "WALK-IN" (in capitals) is what a student record gets when nobody chose a source,
// so the source on the enquiry behind it is used when there is one.
async function leadSourcesFor(students) {
  const ids = students.filter((s) => (!s.source || s.source === 'WALK-IN') && mongoose.isValidObjectId(s.leadId)).map((s) => s.leadId);
  if (!ids.length) return new Map();
  const leads = await StudentLead.find({ _id: { $in: ids } }).select('sourceName sourceBadge').lean();
  return new Map(leads.map((l) => [String(l._id), l.sourceName || l.sourceBadge || '']));
}

export function startSourceStatsSync(d) {
  let busy = false;
  let lastError = '';
  async function run() {
    if (busy || !brandforgeConfigured() || mongoose.connection.readyState !== 1) return;
    busy = true;
    try {
      const today = d.todayStr();
      const [groups, students, branches] = await Promise.all([leadGroups(), studentRows(), d.branchList()]);
      const fromLead = await leadSourcesFor(students);
      const months = buildMonths({
        today,
        enquiries: groups.map(({ _id, n }) => ({ ..._id, n })),
        admissions: students.map((s) => ({
          day: d.dayKeyIst(s.registeredAt || s.admissionDate || s.createdAt), branch: d.studentBranchText(s), course: s.course,
          source: fromLead.get(String(s.leadId || '')) || s.source
        })),
        branchName: (v) => d.matchBranch(v, branches)?.name || ''
      });
      if (!months.size) return;
      const { months: there = {} } = await getSourceStatsState();
      for (const [month, { hash, rows }] of months) {
        if (there[month] !== hash) await pushSourceStatsMonth(month, { hash, rows });
      }
      await finishSourceStats([...months.keys()]);
      if (lastError) console.log('[source-stats] BrandForge is up to date again');
      lastError = '';
    } catch (e) {
      // Said once, not every 5 minutes
      if (e.message !== lastError) console.warn('[source-stats] not sent to BrandForge:', e.message);
      lastError = e.message;
    } finally {
      busy = false;
    }
  }
  setTimeout(run, 45000).unref?.();
  setInterval(run, EVERY_MS).unref?.();
}
