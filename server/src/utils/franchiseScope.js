import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

// ============================================================================
// FRANCHISE PARTNER — one login that opens the HR, Trainer and CCCP dashboards of the
// partner's own branch(es) only.
//
// While a partner has the Trainer or CCCP dashboard open, every database read and update
// made for that request is limited here to their branch, so a page cannot show (or change)
// another branch's records even if its own route forgets to check. The HR dashboard already
// works per branch: there the partner is treated exactly like that branch's Branch Head.
//
// This file must be imported before any model file (server.js and routes/api.js do so first):
// a Mongoose plugin only reaches models created after it.
// ============================================================================

export const FRANCHISE_RX = /franchise/i;
export const FRANCHISE_DESKS = ['hr', 'training', 'cccp'];
// Holds "Branch Head", so every branch rule in the routes applies to it as it is
export const FRANCHISE_DESK_ROLE = 'Franchise Partner (Branch Head)';
export const isFranchiseUser = (u) => Boolean(u) && (FRANCHISE_RX.test(u.role || '') || String(u.department || '').toLowerCase() === 'franchise');

// Adding an enquiry, a student or a demo works the same from every dashboard: always as the
// branch's HR desk, so duplicates are checked against the whole academy and not one branch
const HR_WORK = [['*', /^\/leads(\/|$)/], ['*', /^\/calls\/log$/], ['POST', /^\/students(\/bulk)?$/], ['GET', /^\/students\/(check-duplicate|next-id)$/], ['POST', /^\/demos(\/trainer-availability)?$/], ['GET', /^\/(demos\/eligible-trainers|batch-timings)$/]];

// The signed-in partner as the person working at the dashboard they opened
export function franchisePersona(user, req) {
  const hrWork = HR_WORK.some(([m, rx]) => (m === '*' || m === req.method) && rx.test(req.path));
  const asked = hrWork ? 'hr' : String(req.headers['x-franchise-desk'] || '').trim().toLowerCase();
  const desk = FRANCHISE_DESKS.includes(asked) ? asked : (user.typ === 'file' && FRANCHISE_DESKS.includes(user.franchiseDesk) ? user.franchiseDesk : '');
  return {
    ...user,
    role: FRANCHISE_DESK_ROLE,
    department: desk || 'franchise',
    isBranchManager: true,
    franchise: true,
    franchiseDesk: desk,
    trainerId: undefined,
    leaderId: undefined,
    trainerRole: desk === 'training' ? 'manager' : undefined,
    branches: desk === 'training' && user.branch ? [user.branch] : undefined,
    supervisedTrainers: undefined
  };
}

const store = new AsyncLocalStorage();
export const runInFranchise = (ctx, fn) => store.run(ctx, fn);
// For lists the whole server shares (caches, duplicate checks): always built from every branch
export const outsideFranchise = (fn) => (store.getStore() ? store.run(null, fn) : fn());
// Added to shared cache keys so a partner's figures are never served to anyone else
export const franchiseTag = () => { const c = store.getStore(); return c ? `fr:${c.desk}:${c.branch}|` : ''; };

const own = (c) => ({ branch: c.branch });
const sharedOrOwn = (c) => ({ branch: { $in: ['', null, c.branch] } });
const byBranch = (c) => ({ $or: [{ studentId: { $in: c.studentCodes } }, { branch: c.branchRx }] });

// Changing something: only what the branch's own trainers or branch hold. Reading also covers
// classes at another branch that this branch's students attend, so no student data is missing.
const reads = (op) => !op || ['find', 'findOne', 'countDocuments', 'distinct', 'aggregate'].includes(op);
const trainerId = (c) => ({ trainerId: { $in: c.trainerIds } });
const byClass = (field = 'batch') => (c, op) => (reads(op) ? { $or: [trainerId(c), { [field]: { $in: c.batchNames } }] } : trainerId(c));

