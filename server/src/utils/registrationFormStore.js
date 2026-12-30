import crypto from 'crypto';
import Student from '../models/Student.js';
import AppSetting from '../models/AppSetting.js';
import { buildRegistrationFormPdf, registrationFormFileName, REGISTRATION_FORM_VERSION } from './registrationFormPdf.js';
import { isS3Configured, putObjectBuffer, signedUrlForStoredFile } from './s3Storage.js';

// ============================================================================
// Registration Form PDFs in AWS S3
//   Every admitted student's Registration Form is stored in S3 under
//     registration-forms/<studentId>/<timestamp>.pdf
//   and linked on the student (Student.registrationForm + history).
//   • stored right after admission (single, bulk, registration page)
//   • stored again when the details on the form change (data hash)
//   • a background job backfills every existing student, a batch at a time
//   • the Form PDF button always gets the current stored copy
// ============================================================================

// Fields printed on the form — a change to any of them stores a new version
const FORM_FIELDS = [
  'name', 'studentId', 'branch', 'fatherName', 'address', 'dob', 'email', 'facebookId', 'instaId', 'phone', 'whatsappNumber',
  'qualification', 'passoutYear', 'college', 'collegeCompany', 'company', 'mode', 'course', 'source',
  'batchTiming', 'batchType', 'registeredAt', 'admissionDate', 'createdAt', 'studentSignature'
];
export const FORM_SELECT = `${FORM_FIELDS.join(' ')} registrationForm`;
const HISTORY_MAX = 20;

export const formHashOf = (s) => {
  const norm = (v) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? '' : String(v).trim());
  return crypto.createHash('sha1').update([REGISTRATION_FORM_VERSION, ...FORM_FIELDS.map((f) => norm(s?.[f]))].join('\u0001')).digest('hex');
};
export const formIsCurrent = (s) => Boolean(s?.registrationForm?.key && s.registrationForm.hash === formHashOf(s));

