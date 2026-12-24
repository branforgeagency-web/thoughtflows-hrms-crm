import mongoose from 'mongoose';

const trainerSchema = new mongoose.Schema(
  {
    trainerId: {
      type: String,
      required: true,
      unique: true
    },
    trainerName: {
      type: String,
      required: true
    },
    // This trainer's own Zoom user (licensed, inside the same Zoom account).
    // Demo meetings are created under and hosted by this user so several
    // trainers can run demos at the same time. Falls back to ZOOM_HOST_EMAIL.
    zoomEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true
    },
    courseKey: {
      type: String,
      default: ''
    },
    expertCourse: {
      type: String,
      default: ''
    },
    specialization: {
      type: String,
      default: ''
    },
    // Languages this trainer can conduct a demo/class in
    languages: {
      type: [String],
      default: ['Tamil', 'English']
    },
    // Home branch/location this trainer is attached to
    branchName: {
      type: String,
      default: ''
    },
    // "Experienced in Demo" / "Demo Trainer" flag - must be explicitly enabled
    // by an admin before this trainer can receive demo booking notifications
    // Roster record created automatically for a Head / Manager / Team Lead who
    // takes a batch. Kept out of automatic demo matching unless demoTrainer is on.
    leaderAccount: {
      type: Boolean,
      default: false
    },
    demoTrainer: {
      type: Boolean,
      default: false
    },
    // The trainer's own answer in My Profile: available to take demo classes (yes / no).
    // demoTrainer (above) is still what the Training Head turns on for demo matching.
    demoAvailable: { type: Boolean, default: null },
    // Active & eligible to receive demo bookings at all
    active: {
      type: Boolean,
      default: true
    },
    isExperienced: {
      type: Boolean,
      default: true
    },
    experienceLevel: {
      type: String,
      default: ''
    },
    shift: {
      type: String,
      default: ''
    },
    shiftStartMin: {
      type: Number,
      default: 0
    },
    shiftEndMin: {
      type: Number,
      default: 1440
    },
    // Login email of the trainer's portal account — used to attach this
    // roster record to the signed-in trainer
    email: {
      type: String,
      default: '',
      trim: true,
      lowercase: true
    },
    // Org-chart assignment (Admin/Head settable via Trainer Settings) — lets the
    // Utilization Sheet and reports group a real, credentialed trainer by
    // state/zone and reporting line without relying on any hardcoded roster.
    zone: { type: String, default: '' },
    zoneLabel: { type: String, default: '' },
    teamLeadId: { type: String, default: '' },
    teamLeadName: { type: String, default: '' },
    managerId: { type: String, default: '' },
    managerName: { type: String, default: '' },
    role: { type: String, default: '' },
    responsibilities: { type: String, default: '' },
    // Recurring batch class link used in the Class Session Room
    classZoomLink: { type: String, default: '' },
    workingDays: { type: String, default: '' },
    maxSessionsPerDay: { type: Number, default: 0 },
    certifications: { type: [String], default: [] },
    // Skill matrix: level L1–L4 (only L2+ can be allocated a subject)
    skills: {
      type: [{ name: String, level: String }],
      default: []
    },
    specialEligibility: { type: [String], default: [] },
    // Pay configuration (admin-managed). 0 = not configured.
    variablePayBase: { type: Number, default: 0 },
    demoIncentive: { type: Number, default: 0 },
    admissionIncentive: { type: Number, default: 0 },
    scheduledClasses: {
      type: [
        {
          name: String,
          timeSlot: String,
          startMin: Number,
          endMin: Number,
          // Batch this class belongs to (shown on the students' timetable) and
          // the weekdays it runs on, e.g. "Mon-Fri" / "Mon,Wed,Fri" (blank = every working day)
          batch: String,
          days: String
        }
      ],
      default: []
    },
    // Leave / unavailable days — demo matching skips the trainer on these dates
    leaves: {
      type: [
        {
          from: String, // YYYY-MM-DD
          to: String, // YYYY-MM-DD (inclusive)
          reason: String,
          // Kind of leave: 'Week Off', 'Medical Leave (ML)', 'Leave' … ('' = Leave)
          leaveType: { type: String, default: '' },
          // Approval by the trainer's TL / Manager / Department Head.
          // Legacy rows (saved before approvals existed) default to approved.
          status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved' },
          decidedBy: { type: String, default: '' },
          decidedAt: Date,
          decisionNote: { type: String, default: '' },
          createdAt: { type: Date, default: Date.now }
        }
      ],
      default: []
    }
  },
  { timestamps: true }
);

// ---------------------------------------------------------------------------
// Only trainers with a login (user credentials) appear in trainer lists.
// A roster record counts as credentialed when an active TRAINING User account matches
// it by email / Zoom email, by id (leader records use the User _id as
// trainerId), or by name (spaces / case ignored, so "arunashree" = "Aruna Shree").
// Every Trainer.find() list is filtered to those records. Lookups of specific
// trainers (trainerId / _id / email given in the query) are left untouched so
// old batches, demos and reports still show their trainer's name.
// Pass .setOptions({ allTrainers: true }) to get the full roster.
// ---------------------------------------------------------------------------
const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
const normEmail = (v) => String(v || '').trim().toLowerCase();
const CRED_TTL_MS = 30 * 1000;
let credCache = { at: 0, ids: null, pending: null };

