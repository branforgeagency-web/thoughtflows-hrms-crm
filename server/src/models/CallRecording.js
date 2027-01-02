import mongoose from 'mongoose';

const callRecordingSchema = new mongoose.Schema({
  leadId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentLead'
  },
  studentId: {
    type: String,
    default: '',
    index: true
  },
  studentMongoId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Student'
  },
  leadName: {
    type: String,
    required: true
  },
  leadPhone: {
    type: String,
    required: true
  },
  counselorName: {
    type: String,
    default: ''
  },
  counselorPhone: {
    type: String,
    default: ''
  },
  callSid: {
    type: String,
    default: ''
  },
  durationSeconds: {
    type: Number,
    default: 0
  },
  outcome: {
    type: String,
    default: 'Follow-up Needed'
  },
  // Purpose of the call, picked by the HR on upload (utils/callCategories.js):
  // new_enquiry | follow_up | demo_visit | fees_collection | student_support | other.
  // '' = not given (phone sync, dialler, older uploads) → the AI works it out.
  // The AI scores the call with this type's own scorecard.
  callCategory: {
    type: String,
    enum: ['', 'new_enquiry', 'follow_up', 'demo_visit', 'fees_collection', 'student_support', 'other'],
    default: ''
  },
  // Who set callCategory: 'hr' = picked on upload / changed by staff,
  // 'ai' = not given, so the AI worked it out and saved it after analysing the call
  callCategorySource: {
    type: String,
    enum: ['', 'hr', 'ai'],
    default: ''
  },
  notes: {
    type: String,
    default: ''
  },
  audioUrl: {
    type: String,
    default: ''
  },
  // Recording audio lives in AWS S3 ('amplify'), identified by storageKey.
  // 'external' means audioUrl is a link hosted by the telephony provider.
  // 'local' is LEGACY ONLY — recordings written to this server's own
  // (ephemeral) /recordings/<file> disk route before the move to S3. Nothing
  // writes 'local' any more; it stays in the enum so old rows still load.
  storageKey: {
    type: String,
    default: ''
  },
  storageUrl: {
    type: String,
    default: ''
  },
  storageProvider: {
    type: String,
    enum: ['amplify', 'external', 'local'],
    default: 'amplify'
  },
  isDeleted: {
    type: Boolean,
    default: false,
    index: true
  },
  // The audio file could not be found in S3 (seen on playback, AI analysis or a storage check).
  // Cleared when the file is uploaded again for this recording.
  storageMissing: {
    type: Boolean,
    default: false
  },
  storageCheckedAt: {
    type: Date
  },
  source: {
    type: String,
    enum: ['knowlarity', 'exotel', 'edesy', 'browser_mic', 'uploaded', 'phone_upload', 'phone_sync', 'manual_upload'],
    default: 'browser_mic'
  },
  // Phone-sync: original file name on the counsellor's phone (used to skip duplicates)
  originalFileName: {
    type: String,
    default: ''
  },
  // Size of the audio file in bytes: two different calls can have the same file name
  fileSize: {
    type: Number,
    default: 0
  },
  // 'ai' when the student's name / number was picked up from the call by the AI
  // (bulk-synced recordings arrive with only a file name)
  leadNameSource: { type: String, default: '' },
  // When the call actually happened (parsed from the phone's file name)
  recordedAt: {
    type: Date
  },
  // AI call analysis (utils/callAnalysis.js): status, score, area scores, summary,
  // what went well / to improve, candidate interest, next action, transcript.
  // Left unset until the analysis runs (the worker looks for a missing ai.status).
  ai: {
    type: mongoose.Schema.Types.Mixed
  },
  // Manual audit by the HR's Team Lead / Branch Head / Business Lead:
  // score, verdict, checklist, strengths, improvements, action items, by, at,
  // acknowledgedAt + hrReply when the HR reads it
  audit: {
    type: mongoose.Schema.Types.Mixed
  }
}, {
  timestamps: true
});

callRecordingSchema.index({ isDeleted: 1, createdAt: -1 });
// Founders Desk call counts: answered from this index alone, without reading the transcripts (routes/foundersDesk.js)
callRecordingSchema.index({
  createdAt: 1, isDeleted: 1, counselorName: 1, recordedAt: 1, durationSeconds: 1, leadId: 1, leadPhone: 1,
  'ai.candidate.phone': 1, 'ai.status': 1, 'ai.connection': 1, 'ai.detectedCategory': 1, 'ai.category': 1
}, { name: 'founders_calls' });
callRecordingSchema.index({ counselorName: 1, isDeleted: 1, createdAt: -1 });
callRecordingSchema.index({ leadId: 1, createdAt: -1 });
callRecordingSchema.index({ 'ai.status': 1, createdAt: -1 });
callRecordingSchema.index({ 'ai.category': 1, createdAt: -1 });

// Telephony webhooks look up the recording by callSid on every call event
callRecordingSchema.index({ callSid: 1 });
callRecordingSchema.index({ originalFileName: 1, counselorName: 1 });

export default mongoose.models.CallRecording || mongoose.model('CallRecording', callRecordingSchema);
