import mongoose from 'mongoose';

// The master syllabus for a COURSE (not a batch) — one canonical curriculum list
// that applies to every batch of that course. Only the Head of Trainer may add,
// remove, rename or reorder these modules (enforced server-side via
// isHeadOfTrainerUser); ordinary trainers can only view this list and tick off
// per-batch progress against it (see BatchSyllabus, which stores done/doneAt per
// batch but no longer accepts new module names from trainers).
// track, hours, days, skip come from the Course Master (utils/syllabusPlan.js): they give the day number
const syllabusModules = [{ name: String, topics: { type: [String], default: [] }, track: String, hours: Number, days: Number, skip: Number }];

const courseSyllabusSchema = new mongoose.Schema(
  {
    course: { type: String, required: true },
    courseKey: { type: String, required: true }, // course name with punctuation/case removed
    // Published syllabus — the list every batch of the course is tracked against
    modules: {
      type: syllabusModules,
      default: []
    },
    // Head / Manager work on a draft; nothing changes for trainers until they publish
    draftModules: {
      type: syllabusModules,
      default: undefined
    },
    status: { type: String, enum: ['draft', 'published'], default: 'published' },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: String, default: '' },
    publishedVersion: { type: Number, default: 0 },
    updatedBy: { type: String, default: '' },
    // Trainers who may see this syllabus (set by the Head of Training / Trainer Managers)
    allocatedTo: {
      type: [{ _id: false, trainerId: String, trainerName: String, at: Date, by: String }],
      default: []
    },
    // Trainers a leader took this syllabus away from: not given back automatically
    notFor: { type: [String], default: [] }
  },
  { timestamps: true }
);

courseSyllabusSchema.index({ courseKey: 1 }, { unique: true });

export default mongoose.models.CourseSyllabus || mongoose.model('CourseSyllabus', courseSyllabusSchema);
