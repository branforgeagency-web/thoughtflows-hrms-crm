import mongoose from 'mongoose';

// A package of courses in Tests → Courses & Tests: "Inpatient" holds CCS, CIC, IP-DRG.
// A course belongs to one package (SyllabusCourse.packageId). Only a grouping: students still get each
// course by itself. Not the old Test Package (TestPackage.js).
const coursePackageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    description: { type: String, default: '' },
    order: { type: Number, default: 0 },
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);
coursePackageSchema.index({ nameKey: 1 }, { unique: true });

export default mongoose.models.CoursePackage || mongoose.model('CoursePackage', coursePackageSchema);
