import mongoose from 'mongoose';

const trainingFolderSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: '' },
    order: { type: Number, default: null }, // place among the folders beside it, set by dragging; none = after those, by name
    // Courses whose trainers (and students, when forStudents) get this folder's files by themselves.
    // Not set = as the folder above it · [] = nobody by course (see routes/lmsAccess.js)
    courses: { type: [String], default: undefined },
    forStudents: { type: Boolean, default: undefined },
    createdBy: { type: String, default: '' },
    createdById: { type: String, default: '' }
  },
  { timestamps: true }
);

export default mongoose.models.TrainingFolder || mongoose.model('TrainingFolder', trainingFolderSchema);