const RULES = {
  Student: (c) => ({ _id: { $in: c.studentIds } }),
  Batch: (c, op) => ({ $or: [trainerId(c), { branch: c.branchRx }, ...(reads(op) ? [{ _id: { $in: c.batchIds } }] : [])] }),
  BatchSyllabus: (c, op) => ({ $or: [trainerId(c), { trainerBranch: c.branchRx }, ...(reads(op) ? [{ batch: { $in: c.batchNames } }] : [])] }),
  LiveClassSession: byClass(),
  ClassAttendance: byClass(),
  TrainerAssessment: byClass(),
  BatchAnnouncement: byClass(),
  TopicClassPlan: byClass(),
  Demo: (c) => ({ $or: [{ branch: c.branchRx }, { location: c.branchRx }, { trainerId: { $in: c.trainerIds } }] }),
  MockInterviewSession: (c) => ({ $or: [{ interviewerId: { $in: c.trainerIds } }, { studentId: { $in: c.studentCodes } }] }),
  TrainerHourlyWork: (c) => ({ branchName: c.branchRx }),
  Escalation: (c) => ({ $or: [{ branchName: c.branchRx }, { studentId: { $in: c.studentCodes } }] }),
  Notification: (c) => ({ $or: [{ recipientId: { $in: c.me.ids } }, { recipientName: c.me.name }, { studentId: { $in: c.studentCodes } }] }),
  BrandforgeShare: (c) => ({ $or: [{ branch: c.branchRx }, { studentCode: { $in: c.studentCodes } }] }),
  PlacementRecord: (c) => ({ $or: [{ studentId: { $in: c.studentCodes } }, { tfId: { $in: c.studentCodes } }] }),
  CccpInterviewSchedule: byBranch,
  CccpPlacedStudent: byBranch,
  CccpCertificationCleared: byBranch,
  // Companies, colleges and job openings of the academy are shared with every partner;
  // the ones a partner adds are seen by that partner and Head Office only
  CollegePartner: sharedOrOwn,
  CorporatePartner: sharedOrOwn,
  CccpJobOpening: sharedOrOwn,
  // Head Office's money and task list are not shown to partners
  BillingDeal: own,
  CccpFollowUp: own,
  // Only counted here (results of each college); the leads list itself is on the HR dashboard
  StudentLead: (c, op) => (op === 'aggregate' ? { $or: [{ branch: c.branchRx }, { location: c.branchRx }, { addedByBranch: c.branchRx }] } : null)
};
// Staff lists have their own checks in the routes; attendance is matched by name and email
const OPEN = new Set(['User', 'TeamMember', 'Attendance', 'AttendanceEdit', 'BookingLink', 'WiseVideo', 'WiseScheduleUpdate', 'CallRecording']);

function condFor(Model, op) {
  const c = store.getStore();
  const name = Model?.modelName;
  if (!c || !name || OPEN.has(name)) return null;
  if (Object.hasOwn(RULES, name)) return RULES[name](c, op);
  // Everything else that names a trainer or a student belongs to that trainer's / student's branch
  const s = Model.schema;
  const any = [];
  if (s.path('trainerId')) any.push({ trainerId: { $in: c.trainerIds } });
  if (s.path('studentId')) any.push({ studentId: { $in: c.studentCodes } });
  return any.length ? { $or: any } : null;
}

const STAMP = new Set(['CollegePartner', 'CorporatePartner', 'CccpJobOpening', 'BillingDeal', 'CccpFollowUp']);
const IN_BRANCH = new Set(['Batch', 'CccpInterviewSchedule', 'CccpPlacedStudent', 'CccpCertificationCleared']);

mongoose.plugin((schema) => {
  schema.pre(['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'updateMany', 'deleteMany', 'replaceOne'], function limitToBranch() {
    const cond = condFor(this.model, this.op);
    if (cond) this.and([cond]);
  });
  schema.pre(['updateOne', 'deleteOne'], { document: false, query: true }, function limitToBranch() {
    const cond = condFor(this.model, this.op);
    if (cond) this.and([cond]);
  });
  schema.pre('estimatedDocumentCount', function refuse() {
    if (condFor(this.model, 'count')) throw new Error('Not available for a franchise login');
  });
  schema.pre('aggregate', function limitToBranch() {
    const cond = condFor(this.model(), 'aggregate');
    if (cond) this.pipeline().unshift({ $match: cond });
  });
  schema.pre('save', function keepInBranch() {
    const c = store.getStore();
    const name = this.constructor?.modelName;
    if (!c || !name) return;
    if (STAMP.has(name)) { if (this.isNew) this.branch = c.branch; return; }
    if (IN_BRANCH.has(name) && !c.branchRx.test(this.branch || '') && (this.isNew || this.isModified('branch'))) this.branch = c.branch;
    if (name === 'PlacementRecord' && this.isNew && !c.studentCodes.includes(this.studentId)) throw new Error('This student is not in your branch.');
  });
});

