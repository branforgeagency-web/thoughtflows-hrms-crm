import mongoose from 'mongoose';

// A student asks to sit in on another batch's class of their own course
// (e.g. to catch up a missed topic or attend at a different time). The batch's
// trainer accepts or rejects; only an accepted request lets the student join
// that batch's live class on that date. Both sides are notified.
const classJoinRequestSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    studentName: { type: String, default: '' },
    studentBatch: { type: String, default: '' }, // their own batch
    course: { type: String, default: '' },
    // The class they want to attend
    batch: { type: String, required: true },
    batchKey: { type: String, required: true },
    trainerId: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    branch: { type: String, default: '' },
    mode: { type: String, default: '' },
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    startMin: { type: Number, default: null },
    endMin: { type: Number, default: null },
    message: { type: String, default: '' }, // why they want to join
    status: { type: String, enum: ['pending', 'accepted', 'rejected', 'cancelled'], default: 'pending' },
    reply: { type: String, default: '' }, // trainer's note
    decidedBy: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    joinedAt: { type: Date, default: null },
    sessionId: { type: String, default: '' }
  },
  { timestamps: true }
);

classJoinRequestSchema.index({ studentId: 1, date: -1 });
classJoinRequestSchema.index({ trainerId: 1, status: 1, date: 1 });
classJoinRequestSchema.index({ batchKey: 1, date: 1, status: 1 });

export default mongoose.models.ClassJoinRequest || mongoose.model('ClassJoinRequest', classJoinRequestSchema);
