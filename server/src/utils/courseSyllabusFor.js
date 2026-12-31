// The published syllabus for a course name as students and batches store it.
// The same course is saved under several spellings ("CPC", "CPC – Certified Professional Coder",
// "CPC - CPC – Certified Professional Coder", "AMCT -INTERMEDIATE"), so after the exact name the
// other spellings of that same course are tried.
import CourseSyllabus from '../models/CourseSyllabus.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';
import { dayInfo } from './syllabusPlan.js';

const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const SPELLINGS = DEFAULT_COURSE_FEE_RATES.map((c) => [...new Set([keyOf(c.code), keyOf(c.name), keyOf(`${c.code}${c.name}`)])].filter(Boolean));

// Some batches were saved with their own name as the course: "ONLINE- AMCT(04:00PM-06:00PM)".
// What is left without the times and the class mode is the course: "AMCT", online.
const CLOCK = /\d{1,3}\s*[:.]\s*\d{2}\s*([ap]\.?m\.?)?|\b\d{1,2}\s*[ap]\.?m\b\.?/i;
export const looksLikeBatchName = (v) => CLOCK.test(String(v || ''));
function courseInBatchName(name) {
  const text = String(name || '');
  const mode = /\bonline\b/i.test(text) ? 'online' : /\b(offline|classroom)\b/i.test(text) ? 'classroom' : '';
  const rest = keyOf(text.replace(new RegExp(CLOCK.source, 'gi'), ' ').replace(/\b(online|offline|classroom|batch|to|weekdays?|weekends?|morning|afternoon|evening|night)\b/gi, ' '));
  return rest ? [...new Set([...courseSyllabusKeys(`${rest}${mode}`), ...courseSyllabusKeys(rest)])] : [];
}

export function courseSyllabusKeys(course) {
  const key = keyOf(course);
  if (!key) return [];
  const keys = [key];
  SPELLINGS.filter((list) => list.includes(key)).forEach((list) => keys.push(...list));
  // AMCT: classroom and online of one level share a syllabus; plain "AMCT" is the Intermediate one.
  // Only plain level names, never combinations such as "AMCT + EM".
  const amct = key.match(/^amct(beginner|intermediate|advanced?)?(classroom|online|offline)?$/);
  if (amct) {
    const level = (amct[1] || 'intermediate').replace(/^advance$/, 'advanced');
    if (level === 'intermediate') keys.push('amct');
    const modes = amct[2] === 'online' ? ['online', 'classroom'] : ['classroom', 'online'];
    keys.push(`amct${level}`, ...modes.map((m) => `amct${level}${m}`));
  }
  if (/^cpcfast(track|rack)$/.test(key)) keys.push('cpcfasttrack');
  if (looksLikeBatchName(course)) keys.push(...courseInBatchName(course));
  return [...new Set(keys)];
}

// → { modules, exact } — exact: published under this very name (what the batch tracker follows)
export async function publishedSyllabusFor(course) {
  const keys = courseSyllabusKeys(course);
  if (!keys.length) return { modules: [], exact: false };
  const docs = await CourseSyllabus.find({ courseKey: { $in: keys }, 'modules.0': { $exists: true } }).select('courseKey modules').lean();
  const hit = keys.map((k) => docs.find((d) => d.courseKey === k)).find(Boolean);
  return { modules: hit?.modules || [], exact: Boolean(hit) && hit.courseKey === keys[0] };
}

// Published syllabi: courseKey → course name. Kept for a few seconds.
let kept = null;
function publishedCourses() {
  if (kept && Date.now() - kept.at < 15000) return kept.promise;
  const mine = { at: Date.now() };
  mine.promise = CourseSyllabus.find({ 'modules.0': { $exists: true } }).select('course courseKey').lean()
    .then((docs) => new Map(docs.map((d) => [d.courseKey, d.course])))
    .catch((e) => { if (kept === mine) kept = null; throw e; });
  kept = mine;
  return mine.promise;
}

// The course a batch follows. saved: what is saved as its course (best first) · students: courses of
// its students. A real course name is used as it is. A batch name saved as the course is not: then
// the students' own course decides, and last the course named inside the batch name.
export async function batchCourse({ batch = '', saved = [], students = [] }) {
  const published = await publishedCourses();
  const hit = (c) => courseSyllabusKeys(c).find((k) => published.has(k));
  const all = saved.map((c) => String(c || '').trim()).filter(Boolean);
  const isName = (c) => looksLikeBatchName(c) || (keyOf(c) === keyOf(batch) && !hit(c));
  const real = all.filter((c) => !isName(c));
  const known = (c) => SPELLINGS.some((list) => list.includes(keyOf(c)));
  const own = real.find(hit) || real.find(known); // a course on our list that has no syllabus yet stays that course
  if (own) return own;
  const count = new Map();
  students.map((c) => String(c || '').trim()).filter((c) => c && !isName(c)).forEach((c) => count.set(c, (count.get(c) || 0) + 1));
  const byStudents = [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const found = [...byStudents, ...all, ...students.map(String), batch].find((c) => c && hit(c));
  if (found) return published.get(hit(found));
  // No published syllabus: at least the real course name
  return real[0] || byStudents[0] || all[0] || '';
}

// Module list of a batch, the way every screen should show it: the course's published list with
// the batch's own progress on it; the batch's saved list only when the course has none.
export async function batchModules(batchDoc, course) {
  const own = (batchDoc?.modules || []).map((m) => (m.toObject ? m.toObject() : m));
  const published = await publishedSyllabusFor(course);
  if (!published.modules.length || (own.length && !published.exact)) return own;
  const byName = new Map(own.map((m) => [String(m.name || '').trim().toLowerCase(), m]));
  const dayOf = dayInfo(published.modules);
  return published.modules.map((m) => {
    const when = dayOf.get(String(m.name || '').trim().toLowerCase()); // { day, hours }
    const prev = byName.get(String(m.name || '').trim().toLowerCase());
    const topics = Array.isArray(m.topics) && m.topics.length ? m.topics : (prev?.topics || []);
    return prev ? { ...prev, topics, ...when } : { name: m.name, topics, ...when, done: false, doneAt: null, sessions: [], completedTopics: [] };
  });
}
