import mongoose from 'mongoose';

// A course given to a student: opens its whole syllabus (see SyllabusCourse.js)
const studentCourseSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    studentId: { type: String, required: true }, // Student.studentId (TF code)
    active: { type: Boolean, default: true }, // false = revoked; results are kept
    auto: { type: Boolean, default: false }, // given by the fee paid (utils/feeAccess.js)
    autoOff: { type: Boolean, default: false }, // taken back by the same rule; staff taking it back is final
    suspended: { type: Boolean, default: false }, // paused for now
    startsOn: { type: String, default: '' }, // YYYY-MM-DD (IST), '' = at once
    expiresOn: { type: String, default: '' }, // last day with access, '' = no end
    assignedBy: { type: String, default: '' },
    assignedAt: { type: Date, default: Date.now },
    removedBy: { type: String, default: '' },
    removedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

studentCourseSchema.index({ courseId: 1, studentId: 1 }, { unique: true });
studentCourseSchema.index({ studentId: 1, active: 1 });
studentCourseSchema.index({ assignedAt: -1 });

export default mongoose.models.StudentCourse || mongoose.model('StudentCourse', studentCourseSchema);
