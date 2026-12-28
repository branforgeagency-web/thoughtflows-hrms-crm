// Students handed over to training, for the trainer dashboards (GET /students?scope=training).
//
// A student record is large (it holds the signature picture), so searching all of them for
// every part of the list took many seconds. The list is read once and kept in memory. Each
// request then reads only the students changed since the last one ("updatedAt"), so a saved
// allocation or handover is in the very next list, also when another server saved it.
import mongoose from 'mongoose';
import Student from '../models/Student.js';
import { outsideFranchise } from './franchiseScope.js';

const FULL_MS = 3 * 60 * 1000; // read everything again in the background after this
const OVERLAP_MS = 15 * 1000; // re-read a little, for saves that were on their way

export const HANDED_TO_TRAINING = {
  $or: [
    { handoverStatus: { $in: ['Sent to Training', 'Handed Over to Head of Trainer', 'Handed Over to Department Head of Training'] } },
    { headOfTrainer: { $nin: ['', null] } },
    { trainerId: { $nin: ['', null] } },
    { trainerName: { $nin: ['', null] } },
    { allocatedTrainerAt: { $ne: null } }
  ]
};
export const TRAINING_FIELDS = [
  // heavy
  'documents receipts certificates mockInterviewAttempts batchHistory studentModuleProgress interviews address preferredLocations skills feeReminderLog portalPrefs practiceStats socialBio agreements registrationForm profilePhoto',
  // no trainer screen shows these
  'whatsappNumber additionalNumber facebookId instaId batchType leadCameFor paymentReference paymentPayerName paymentBank paymentApp paymentDateTime paymentProofKey modeChangeUsed modeChangedAt passoutYear collegeCompany admissionEnteredBy enquiryMonth enquiryDate feeOfferName feeOfferDiscount feeBeforeOffer examPaidWithCourseFee examTransactionId breakReason breakApprovedBy breakApprovedAt secondaryTrainerId secondaryTrainerName tertiaryTrainerId tertiaryTrainerName responsibleTrainerId responsibleTrainerName placementPackage phoneKeys emailKey __v'
].join(' ').split(' ').map((f) => `-${f}`).join(' ');

const newestFirst = (a, b) => (new Date(b.createdAt || 0) - new Date(a.createdAt || 0)) || (String(a._id) < String(b._id) ? 1 : -1);
let snap = null; // { rows, fullAt, syncedAt, total }
let building = null;
let syncing = null;

function build() {
  if (building) return building;
  building = (async () => {
    const at = Date.now();
    const total = await Student.estimatedDocumentCount();
    const rows = await Student.find(HANDED_TO_TRAINING).select(TRAINING_FIELDS).lean();
    snap = { rows: rows.sort(newestFirst), fullAt: at, syncedAt: at, total };
    return snap;
  })().finally(() => { building = null; });
  return building;
}

// Ready before the first trainer opens a dashboard after a restart
mongoose.connection.once('connected', () => { setTimeout(() => { if (!snap) build().catch(() => {}); }, 3000).unref?.(); });

async function sync() {
  const from = snap;
  const at = Date.now();
  const [changed, total] = await Promise.all([
    Student.find({ updatedAt: { $gte: new Date(from.syncedAt - OVERLAP_MS) } }).select('_id').lean(),
    Student.estimatedDocumentCount()
  ]);
  if (total < from.total) return build(); // a student was deleted
  let { rows } = from;
  if (changed.length) {
    const fresh = await Student.find({ $and: [{ _id: { $in: changed.map((x) => x._id) } }, HANDED_TO_TRAINING] }).select(TRAINING_FIELDS).lean();
    const ids = new Set(changed.map((x) => String(x._id)));
    rows = [...rows.filter((r) => !ids.has(String(r._id))), ...fresh].sort(newestFirst);
  }
  // A full read finished meanwhile: keep the newer one
  if (snap === from) snap = { rows, fullAt: from.fullAt, syncedAt: at, total };
  return snap;
}

// → every handed-over student, newest first. Shared objects: copy before changing one.
// check: false = the list was checked moments ago (part 2, 3 … of the same list)
export async function trainingStudents({ check = true } = {}) {
  return outsideFranchise(async () => {
    if (!snap) return (await build()).rows;
    if (!check && Date.now() - snap.syncedAt < 60 * 1000) return snap.rows;
    if (Date.now() - snap.fullAt > FULL_MS && !building) build().catch((e) => console.warn('[training students]', e.message));
    // Requests that arrive during a check wait for one more, so none misses a save made before it
    if (syncing) await syncing.catch(() => {});
    if (!syncing) syncing = sync().finally(() => { syncing = null; });
    return (await syncing).rows;
  });
}

// Does this student fit the database condition? Knows only what the trainer / TL / Manager
// scopes use; returns null for anything else, and the caller then asks the database.
export function fits(row, cond) {
  let ok = true;
  for (const [key, want] of Object.entries(cond || {})) {
    if (key === '$or' || key === '$and') {
      const each = want.map((c) => fits(row, c));
      if (each.includes(null)) return null;
      if (!(key === '$or' ? each.some(Boolean) : each.every(Boolean))) ok = false;
      continue;
    }
    if (key.startsWith('$') || key.includes('.')) return null;
    const have = row[key];
    if (have !== undefined && have !== null && typeof have !== 'string') return null;
    const one = (w) => (w instanceof RegExp ? typeof have === 'string' && new RegExp(w.source, w.flags.replace(/[gy]/g, '')).test(have) : typeof w === 'string' ? have === w : null);
    let list;
    if (want instanceof RegExp || typeof want === 'string') list = [want];
    else if (want && Object.keys(want).length === 1 && Array.isArray(want.$in)) list = want.$in;
    else return null;
    const each = list.map(one);
    if (each.includes(null)) return null;
    if (!each.some(Boolean)) ok = false;
  }
  return ok;
}
