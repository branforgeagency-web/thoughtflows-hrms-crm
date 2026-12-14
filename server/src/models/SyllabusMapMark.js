import mongoose from 'mongoose';

// Manual correction on the Student Syllabus Map — the map is computed from the
// batch syllabus, class sessions and attendance; a trainer can override one
// cell (e.g. a student who covered a module in another batch's class).
const syllabusMapMarkSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    module: { type: String, required: true },
    status: { type: String, enum: ['completed', 'missed', 'revision', 'clear'], required: true },
    note: { type: String, default: '' },
    by: { type: String, default: '' },
    byId: { type: String, default: '' }
  },
  { timestamps: true }
);

syllabusMapMarkSchema.index({ studentId: 1, module: 1 }, { unique: true });

export default mongoose.models.SyllabusMapMark || mongoose.model('SyllabusMapMark', syllabusMapMarkSchema);
