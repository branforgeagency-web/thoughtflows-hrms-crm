import mongoose from 'mongoose';

// Requests a student raises from the portal. Academic ones (mock interview,
// trainer consultation) go to the allocated trainer; admin ones (fee query,
// payment link, profile edit, points redemption) go to the student's HR.
export const TRAINER_REQUEST_TYPES = ['mock_interview', 'consultation'];
export const HR_REQUEST_TYPES = ['fee_query', 'payment_link', 'profile_edit', 'redeem_points', 'exam_booking', 'break_request',
  // Student Portal "Explore" sections — each lands on the student's HR desk
  'course_enrollment', 'redeem_reward', 'convocation_registration', 'employment_verification',
  'success_story', 'alumni_connect', 'expert_application', 'franchise_application',
  // Career section: student applies to a hiring partner's opening
  'job_application',
  // A student reported a private chat message (Messages)
  'chat_report'];
// Requests that spend reward points (held while open, deducted when resolved)
// (redeem_reward spends merit points, which are derived from the academic record — see computeMerit)
export const POINT_REQUEST_TYPES = ['redeem_points'];

const studentRequestSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    studentName: { type: String, default: '' },
    course: { type: String, default: '' },
    batch: { type: String, default: '' },
    type: { type: String, enum: [...TRAINER_REQUEST_TYPES, ...HR_REQUEST_TYPES], required: true },
    audience: { type: String, enum: ['trainer', 'hr'], required: true },
    trainerId: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    hrName: { type: String, default: '' },
    subject: { type: String, default: '' },
    message: { type: String, default: '' },
    preferredDate: { type: String, default: '' },
    // Break request fields
    startDate: { type: String, default: '' },
    endDate: { type: String, default: '' },
    reasonCategory: { type: String, default: '' },
    documentName: { type: String, default: '' },
    documentMimeType: { type: String, default: '' },
    // Supporting documents live in AWS S3. `documentKey` is the object key and
    // `documentStorageUrl` a presigned link; `documentUrl` stays the API path
    // the dashboards link to.
    documentKey: { type: String, default: '' },
    documentStorageUrl: { type: String, default: '' },
    // DEPRECATED — legacy inline base64 bytes from before the S3-only move.
    // Nothing writes this any more; kept so older requests still open.
    documentData: { type: String, default: '', select: false },
    documentUrl: { type: String, default: '' },
    attemptNumber: { type: Number, default: 1 }, // For mock_interview: Attempt 1 (assessment) or Attempt 2 (improvement)
    details: { type: Object, default: {} },
    status: { type: String, enum: ['Open', 'Scheduled', 'Resolved', 'Declined'], default: 'Open' },
    scheduledFor: { type: String, default: '' },
    response: { type: String, default: '' },
    respondedBy: { type: String, default: '' },
    respondedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

studentRequestSchema.index({ studentId: 1, createdAt: -1 });
studentRequestSchema.index({ audience: 1, trainerId: 1, status: 1 });

export default mongoose.models.StudentRequest || mongoose.model('StudentRequest', studentRequestSchema);
