import mongoose from 'mongoose';

// First-class Batch entity grouping students under one assigned trainer,
// course, and scheduled time slot (recommended 10–15 students per batch).
const batchSchema = new mongoose.Schema(
  {
    batchCode: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    batchName: {
      type: String,
      required: true,
      trim: true
    },
    batchKey: {
      type: String,
      required: true,
      unique: true
    },
    course: {
      type: String,
      required: true,
      trim: true
    },
    trainerId: {
      type: String,
      required: true,
      trim: true
    },
    trainerName: {
      type: String,
      required: true,
      trim: true
    },
    scheduledTime: {
      type: String,
      required: true,
      trim: true
    },
    mode: {
      type: String,
      enum: ['Online', 'Classroom'],
      default: 'Online'
    },
    branch: {
      type: String,
      default: '',
      trim: true
    },
    days: {
      type: String,
      default: 'Weekdays',
      trim: true
    },
    startDate: {
      type: String,
      default: ''
    },
    // Last class day (YYYY-MM-DD, inclusive). Blank = runs until marked Completed.
    endDate: {
      type: String,
      default: ''
    },
    minStudents: {
      type: Number,
      default: 10
    },
    maxStudents: {
      type: Number,
      default: 15
    },
    status: {
      type: String,
      enum: ['Forming', 'Active', 'Completed', 'Archived'],
      default: 'Active'
    },
    notes: {
      type: String,
      default: ''
    },
    // Trainers who take this batch one after another (Anatomy → CPT …). trainerId /
    // trainerName above are always the trainer of the ACTIVE stage. Empty = one
    // trainer for the whole batch. See routes/batchStages.js.
    stages: {
      type: [{
        name: { type: String, required: true },
        trainerId: { type: String, required: true },
        trainerName: { type: String, default: '' },
        branch: { type: String, default: '' },
        modules: { type: [String], default: [] }, // last stage: empty = all remaining modules
        status: { type: String, enum: ['pending', 'active', 'completed'], default: 'pending' },
        startedAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        handedOverBy: { type: String, default: '' },
        note: { type: String, default: '' },
        readyNotifiedAt: { type: Date, default: null }
      }],
      default: []
    },
    handoverLog: {
      type: [{
        at: { type: Date, default: Date.now },
        by: String,
        action: String, // 'handover' | 'undo'
        fromStage: String,
        toStage: String,
        fromTrainerId: String,
        fromTrainerName: String,
        toTrainerId: String,
        toTrainerName: String,
        note: String
      }],
      default: []
    },
    createdBy: {
      type: String,
      default: ''
    },
    updatedBy: {
      type: String,
      default: ''
    }
  },
  { timestamps: true }
);

batchSchema.index({ trainerId: 1, course: 1, scheduledTime: 1 });
batchSchema.index({ status: 1 });
batchSchema.index({ batchKey: 1 });
batchSchema.index({ createdAt: -1 });
batchSchema.index({ 'stages.trainerId': 1 });

export default mongoose.models.Batch || mongoose.model('Batch', batchSchema);