const keySafe = (v) => String(v || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'student';

/**
 * Build + store the form for one student (plain object or document).
 * Skips the upload when the stored copy is already current, unless force.
 * → { key, size, generatedAt, hash, stored: boolean }
 */
export async function storeRegistrationForm(student, { by = 'System', force = false } = {}) {
  if (!isS3Configured()) throw Object.assign(new Error('AWS S3 storage is not configured on the server.'), { status: 503 });
  const s = student?.toObject ? student.toObject() : student;
  if (!s?._id) throw new Error('Student not found');
  if (!force && formIsCurrent(s)) return { ...s.registrationForm, stored: false };
  const hash = formHashOf(s);
  const pdf = buildRegistrationFormPdf(s);
  const now = new Date();
  const key = `registration-forms/${keySafe(s.studentId || s._id)}/${now.toISOString().replace(/[:.]/g, '-')}.pdf`;
  await putObjectBuffer(key, pdf, 'application/pdf');
  const entry = { key, size: pdf.length, generatedAt: now, generatedBy: String(by || 'System').slice(0, 80), hash, version: REGISTRATION_FORM_VERSION };
  await Student.updateOne({ _id: s._id }, {
    $set: { registrationForm: entry },
    $push: { registrationFormHistory: { $each: [entry], $slice: -HISTORY_MAX } }
  });
  return { ...entry, stored: true };
}

// Signed S3 download link for a stored form (attachment, named after the student)
export const registrationFormUrl = (s, { expiresIn = 600 } = {}) => (s?.registrationForm?.key
  ? signedUrlForStoredFile({ storageKey: s.registrationForm.key, expiresIn, download: true, fileName: registrationFormFileName(s) })
  : '');

// Store in the background (admission / edit hooks): never blocks or throws
export function storeRegistrationFormSoon(idOrIds, by = 'System') {
  const ids = (Array.isArray(idOrIds) ? idOrIds : [idOrIds]).map((x) => String(x || '')).filter(Boolean);
  if (!ids.length || !isS3Configured()) return;
  setTimeout(async () => {
    for (const id of ids) {
      try {
        const st = await Student.findById(id).select(FORM_SELECT).lean();
        if (st) await storeRegistrationForm(st, { by });
      } catch (e) { console.warn('[registration-form] store failed', id, e.message); }
    }
  }, 1500);
}

// Background check, every few minutes: store forms that are missing or out of date.
//
// Comparing a form needs the student's signature picture, so checking every student made the
// database read all of those pictures each time, all day, and slowed every page. Now only the
// students changed since the last check are read. Every student is still checked once a week,
// at night, a few at a time, in case something was changed outside the portal.
const SWEEP_KEY = 'registration_form_sweep'; // { version, at, fullAt }
const OVERLAP_MS = 10 * 60 * 1000;
const FULL_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const isNightIST = () => { const h = new Date(Date.now() + 330 * 60000).getUTCHours(); return h >= 1 && h < 5; };
const retryIds = new Set(); // forms that could not be stored last time
let sweeping = false;
export async function sweepRegistrationForms({ batch = 150 } = {}) {
  if (sweeping || !isS3Configured()) return { stored: 0 };
  sweeping = true;
  let stored = 0;
  try {
    const startedAt = new Date();
    const mark = (await AppSetting.findOne({ key: SWEEP_KEY }).lean())?.value || {};
    const neverDone = !mark.fullAt || mark.version !== REGISTRATION_FORM_VERSION;
    const full = neverDone || (isNightIST() && startedAt - new Date(mark.fullAt) > FULL_EVERY_MS);
    const since = { updatedAt: { $gte: new Date(new Date(mark.at || 0).getTime() - OVERLAP_MS) } };
    const again = [...retryIds];
    const query = full ? {} : again.length ? { $or: [since, { _id: { $in: again } }] } : since;
    // Newest admissions first; students already current are skipped cheaply via the hash
    const cursor = Student.find(query).select(FORM_SELECT).sort({ createdAt: -1 }).lean().cursor({ batchSize: 50 });
    let seen = 0;
    let finished = true;
    for await (const st of cursor) {
      if (stored >= batch) { finished = false; break; }
      seen += 1;
      if (full && seen % 50 === 0) await pause(250); // leave room for people using the portal
      const id = String(st._id);
      if (formIsCurrent(st)) { retryIds.delete(id); continue; }
      try { await storeRegistrationForm(st, { by: 'Automatic' }); stored += 1; retryIds.delete(id); } catch (e) {
        if (retryIds.size < 500) retryIds.add(id);
        console.warn('[registration-form] sweep failed', st.studentId || st._id, e.message);
      }
    }
    // Stopped at the limit: the next run starts from the same point
    if (finished) {
      await AppSetting.updateOne({ key: SWEEP_KEY }, {
        $set: { value: { version: REGISTRATION_FORM_VERSION, at: startedAt, fullAt: full ? startedAt : mark.fullAt } }
      }, { upsert: true });
    }
  } finally { sweeping = false; }
  if (stored) console.log(`[registration-form] stored ${stored} form(s) in S3`);
  return { stored };
}
export function startRegistrationFormSweeper() {
  if (!isS3Configured()) { console.log('[registration-form] S3 not configured — automatic storing is off'); return; }
  setTimeout(() => sweepRegistrationForms().catch(() => {}), 60 * 1000);
  setInterval(() => sweepRegistrationForms().catch(() => {}), 5 * 60 * 1000);
}

// Totals for the admin view
export async function registrationFormStats() {
  let total = 0; let current = 0;
  const cursor = Student.find({}).select(FORM_SELECT).lean().cursor();
  for await (const st of cursor) { total += 1; if (formIsCurrent(st)) current += 1; }
  return { total, stored: current, pending: total - current, s3: isS3Configured() };
}
