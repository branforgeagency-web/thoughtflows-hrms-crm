import mongoose from 'mongoose';

// Topic-based allocation: one trainer teaches one topic to students of several
// batches (any branch) in a single combined online class, instead of each batch's
// own trainer teaching the same topic separately. Created by the Head of Trainer,
// Managers or TLs from the Topic Allocation planner.
const topicClassPlanSchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    topic: { type: String, required: true },
    topicKey: { type: String, default: '' },
    course: { type: String, default: '' },
    level: { type: String, default: '' },
    language: { type: String, default: '' },
    startMin: { type: Number, required: true }, // minutes from midnight IST
    endMin: { type: Number, required: true },
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    batches: {
      type: [{
        batch: String,
        batchKey: String,
        trainerId: String,
        trainerName: String,
        branch: String,
        students: Number,
        startMin: Number,
        attendanceSaved: { type: Boolean, default: false }
      }],
      default: []
    },
    students: { type: Number, default: 0 },
    hoursSaved: { type: Number, default: 0 },
    status: { type: String, enum: ['planned', 'live', 'completed', 'cancelled'], default: 'planned' },
    sessionId: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
    createdBy: { type: String, default: '' },
    cancelledBy: { type: String, default: '' },
    cancelReason: { type: String, default: '' }
  },
  { timestamps: true }
);

topicClassPlanSchema.index({ date: 1, status: 1 });
topicClassPlanSchema.index({ trainerId: 1, date: -1 });
topicClassPlanSchema.index({ 'batches.batchKey': 1, date: 1 });
topicClassPlanSchema.index({ 'batches.trainerId': 1, date: -1 });

export default mongoose.models.TopicClassPlan || mongoose.model('TopicClassPlan', topicClassPlanSchema);
