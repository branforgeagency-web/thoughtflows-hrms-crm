import mongoose from 'mongoose';

// Test Package — tests of one or more courses (Test Series) in one bundle, given to
// enrolled students. Students get tests only through a package they are enrolled in,
// or that opens for them by their fee payment (utils/testPackages.js). Levelled / "allocated students only" tests inside a
// package still need their allocation. status Active = "Published" on screen.
const testPackageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    // The tests in the package. Missing on older packages = every test of seriesIds.
    testIds: { type: [String], default: undefined },
    seriesIds: { type: [String], default: [] }, // courses of those tests
    // Titles inside the package, each with its own tests (testIds above = all of them together).
    // partPaid: students who paid only a part of the fee get this title too (feeRule).
    // Empty on older packages = one title with every test.
    sections: {
      type: [{ _id: false, title: { type: String, default: '' }, testIds: { type: [String], default: [] }, partPaid: { type: Boolean, default: false } }],
      default: []
    },
    // Given by fees, without enrolling anyone: students of these courses get every title once
    // the fee is fully paid, and only the partPaid titles from partPct % of the fee.
    // Worked out from the fee record each time (utils/testPackages.js), never stored per student.
    feeRule: {
      on: { type: Boolean, default: false },
      courses: { type: [String], default: [] },
      partPct: { type: Number, default: 50 }
    },
    excluded: { type: [String], default: [] }, // taken out by hand: the fee rule skips them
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
testPackageSchema.index({ 'feeRule.on': 1, status: 1 });
testPackageSchema.index({ seriesIds: 1, status: 1 });
testPackageSchema.index({ testIds: 1, status: 1 });

export default mongoose.models.TestPackage || mongoose.model('TestPackage', testPackageSchema);
