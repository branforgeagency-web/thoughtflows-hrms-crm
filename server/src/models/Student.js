import mongoose from 'mongoose';
import { derivePlacementFields } from '../constants/placement.js';
import { addContactKeys } from '../utils/contactKeys.js';

const studentSchema = new mongoose.Schema({
  studentId: {
    type: String,
    required: true,
    unique: true
  },
  name: {
    type: String,
    required: true
  },
  phone: {
    type: String,
    required: true
  },
  whatsappNumber: {
    type: String,
    default: ''
  },
  additionalNumber: {
    type: String,
    default: ''
  },
  alternatePhone: {
    type: String,
    default: ''
  },
  email: {
    type: String,
    default: '',
    lowercase: true,
    trim: true
  },
  // Personal / registration details captured by the registration forms
  fatherName: { type: String, default: '' },
  address: { type: String, default: '' },
  facebookId: { type: String, default: '' },
  instaId: { type: String, default: '' },
  college: { type: String, default: '' },
  company: { type: String, default: '' },
  batchType: { type: String, default: '' }, // Weekdays | Weekends | Both
  preferredLanguages: { type: [String], default: [] }, // multi-select on the registration form
  leadCameFor: { type: String, default: '' },
  registeredAt: { type: Date, default: null },
  paymentReference: { type: String, default: '' },
  // Read from the payment screenshot the HR uploads on the registration form (HR can edit)
  paymentPayerName: { type: String, default: '' },
  paymentBank: { type: String, default: '' },
  paymentApp: { type: String, default: '' },
  paymentDateTime: { type: String, default: '' },
  paymentProofKey: { type: String, default: '' }, // S3 key of the screenshot
  notes: { type: String, default: '' },
  course: {
    type: String,
    required: true
  },
  mode: {
    type: String,
    enum: ['Online', 'Classroom'],
    default: 'Online'
  },
  // Course mode (Online/Classroom) can be changed only once after admission —
  // typically a student moving from offline (Classroom) to online. Once that
  // one change is used, further mode edits are blocked server-side so the
  // student completes the course in whichever mode they switched to.
  modeChangeUsed: {
    type: Boolean,
    default: false
  },
  modeChangedAt: {
    type: Date,
    default: null
  },
  batchDate: {
    type: String,
    default: ''
  },
  batchTiming: {
    type: String,
    default: ''
  },
  qualification: {
    type: String,
    default: ''
  },
  qualTag: {
    type: String,
    default: ''
  },
  passoutYear: {
    type: String,
    default: ''
  },
  collegeCompany: {
    type: String,
    default: ''
  },
  location: {
    type: String,
    default: ''
  },
  branch: {
    type: String,
    default: ''
  },
  leadBranch: {
    type: String,
    default: ''
  },
  hrName: {
    type: String,
    default: ''
  },
  // Entered by someone else (HR Team Lead / Branch Head) on behalf of hrName,
  // e.g. the HR was on leave the day their enquiry was admitted
  admissionEnteredBy: {
    type: String,
    default: ''
  },
  source: {
    type: String,
    default: 'WALK-IN'
  },
  dob: {
    type: String,
    default: ''
  },
  enqDate: {
    type: String,
    default: ''
  },
  // Structured enquiry month/date ("YYYY-MM" / "YYYY-MM-DD") — carried over
  // from the lead's own enquiryMonth/enquiryDate at admission (set from the
  // bulk upload sheet), or from the registration date for walk-ins. enqDate
  // above is kept only for older records that predate these fields.
  enquiryMonth: {
    type: String,
    default: ''
  },
  enquiryDate: {
    type: String,
    default: ''
  },
  // WiseApp onboarding progress ("done/7"), advanced by the WiseApp sync
  onboardStatus: {
    type: String,
    default: '0/7'
  },
  syllabusModule: {
    type: String,
    default: 'Module 1'
  },
  mockInterview: {
    type: String,
    default: 'Pending'
  },
  examStatus: {
    type: String,
    default: 'Not Booked'
  },
  examDate: { type: String, default: '' }, // set when HR schedules the AAPC exam slot
  certified: {
    type: String,
    default: 'Non-certified'
  },
  placementStatus: {
    type: String,
    default: 'In course'
  },
  feeStatus: {
    type: String,
    default: 'Pending'
  },
  feeAmount: {
    type: String,
    default: ''
  },
  courseFee: {
    type: Number,
    default: 0
  },
  // Instant fee offer applied by HR (e.g. New Year 2027 — ₹2,027 off).
  // courseFee is the final fee AFTER the offer; feeBeforeOffer keeps the original.
  feeOfferName: { type: String, default: '' },
  feeOfferDiscount: { type: Number, default: 0 },
  feeBeforeOffer: { type: Number, default: 0 },
  paidAmount: {
    type: Number,
    default: 0
  },
  pendingBalance: {
    type: Number,
    default: 0
  },
  paymentPlan: {
    type: String,
    default: 'Full Payment'
  },
  nextDueDate: {
    type: String,
    default: ''
  },
  examFee: {
    type: Number,
    default: 0
  },
  // Exam fee paid in the same transaction as the course fee, or on its own
  examPaidWithCourseFee: {
    type: Boolean,
    default: true
  },
  examTransactionId: {
    type: String,
    default: ''
  },
  paymentMethod: {
    type: String,
    default: ''
  },
  // 'all' is only a list filter; it stays in the enum so older records that
  // were saved with it still validate, but the API never writes it now.
  statusGroup: {
    type: String,
    enum: ['all', 'in_course', 'placed', 'on_hold'],
    default: 'in_course'
  },
  // Student break tracking (break request and approval)
  breakStatus: {
    type: String,
    enum: ['none', 'pending_approval', 'approved', 'completed'],
    default: 'none'
  },
  breakStartDate: { type: String, default: '' },
  breakEndDate: { type: String, default: '' },
  breakReason: { type: String, default: '' },
  breakApprovedBy: { type: String, default: '' },
  breakApprovedAt: { type: Date, default: null },
  handoverStatus: {
    type: String,
    default: 'Pending Handover'
  },
  // The pipeline lead this admission came from
  leadId: {
    type: String,
    default: ''
  },
  // Filled from real class attendance recorded by the trainer (ClassAttendance)
  attendancePct: {
    type: Number,
    default: null
  },
  // Average of the trainer-entered scores (mock / technical / assessment)
  readinessScore: {
    type: Number,
    default: null
  },
  // ---- HR → Training handover & trainer allocation ----
  trainerId: { type: String, default: '' },
  trainerName: { type: String, default: '' },
  // Trainer 360 trainer team: secondary / tertiary trainers support the primary;
  // the responsible trainer is accountable for the student's outcome (defaults to primary)
  secondaryTrainerId: { type: String, default: '' },
  secondaryTrainerName: { type: String, default: '' },
  tertiaryTrainerId: { type: String, default: '' },
  tertiaryTrainerName: { type: String, default: '' },
  responsibleTrainerId: { type: String, default: '' },
  responsibleTrainerName: { type: String, default: '' },
  batchId: { type: String, default: '' },
  batchName: { type: String, default: '' },
  trainerNote: { type: String, default: '' },
  handedOverBy: { type: String, default: '' },
  handedOverAt: { type: Date, default: null },
  headOfTrainer: { type: String, default: '' },
  headOfTrainerId: { type: String, default: '' },
  allocatedByHead: { type: String, default: '' },
  allocatedByHeadAt: { type: Date, default: null },
  allocatedTrainerAt: { type: Date, default: null },
  // ---- Trainer → HR / CCCP progress ----
  assessmentScore: { type: Number, default: null },
  mockScore: { type: Number, default: null },
  // ---- Mock Interview Two-Attempt Allowance & Progress Tracking ----
  mockInterviewAttemptsCount: { type: Number, default: 0 },
  mockInterviewAttempts: [
    {
      attemptNumber: { type: Number, required: true }, // 1 or 2
      requestId: { type: String, default: '' },
      date: { type: Date, default: Date.now },
      score: { type: Number, default: null },
      feedback: { type: String, default: '' },
      conductedBy: { type: String, default: '' },
      status: { type: String, default: 'Completed' },
      improvementNotes: { type: String, default: '' }
    }
  ],
  technicalScore: { type: Number, default: null },
  communicationScore: { type: Number, default: null },
  interviewPrepScore: { type: Number, default: null },
  jobReadyStatus: { type: String, default: '' },
  readinessFeedback: { type: String, default: '' },
  readinessEvaluatedBy: { type: String, default: '' },
  readinessEvaluatedAt: { type: Date, default: null },
  syllabusCompleted: { type: Boolean, default: false },
  syllabusCompletedAt: { type: Date, default: null },
  syllabusProgressPct: { type: Number, default: 0 },
  studentModuleProgress: {
    type: [{
      moduleName: { type: String, required: true },
      done: { type: Boolean, default: false },
      doneAt: { type: Date, default: null },
      doneBy: { type: String, default: '' },
      source: { type: String, default: 'attendance' } // 'attendance' | 'manual' | 'transition'
    }],
    default: []
  },
  trainerRecommendation: { type: String, default: '' },
  trainerRecommendationAt: { type: Date, default: null },
  // ---- Weekly Star Rating (Attendance, Assessment, Syllabus, Participation) ----
  weeklyRating: {
    stars: { type: Number, default: 0 },
    tier: { type: String, default: '' },
    weekLabel: { type: String, default: '' },
    weekNumber: { type: Number, default: 0 },
    year: { type: Number, default: 0 },
    attendanceScore: { type: Number, default: 0 },
    assessmentScore: { type: Number, default: 0 },
    syllabusScore: { type: Number, default: 0 },
    participationScore: { type: Number, default: 0 },
    feedback: { type: String, default: '' },
    evaluatedAt: { type: Date, default: null },
    evaluatedBy: { type: String, default: '' },
    history: {
      type: [{
        weekLabel: String,
        weekNumber: Number,
        year: Number,
        stars: Number,
        tier: String,
        attendanceScore: Number,
        assessmentScore: Number,
        syllabusScore: Number,
        participationScore: Number,
        feedback: String,
        evaluatedAt: { type: Date, default: Date.now },
        evaluatedBy: String
      }],
      default: []
    }
  },
  // ---- Trainer Approval for Course Completion Certificate & Exam Approval ----
  // Policy: The respective trainer must approve course completion certificate and exam approval,
  // verifying syllabus completion, assessments, and overall readiness.
  courseCompletionApproved: { type: Boolean, default: false },
  courseCompletionApprovedAt: { type: Date, default: null },
  courseCompletionApprovedBy: { type: String, default: '' },
  courseCompletionTrainerNotes: { type: String, default: '' },
  courseCompletionStatus: { type: String, enum: ['Pending Approval', 'Approved', 'Declined'], default: 'Pending Approval' },

  // ---- Mandatory Student Seminar (every student presents before course completion) ----
  seminarCompleted: { type: Boolean, default: false },
  seminarCompletedAt: { type: Date, default: null },
  seminarEvaluatedBy: { type: String, default: '' },
  seminarFeedback: { type: String, default: '' },

  examApprovedByTrainer: { type: Boolean, default: false },
  examApprovedAt: { type: Date, default: null },
  examApprovedBy: { type: String, default: '' },
  examTrainerNotes: { type: String, default: '' },
  examApprovalStatus: { type: String, enum: ['Pending Approval', 'Approved', 'Declined'], default: 'Pending Approval' },

  trainerApprovalVerification: {
    syllabusVerified: { type: Boolean, default: false },
    syllabusCompleted: { type: Boolean, default: false },
    modulesCompletedCount: { type: Number, default: 0 },
    assessmentsVerified: { type: Boolean, default: false },
    assessmentAverage: { type: Number, default: null },
    assessmentsClearedCount: { type: Number, default: 0 },
    readinessVerified: { type: Boolean, default: false },
    readinessScore: { type: Number, default: null },
    attendancePct: { type: Number, default: null },
    jobReadyStatus: { type: String, default: '' },
    seminarVerified: { type: Boolean, default: false },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: String, default: '' }
  },
  // Batch conversion ticket - student is permitted to raise this ticket only once
  batchConversionTicketRaised: { type: Boolean, default: false },
  batchConversionTicketAt: { type: Date, default: null },
  batchConversionTicketId: { type: String, default: '' },
  // Batch transition & history (e.g. Anatomy to Medical Coding conversion)
  batchHistory: {
    type: [{
      fromBatch: String,
      toBatch: String,
      fromTrainerId: String,
      fromTrainerName: String,
      toTrainerId: String,
      toTrainerName: String,
      transitionType: { type: String, default: 'conversion' }, // 'anatomy_to_coding' | 'regular_reassign' | 'timing_change' | 'conversion'
      transitionedAt: { type: Date, default: Date.now },
      transitionedBy: String,
      preservedSyllabusModule: String,
      notes: String,
      timing: String
    }],
    default: []
  },
  // Preserved completed modules across batch transitions
  completedModules: {
    type: [String],
    default: []
  },
  // Anatomy foundation completion tracking
  anatomyCompleted: { type: Boolean, default: false },
  anatomyCompletedAt: { type: Date, default: null },
  anatomyCompletedBy: { type: String, default: '' },
  codingBatchEnrolledAt: { type: Date, default: null },
  // Latest trainer review of the student's resume / video intro (Student Portal
  // submissions) — CCCP uses these for the "Talentera Synced" stage
  resumeStatus: { type: String, default: '' },          // '' | 'Submitted' | 'Approved' | 'Needs Revision'
  resumeReviewedAt: { type: Date, default: null },
  videoIntroStatus: { type: String, default: '' },
  videoIntroReviewedAt: { type: Date, default: null },
  remedialActions: {
    type: [{ action: String, note: String, by: String, at: Date }],
    default: []
  },
  // Handover checklist — an item is ticked only when it is actually verified
  // (POST /students pre-ticks what the admission itself proves).
  checklist: {
    course: { type: Boolean, default: false },
    branch: { type: Boolean, default: false },
    batchMode: { type: Boolean, default: false },
    paymentStatus: { type: Boolean, default: false },
    studentId: { type: Boolean, default: true },
    language: { type: Boolean, default: false },
    education: { type: Boolean, default: false },
    careerGoal: { type: Boolean, default: false },
    trainerNote: { type: Boolean, default: false },
    documents: { type: Boolean, default: false }
  },
  skills: {
    type: [String],
    default: []
  },
  // Cities the student is open to work in (set from the Student Portal)
  preferredLocations: {
    type: [String],
    default: []
  },
  // Documents the student uploads from the Student Portal (My Documents).
  // Files live in S3 under student-documents/<studentId>/ (private — opened only
  // through the API); HR verifies or rejects each one.
  documents: {
    type: [{
      docType: { type: String, default: 'other' },
      label: { type: String, default: '' },
      fileName: { type: String, default: '' },
      mimeType: { type: String, default: '' },
      fileSize: { type: Number, default: 0 },
      storageKey: { type: String, default: '' },
      status: { type: String, enum: ['Submitted', 'Verified', 'Rejected'], default: 'Submitted' },
      remark: { type: String, default: '' },
      uploadedAt: { type: Date, default: Date.now },
      reviewedBy: { type: String, default: '' },
      reviewedAt: { type: Date, default: null }
    }],
    default: []
  },
  certificates: {
    type: [Object],
    default: []
  },
  receipts: {
    type: [Object],
    default: []
  },
  rewardPoints: {
    type: Number,
    default: 0
  },
  // TF Connect social profile: gender (from the admission / enquiry record; picks the
  // default avatar) and the profile picture the student uploads (S3 key)
  gender: {
    type: String,
    default: ''
  },
  // Student digital/uploaded signature (PNG data URL) reflected on the Registration Form PDF.
  // A whole image per student — NOT loaded by list queries (select: false); the
  // registration form code asks for it by name ('+studentSignature' / FORM_SELECT).
  studentSignature: {
    type: String,
    default: '',
    select: false
  },
  // Registration Form PDF stored in AWS S3 (utils/registrationFormStore.js): the
  // current copy + earlier versions (a new one is stored when the form's details change)
  registrationForm: {
    key: { type: String, default: '' },
    size: { type: Number, default: 0 },
    generatedAt: { type: Date, default: null },
    generatedBy: { type: String, default: '' },
    hash: { type: String, default: '' },
    version: { type: String, default: '' }
  },
  registrationFormHistory: {
    type: [{ key: String, size: Number, generatedAt: Date, generatedBy: String, hash: String, version: String, _id: false }],
    default: [],
    select: false // only the Form PDF button needs it
  },
  profilePhoto: {
    key: { type: String, default: '' },
    updatedAt: { type: Date, default: null }
  },
  // Short TF Connect bio the student writes (no phone numbers / emails / links)
  socialBio: {
    type: String,
    default: '',
    maxlength: 150
  },
  // Student Portal preferences the student sets themselves (My Profile / Payments / Classes):
  // privacy { wall, rank, dir, alumni, offers }, feeReminders { whatsapp, email, app }, notebook (text)
  portalPrefs: {
    type: Object,
    default: {}
  },
  // Student agreements accepted in the portal (text kept as signed)
  agreements: {
    type: [{ version: String, title: String, text: String, acceptedAt: Date, ip: String }],
    default: []
  },
  // Chapter-wise practice from the question bank: { "<subject>::<topic>": { done, correct } }
  practiceStats: {
    type: Object,
    default: {}
  },
  // Automatic fee reminders already sent (one entry per due date + stage) — see utils/feeReminders.js
  feeReminderLog: {
    type: [{ key: String, due: String, stage: Number, balance: Number, at: Date, channels: [String] }],
    default: []
  },
  interviews: {
    type: [Object],
    default: []
  },
  placementCompany: {
    type: String,
    default: ''
  },
  placementRole: {
    type: String,
    default: ''
  },
  placementPackage: {
    type: String,
    default: ''
  },
  placementStage: {
    type: Number,
    default: 0
  },
  // ---- WiseApp Onboarding & Class Allocation Sync ----
  introSessionCompleted: {
    type: Boolean,
    default: false
  },
  whatsappGroupAdded: {
    type: Boolean,
    default: false
  },
  whatsappGroupName: {
    type: String,
    default: ''
  },
  classAllocationSynced: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

// Placement stage is always derived here, whichever route wrote the student
studentSchema.pre('save', function (next) {
  const changes = derivePlacementFields(this);
  Object.entries(changes).forEach(([k, v]) => this.set(k, v));
  next();
});
studentSchema.post('findOneAndUpdate', async function (res) {
  try {
    const doc = await this.model.findOne(this.getQuery());
    if (!doc) return;
    const changes = derivePlacementFields(doc);
    if (!Object.keys(changes).length) return;
    await this.model.updateOne({ _id: doc._id }, { $set: changes });
    if (res && typeof res.set === 'function' && String(res._id) === String(doc._id)) res.set(changes);
  } catch (e) {
    console.warn('placement stage sync failed:', e.message);
  }
});

studentSchema.index({ createdAt: -1 });
studentSchema.index({ updatedAt: -1 }); // what changed since the last look (utils/trainingStudents.js)
studentSchema.index({ branch: 1, statusGroup: 1, createdAt: -1 });
studentSchema.index({ statusGroup: 1, createdAt: -1 });
studentSchema.index({ hrName: 1, createdAt: -1 });
studentSchema.index({ trainerId: 1, createdAt: -1 });
studentSchema.index({ handoverStatus: 1, createdAt: -1 });
studentSchema.index({ phone: 1 });
// Indexed phone / email lookup keys (duplicate checks, bulk upload, portal login)
addContactKeys(studentSchema);
// Hot filters: batch pages / tests / live classes, lead link, trainer desks
studentSchema.index({ batchName: 1 });
studentSchema.index({ batchId: 1 });
// Duplicate transaction-ID check on the registration form (payment screenshot)
studentSchema.index({ paymentReference: 1 });
studentSchema.index({ leadId: 1 });
studentSchema.index({ email: 1 });
// HR dashboard, branch desk, leaderboard & fee filters
studentSchema.index({ counselorAssigned: 1, createdAt: -1 });
studentSchema.index({ counselor: 1, createdAt: -1 });
studentSchema.index({ counselorName: 1, createdAt: -1 });
studentSchema.index({ allocatedTo: 1, createdAt: -1 });
studentSchema.index({ leadBranch: 1, createdAt: -1 });
studentSchema.index({ location: 1, createdAt: -1 });
studentSchema.index({ registeredAt: -1 });
studentSchema.index({ admissionDate: -1 });
studentSchema.index({ feeStatus: 1 });
studentSchema.index({ pendingBalance: 1 });
// CCCP Certification page: newest first, with every field the exam stage needs, so stage
// counts and stage pages are answered from the index alone (routes/cccpStudents.js)
studentSchema.index({
  createdAt: -1, _id: -1, certified: 1, examStatus: 1, feeStatus: 1, trainerRecommendation: 1, syllabusCompleted: 1,
  examApprovalStatus: 1, examApprovedByTrainer: 1, readinessScore: 1, mockScore: 1, mockInterview: 1, studentId: 1
}, { name: 'cccp_exam_stage' });
studentSchema.index({
  placementStage: 1, handoverStatus: 1, attendancePct: 1, mockScore: 1, trainerRecommendation: 1, jobReadyStatus: 1,
  resumeStatus: 1, videoIntroStatus: 1, studentId: 1, _id: 1
}, { name: 'cccp_placement_stage' });

// Scoreboard / Toppers match students by this month's fee receipts ($or with
// registeredAt / createdAt) — without these the whole $or falls back to a full scan
studentSchema.index({ 'receipts.date': 1 });
studentSchema.index({ 'receipts.at': 1 });

// Landing / Admin totals: counted from the index alone (GET /stats/students)
studentSchema.index({
  statusGroup: 1, placementStatus: 1, placementStage: 1, jobReadyStatus: 1, isPlacementReady: 1, syllabusCompleted: 1
}, { name: 'stats_counts' });

// Email Logins window: the whole list comes from this index, not from the full records
// (same fields as FIELDS in routes/studentLoginEmails.js)
studentSchema.index({
  createdAt: -1, _id: -1, name: 1, studentId: 1, email: 1, course: 1, statusGroup: 1, hrName: 1, counselorAssigned: 1, allocatedTo: 1,
  counselor: 1, counselorName: 1, bookedBy: 1, createdBy: 1, assignedTo: 1, spokenBy: 1, branch: 1, leadBranch: 1, location: 1, addedByBranch: 1
}, { name: 'login_email_list' });

export default mongoose.models.Student || mongoose.model('Student', studentSchema);
