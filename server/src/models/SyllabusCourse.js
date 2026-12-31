import mongoose from 'mongoose';

// Package → Course → Module → Topic → Test → Questions, the same five collections for every course.
//   CoursePackage · SyllabusCourse · SyllabusModule ("subject" on screen) · SyllabusTopic
//   TopicContent (PDFs, videos) · TopicTest (one per topic) · TopicQuestion
//   StudentCourse (who has the course) · TopicContentView · TopicTestAttempt · TopicTestAnswer
// Routes: routes/courseBuilder.js, courseContent.js, courseLearning.js. Separate from CourseSyllabus (the trainers' tick-off list)
// and from Test Series, which work as before.
const syllabusCourseSchema = new mongoose.Schema(
  {
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: 'CoursePackage', default: null }, // null = made before packages, not placed yet
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true }, // name without case / extra spaces: no course twice
    forCourses: { type: [String], default: [] }, // portal courses whose students get it by their fees; empty = by its own name
    code: { type: String, default: '', trim: true },
    description: { type: String, default: '' },
    duration: { type: String, default: '' }, // as the academy says it: "45 days"
    published: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null }, // deleted by Admin after students took its tests: hidden, results kept
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

syllabusCourseSchema.index({ nameKey: 1 }, { unique: true });

export default mongoose.models.SyllabusCourse || mongoose.model('SyllabusCourse', syllabusCourseSchema);
