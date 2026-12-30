import mongoose from 'mongoose';

// The syllabus checklist for one batch. Students see the progress on their
// dashboard; each newly completed module notifies the batch.
//
// Module handover: the batch's own trainer usually teaches every module, but
// the Head of Trainer / Trainer Manager can assign the remaining modules to a
// trainer from another branch. Each module then records who it is assigned to,
// who actually completed it, from which branch, and the sessions taken for it.
const moduleSessionSchema = new mongoose.Schema(
  {
    date: { type: String, default: '' }, // YYYY-MM-DD (IST)
    trainerId: { type: String, default: '' },
    trainerName: { type: String, default: '' },
    branch: { type: String, default: '' },
    sessionId: { type: String, default: '' }, // LiveClassSession id when the class was online
    source: { type: String, default: '' } // 'attendance' | 'manual'
  },
  { _id: false }
);

const completedTopicSchema = new mongoose.Schema(
  {
    name: { type: String, default: '' },
    doneAt: { type: Date, default: Date.now },
    doneBy: { type: String, default: '' },
    sessionId: { type: String, default: '' }
  },
  { _id: false }
);

const moduleSchema = new mongoose.Schema({
  name: String,
  topics: { type: [String], default: [] },
  completedTopics: { type: [completedTopicSchema], default: [] },
  done: { type: Boolean, default: false },
  doneAt: Date,
  doneBy: String,
  // Who completed it (trainer id + branch the sessions were conducted from)
  doneByTrainerId: { type: String, default: '' },
  doneBranch: { type: String, default: '' },
  // Class day it was finished (YYYY-MM-DD, IST): only students present that day get it. '' = marked before this rule
  creditDay: { type: String, default: '' },
  // Handover — set when a leader assigns this module to a (usually other-branch) trainer
  assignedTrainerId: { type: String, default: '' },
  assignedTrainerName: { type: String, default: '' },
  assignedBranch: { type: String, default: '' },
  assignedAt: { type: Date, default: null },
  assignedBy: { type: String, default: '' },
  assignmentNote: { type: String, default: '' },
  sessions: { type: [moduleSessionSchema], default: [] }
});

const batchSyllabusSchema = new mongoose.Schema(
  {
    batch: { type: String, required: true },
    batchKey: { type: String, required: true }, // batch name with punctuation/case removed
    course: { type: String, default: '' },
    trainerId: { type: String, default: '' }, // the batch's own (primary) trainer
    trainerName: { type: String, default: '' },
    trainerBranch: { type: String, default: '' },
    updatedBy: { type: String, default: '' },
    modules: { type: [moduleSchema], default: [] },
    // Audit trail of every module handover (assign / reassign / return)
    assignmentLog: {
      type: [{
        at: { type: Date, default: Date.now },
        by: String,
        action: String, // 'assigned' | 'returned'
        modules: [String],
        fromTrainerId: String,
        fromTrainerName: String,
        fromBranch: String,
        toTrainerId: String,
        toTrainerName: String,
        toBranch: String,
        note: String
      }],
      default: []
    }
  },
  { timestamps: true }
);

batchSyllabusSchema.index({ batchKey: 1 }, { unique: true });
// Guest-trainer lookups: "which batches have modules assigned to me?"
batchSyllabusSchema.index({ 'modules.assignedTrainerId': 1 });

export default mongoose.models.BatchSyllabus || mongoose.model('BatchSyllabus', batchSyllabusSchema);
