// The published syllabus for a course name as students and batches store it.
// The same course is saved under several spellings ("CPC", "CPC – Certified Professional Coder",
// "CPC - CPC – Certified Professional Coder", "AMCT -INTERMEDIATE"), so after the exact name the
// other spellings of that same course are tried.
import CourseSyllabus from '../models/CourseSyllabus.js';
import { DEFAULT_COURSE_FEE_RATES } from '../constants/courses.js';

const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const SPELLINGS = DEFAULT_COURSE_FEE_RATES.map((c) => [...new Set([keyOf(c.code), keyOf(c.name), keyOf(`${c.code}${c.name}`)])].filter(Boolean));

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

// Module list of a batch, the way every screen should show it: the course's published list with
// the batch's own progress on it; the batch's saved list only when the course has none.
export async function batchModules(batchDoc, course) {
  const own = (batchDoc?.modules || []).map((m) => (m.toObject ? m.toObject() : m));
  const published = await publishedSyllabusFor(course);
  if (!published.modules.length || (own.length && !published.exact)) return own;
  const byName = new Map(own.map((m) => [String(m.name || '').trim().toLowerCase(), m]));
  return published.modules.map((m) => {
    const prev = byName.get(String(m.name || '').trim().toLowerCase());
    const topics = Array.isArray(m.topics) && m.topics.length ? m.topics : (prev?.topics || []);
    return prev ? { ...prev, topics } : { name: m.name, topics, done: false, doneAt: null, sessions: [], completedTopics: [] };
  });
}
