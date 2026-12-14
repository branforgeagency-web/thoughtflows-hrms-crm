import mongoose from 'mongoose';

// Trainer requests desk: shift change, attendance correction, academic escalation.
// Decided by the Head of Training / Trainer Manager / Team Lead.
const trainerRequestSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['shift_change', 'attendance_correction', 'academic_escalation'], required: true },
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    branch: { type: String, default: '' },
    date: { type: String, default: '' },          // day it applies to (YYYY-MM-DD)
    toDate: { type: String, default: '' },        // shift change until
    currentShift: { type: String, default: '' },
    requestedShift: { type: String, default: '' },
    correction: { type: String, default: '' },    // attendance: what should be recorded (e.g. Login 9:05 / Logout 6:10)
    subject: { type: String, default: '' },       // escalation subject
    studentId: { type: String, default: '' },
    batch: { type: String, default: '' },
    priority: { type: String, enum: ['normal', 'high', 'urgent'], default: 'normal' },
    reason: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'resolved', 'withdrawn'], default: 'pending' },
    decidedBy: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '' }
  },
  { timestamps: true }
);
trainerRequestSchema.index({ trainerId: 1, createdAt: -1 });
trainerRequestSchema.index({ status: 1, createdAt: -1 });
export default mongoose.models.TrainerRequest || mongoose.model('TrainerRequest', trainerRequestSchema);
