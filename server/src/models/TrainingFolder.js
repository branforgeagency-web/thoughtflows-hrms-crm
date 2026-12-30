import mongoose from 'mongoose';

const trainingFolderSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: '' },
    order: { type: Number, default: null }, // place among the folders beside it, set by dragging; none = after those, by name
    createdBy: { type: String, default: '' },
    createdById: { type: String, default: '' }
  },
  { timestamps: true }
);

export default mongoose.models.TrainingFolder || mongoose.model('TrainingFolder', trainingFolderSchema);