async function computeCredentialedIds(TrainerModel) {
  const User = mongoose.model('User');
  const [users, trainers] = await Promise.all([
    User.find({ active: { $ne: false } }).select('_id name email status role department').lean(),
    TrainerModel.find({}).setOptions({ allTrainers: true }).select('_id trainerId trainerName email zoomEmail').lean()
  ]);
  // Only active TRAINING logins count — an HR / admin / other account that
  // happens to share a trainer's name or email does not make them a trainer.
  const isTrainingLogin = (u) => {
    const role = String(u.role || '');
    const dept = String(u.department || '');
    if (/trainer|training|faculty/i.test(role)) return true;
    if (/\bhr\b|counsel|admission|admin|placement|cccp|marketing|business|branch head|account|sales|leadership|founder/i.test(role)) return false;
    return /training|faculty/i.test(dept);
  };
  const live = users.filter((u) => isTrainingLogin(u)
    && !/inactive|disabled|suspended|deactivated|resigned|relieved/i.test(String(u.status || '')));
  // One trainer record per login. If several roster records point to the same
  // login (e.g. one saved with the email, another only with the name), keep the
  // oldest one — the same record the login attaches to when the trainer signs in
  // (Trainer.findOne in natural order) — so the person is listed only once.
  const byEmail = new Map();
  const byOldEmail = new Map(); // second email saved on old records — often shared by several trainers
  const byId = new Map();
  const byName = new Map();
  trainers.forEach((t) => {
    const add = (map, e) => { if (e) { if (!map.has(e)) map.set(e, []); map.get(e).push(t); } };
    add(byEmail, normEmail(t.email));
    add(byOldEmail, normEmail(t.zoomEmail));
    const tid = String(t.trainerId || '');
    if (tid) { if (!byId.has(tid)) byId.set(tid, []); byId.get(tid).push(t); }
    const nm = normName(t.trainerName);
    if (nm) { if (!byName.has(nm)) byName.set(nm, []); byName.get(nm).push(t); }
  });
  // A record that is certainly another login's (its email or id) is never taken by
  // this login — otherwise one of the two people disappears from the lists.
  const liveEmails = new Set(live.map((u) => normEmail(u.email)).filter(Boolean));
  const liveIds = new Set(live.map((u) => String(u._id)));
  const someoneElses = (t, u) => {
    const e = normEmail(t.email);
    const id = String(t.trainerId || '');
    return Boolean((e && e !== normEmail(u.email) && liveEmails.has(e)) || (id !== String(u._id) && liveIds.has(id)));
  };
  const keep = new Map();
  live.forEach((u) => {
    // Email / login-id matches are certain; the name is only a fallback when the
    // login has no email/id-linked record (two staff can share a name).
    const matches = new Map();
    [...(byEmail.get(normEmail(u.email)) || []), ...(byId.get(String(u._id)) || [])]
      .forEach((t) => matches.set(String(t._id), t));
    if (!matches.size) {
      (byOldEmail.get(normEmail(u.email)) || []).filter((t) => !someoneElses(t, u))
        .forEach((t) => matches.set(String(t._id), t));
    }
    if (!matches.size) {
      (byName.get(normName(u.name)) || [])
        .filter((t) => (!normEmail(t.email) || normEmail(t.email) === normEmail(u.email)) && !someoneElses(t, u))
        .forEach((t) => matches.set(String(t._id), t));
    }
    if (!matches.size) return;
    const oldest = Array.from(matches.values()).sort((a, b) => String(a._id).localeCompare(String(b._id)))[0];
    keep.set(String(oldest._id), oldest._id);
  });
  return Array.from(keep.values());
}

export async function credentialedTrainerIds(TrainerModel) {
  const now = Date.now();
  if (credCache.ids && now - credCache.at < CRED_TTL_MS) return credCache.ids;
  if (!credCache.pending) {
    credCache.pending = computeCredentialedIds(TrainerModel || mongoose.model('Trainer'))
      .then((list) => { credCache = { at: Date.now(), ids: list, pending: null }; return list; })
      .catch((err) => { credCache.pending = null; throw err; });
  }
  return credCache.pending;
}
export const resetCredentialedTrainers = () => { credCache = { at: 0, ids: null, pending: null }; };

// A query that names specific trainers is a lookup, not a list.
const isLookup = (filter = {}) => ['_id', 'trainerId', 'email', 'zoomEmail'].some((k) => filter[k] !== undefined);

trainerSchema.pre('find', async function credentialedOnly() {
  if (this.getOptions().allTrainers) return;
  const filter = this.getFilter() || {};
  if (isLookup(filter)) return;
  try {
    const ids = await credentialedTrainerIds(this.model);
    this.where({ _id: { $in: ids } });
  } catch (err) {
    console.warn('Credentialed trainer filter skipped:', err.message);
  }
});

// Roster changes show up in lists straight away
['save', 'insertMany', 'updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']
  .forEach((op) => trainerSchema.post(op, resetCredentialedTrainers));

export default mongoose.models.Trainer || mongoose.model('Trainer', trainerSchema);
