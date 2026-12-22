import mongoose from 'mongoose';

// Test Package — tests of one or more courses (Test Series) in one bundle, given to
// enrolled students. Students get tests only through a package they are enrolled in
// (utils/testPackages.js). Levelled / "allocated students only" tests inside a
// package still need their allocation. status Active = "Published" on screen.
const testPackageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    // The tests in the package. Missing on older packages = every test of seriesIds.
    testIds: { type: [String], default: undefined },
    seriesIds: { type: [String], default: [] }, // courses of those tests
    sortOrder: { type: Number, default: 0 }, // order in the student's list (lowest first)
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
testPackageSchema.index({ testIds: 1, status: 1 });

export default mongoose.models.TestPackage || mongoose.model('TestPackage', testPackageSchema);
