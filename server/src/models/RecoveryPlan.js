import mongoose from 'mongoose';

// Recovery plan for a weak student (assessment average or mock interview below
// 60%) or a student who missed topics. The trainer sets weak topics, actions
// and a review date; the outcome score closes the plan.
const recoveryPlanSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    studentName: { type: String, default: '' },
    batch: { type: String, default: '' },
    course: { type: String, default: '' },
    trainerId: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    reason: { type: String, default: '' },
    baselineAssessment: { type: Number, default: null },
    baselineMock: { type: Number, default: null },
    targetScore: { type: Number, default: 70 },
    weakTopics: { type: [String], default: [] },
    actions: {
      type: [{ text: String, done: { type: Boolean, default: false }, doneAt: Date }],
      default: []
    },
    reviewDate: { type: String, default: '' },
    status: { type: String, enum: ['active', 'completed', 'escalated', 'closed'], default: 'active' },
    outcomeScore: { type: Number, default: null },
    outcomeNote: { type: String, default: '' },
    log: { type: [{ at: { type: Date, default: Date.now }, by: String, text: String }], default: [] },
    createdBy: { type: String, default: '' }
  },
  { timestamps: true }
);

recoveryPlanSchema.index({ studentId: 1, status: 1 });
recoveryPlanSchema.index({ trainerId: 1, status: 1 });

export default mongoose.models.RecoveryPlan || mongoose.model('RecoveryPlan', recoveryPlanSchema);
