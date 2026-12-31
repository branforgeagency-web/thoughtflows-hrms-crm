import mongoose from 'mongoose';

// A module of one course (see SyllabusCourse.js)
const syllabusModuleSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    folder: { type: String, default: '' }, // exam folder (utils/feeAccess.js); '' = by its name
    published: { type: Boolean, default: true }, // students see it once the course is published too
    order: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null }, // deleted by Admin after students took its tests: hidden, results kept
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

syllabusModuleSchema.index({ courseId: 1, nameKey: 1 }, { unique: true });

export default mongoose.models.SyllabusModule || mongoose.model('SyllabusModule', syllabusModuleSchema);
