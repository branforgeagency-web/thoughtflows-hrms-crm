import mongoose from 'mongoose';

// A topic of one module (see SyllabusCourse.js). Each topic has exactly one TopicTest.
const syllabusTopicSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    moduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusModule', required: true },
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    folder: { type: String, default: '' }, // exam folder (utils/feeAccess.js); '' = by its name
    published: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null }, // deleted by Admin after students took its tests: hidden, results kept
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

syllabusTopicSchema.index({ moduleId: 1, nameKey: 1 }, { unique: true });
syllabusTopicSchema.index({ courseId: 1 });

export default mongoose.models.SyllabusTopic || mongoose.model('SyllabusTopic', syllabusTopicSchema);
