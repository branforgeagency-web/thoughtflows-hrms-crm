import mongoose from 'mongoose';

// Test Package — several Test Series combined into one bundle and assigned to
// chosen students. A student in an Active package sees every Published series in
// it (in addition to the series that match their own course). Levelled /
// "allocated students only" tests inside a series still need their allocation.
const testPackageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    seriesIds: { type: [String], default: [] },
    students: {
      type: [{ studentId: String, by: String, at: { type: Date, default: Date.now } }],
      default: []
    },
    status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

testPackageSchema.index({ 'students.studentId': 1, status: 1 });
testPackageSchema.index({ seriesIds: 1, status: 1 });

export default mongoose.models.TestPackage || mongoose.model('TestPackage', testPackageSchema);
