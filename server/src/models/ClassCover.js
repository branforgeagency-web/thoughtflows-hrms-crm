import mongoose from 'mongoose';

// A trainer is on approved leave, so one of their classes on one date is taken by
// another (free) trainer. The class card shows the substitute's name, and the
// substitute may start that batch's live class and mark its attendance that day.
const classCoverSchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD (IST)
    batch: { type: String, required: true },
    batchKey: { type: String, required: true },
    course: { type: String, default: '' },
    startMin: { type: Number, default: null },
    endMin: { type: Number, default: null },
    originalTrainerId: { type: String, required: true },
    originalTrainerName: { type: String, default: '' },
    coverTrainerId: { type: String, required: true },
    coverTrainerName: { type: String, default: '' },
    leaveId: { type: String, default: '' },
    assignedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

classCoverSchema.index({ date: 1, originalTrainerId: 1, batchKey: 1 }, { unique: true });
classCoverSchema.index({ coverTrainerId: 1, date: 1 });

export default mongoose.model('ClassCover', classCoverSchema);
