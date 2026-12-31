import mongoose from 'mongoose';

// Course Master: one list of sessions shared by several courses (e.g. Inpatient: CCS, CIC, IP-DRG).
// Each session is written once; marks[i] says how columns[i] takes it (utils/syllabusPlan.js).
// plans: which portal courses get the syllabus of a column, for freshers and for experienced.
// Sending it to the courses writes their CourseSyllabus DRAFT; publishing stays in Course Syllabus.
const sessionSchema = new mongoose.Schema(
  {
    module: { type: String, required: true },
    subject: { type: String, required: true },
    topics: { type: String, default: '' }, // "Topics covered", as written
    hours: { type: Number, default: 2 }, // 0 = not a class (revision, mock exam, final)
    days: { type: Number, default: 1 }, // revision can take 10 days
    kind: { type: String, default: '' }, // Teaching, Hands-on …
    ppt: { type: String, default: '' }, // deck link: only here, never sent to trainers or students
    fresherOnly: { type: Boolean, default: false },
    marks: { type: [String], default: [] }
  },
  { _id: false }
);
const syllabusMasterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    columns: { type: [String], default: [] },
    sessions: { type: [sessionSchema], default: [] },
    plans: { type: [{ _id: false, column: String, fresher: Boolean, courses: { type: [String], default: [] } }], default: [] },
    rev: { type: Number, default: 1 }, // two people editing at once: the second save is refused
    sentAt: { type: Date, default: null },
    sentBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);
syllabusMasterSchema.index({ nameKey: 1 }, { unique: true });

export default mongoose.models.SyllabusMaster || mongoose.model('SyllabusMaster', syllabusMasterSchema);
