import mongoose from 'mongoose';
import { addContactKeys } from '../utils/contactKeys.js';

const studentLeadSchema = new mongoose.Schema({
  fullName: {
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
    default: ''
  },
  age: {
    type: String,
    default: ''
  },
  gender: {
    type: String,
    default: ''
  },
  location: {
    type: String,
    default: ''
  },
  education: {
    type: String,
    default: ''
  },
  passoutYear: {
    type: String,
    default: ''
  },
  branch: {
    type: String,
    default: ''
  },
  course: {
    type: String,
    default: ''
  },
  sourceId: {
    type: String,
    default: ''
  },
  // Which month this enquiry belongs to (bulk uploads are done batch-by-batch,
  // one month's sheet at a time) — "YYYY-MM". Lets HR filter the pipeline by
  // month regardless of when the sheet was actually uploaded.
  enquiryMonth: {
    type: String,
    default: ''
  },
  // Exact enquiry date ("YYYY-MM-DD") when the sheet itself has a Date column —
  // more precise than enquiryMonth, which is derived from this when present.
  enquiryDate: {
    type: String,
    default: ''
  },
  sourceName: {
    type: String,
    default: ''
  },
  sourceTier: {
    type: String,
    default: ''
  },
  // Marketing campaign the lead came from (CAM-...) — drives campaign CPL / ROI
  campaignCode: {
    type: String,
    default: ''
  },
  sourceBadge: {
    type: String,
    default: ''
  },
  category: {
    type: String,
    default: ''
  },
  stage: {
    type: String,
    enum: [
      'new',
      'contacted',
      'demo_booked',
      'demo_attended',
      'fee_followup',
      'admitted',
      'closed',
      'not_mentioned',
      'Not Mentioned'
    ],
    default: 'new'
  },
  status: {
    type: String,
    enum: ['pending', 'in_progress', 'completed', 'cancelled'],
    default: 'pending'
  },
  counselorAssigned: {
    type: String,
    default: ''
  },
  followUpDate: {
    type: String,
    default: ''
  },
  followUpTime: {
    type: String,
    default: ''
  },
  followUpNote: {
    type: String,
    default: ''
  },
  // "date time" of the follow-up whose reminder was already sent (utils/followUpReminders.js)
  followUpReminderKey: {
    type: String,
    default: ''
  },
  followUpStatus: {
    type: String,
    default: ''
  },
  callCount: {
    type: Number,
    default: 0
  },
  lastCallTime: {
    type: Date
  },
  // Mode of the latest contact from the call form: Call | Message | WhatsApp Message | WhatsApp Call
  lastContactMode: {
    type: String,
    default: ''
  },
  demoBookedDate: {
    type: String
  },
  budget: {
    type: String,
    default: ''
  },
  batchTiming: {
    type: String,
    default: ''
  },
  currentRole: {
    type: String,
    default: ''
  },
  experienceYrs: {
    type: String,
    default: ''
  },
  decisionStatus: {
    type: String,
    default: ''
  },
  timeIn: {
    type: String,
    default: ''
  },
  fetchedBy: {
    type: String,
    default: ''
  },
  allocatedTo: {
    type: String,
    default: ''
  },
  // Who put this lead in, and from which branch. A branch's HR can add a lead
  // for another branch (e.g. Kerala → Gandhipuram); the Branch Head /
  // Business Lead desk of BOTH branches shows it.
  addedBy: {
    type: String,
    default: ''
  },
  addedByBranch: {
    type: String,
    default: ''
  },
  addedVia: {
    type: String, // 'single' (Add Lead form — branch chosen on purpose) | 'bulk'
    default: ''
  },
  // Re-added even though the mobile/email was already registered: the HR's reason
  // and a snapshot of the record it duplicated (who had it, when).
  duplicateReason: {
    type: String,
    default: ''
  },
  duplicateOf: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  // Moved from one HR to another (e.g. the HR was relieved): last move + full history
  previousCounselor: {
    type: String,
    default: ''
  },
  transferredAt: {
    type: Date
  },
  transferredBy: {
    type: String,
    default: ''
  },
  transferHistory: {
    type: [mongoose.Schema.Types.Mixed],
    default: []
  },
  spokenBy: {
    type: String,
    default: ''
  },
  // Set when the admission made from this lead was deleted: the leftover lead
  // then no longer blocks the same number as a "duplicate" for other HRs.
  admissionRemovedAt: { type: Date, default: null },
  admissionRemovedStudentId: { type: String, default: '' },
  // Student ID created when this lead was admitted (guards double admission)
  admittedStudentId: {
    type: String,
    default: ''
  },
  notes: {
    type: String,
    default: ''
  },
  // Student referral: the enrolled student who referred this lead. When the
  // lead is admitted the referrer is credited reward points once.
  referredByStudentId: {
    type: String,
    default: ''
  },
  referredByName: {
    type: String,
    default: ''
  },
  referralRewarded: {
    type: Boolean,
    default: false
  },
  whatsappMessages: [{
    id: String,
    sender: { type: String, enum: ['counselor', 'student', 'system'], default: 'counselor' },
    senderName: { type: String, default: '' },
    text: { type: String, default: '' },
    time: { type: String, default: '' },
    status: { type: String, enum: ['sent', 'delivered', 'read'], default: 'read' },
    mediaUrl: { type: String, default: '' },
    mediaType: { type: String, default: '' },
    mediaName: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  }]
}, {
  timestamps: true
});

studentLeadSchema.index({ createdAt: -1 });
// Founders Desk lead counts: answered from this index alone (routes/foundersDesk.js)
studentLeadSchema.index({ createdAt: 1, branch: 1, counselorAssigned: 1, allocatedTo: 1, stage: 1, followUpDate: 1, sourceName: 1 }, { name: 'founders_leads' });
studentLeadSchema.index({ branch: 1, stage: 1, createdAt: -1 });
studentLeadSchema.index({ stage: 1, createdAt: -1 });
studentLeadSchema.index({ counselorAssigned: 1, createdAt: -1 });
studentLeadSchema.index({ enquiryMonth: 1, createdAt: -1 });
studentLeadSchema.index({ phone: 1 });
studentLeadSchema.index({ email: 1 });
// Indexed phone / email lookup keys (duplicate checks, bulk upload, lead matching)
addContactKeys(studentLeadSchema);
// Admission link + allocation desks
studentLeadSchema.index({ admittedStudentId: 1 });
studentLeadSchema.index({ allocatedTo: 1, createdAt: -1 });
studentLeadSchema.index({ updatedAt: -1 });
// HR dashboard pipeline, follow-ups, ownership & filter-bar indexes
studentLeadSchema.index({ followUpDate: 1, stage: 1 });
studentLeadSchema.index({ counselorAssigned: 1, stage: 1, createdAt: -1 });
studentLeadSchema.index({ allocatedTo: 1, stage: 1, createdAt: -1 });
studentLeadSchema.index({ counselorAssigned: 1, followUpDate: 1 });
studentLeadSchema.index({ allocatedTo: 1, followUpDate: 1 });
studentLeadSchema.index({ admittedStudentId: 1, stage: 1, createdAt: -1 });
studentLeadSchema.index({ spokenBy: 1, createdAt: -1 });
studentLeadSchema.index({ hrName: 1, createdAt: -1 });
studentLeadSchema.index({ counselor: 1, createdAt: -1 });
studentLeadSchema.index({ counselorName: 1, createdAt: -1 });
studentLeadSchema.index({ addedBy: 1, createdAt: -1 });
studentLeadSchema.index({ addedByBranch: 1, createdAt: -1 });
studentLeadSchema.index({ addedVia: 1, branch: 1, createdAt: -1 });
studentLeadSchema.index({ course: 1 });
studentLeadSchema.index({ sourceName: 1 });
studentLeadSchema.index({ sourceBadge: 1 });

// Marketing campaign attribution and student-portal referrals
// Lead totals by stage and campaign, counted from the index alone (GET /stats/leads)
studentLeadSchema.index({ stage: 1, campaignCode: 1, sourceName: 1 }, { name: 'stats_counts' });
studentLeadSchema.index({ campaignCode: 1, createdAt: -1 });
studentLeadSchema.index({ referredByStudentId: 1 }, { sparse: true });

export default mongoose.models.StudentLead || mongoose.model('StudentLead', studentLeadSchema);
