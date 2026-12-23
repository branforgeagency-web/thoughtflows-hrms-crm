import mongoose from 'mongoose';

// The CCCP team's working lists (they were Google Sheets before): job openings,
// candidates sent to each interview, students placed and certifications cleared.
// Rows come from the app or from the sheet import; `key` stops an import from adding
// the same row twice, and `editedAt` stops it from overwriting a row changed in the app.
const S = { type: String, default: '' };
const common = {
  key: { type: String, required: true, unique: true },
  source: { type: String, enum: ['app', 'sheet'], default: 'app' },
  year: { type: Number, required: true },
  month: { type: Number, default: 0 }, // 1–12, 0 = not known
  sheet: S,
  studentId: S, // portal student, matched by mobile number
  addedBy: S,
  editedBy: S,
  editedAt: { type: Date, default: null }
};
const person = { name: { type: String, required: true }, phone: S, altPhone: S };
const make = (name, fields, indexes = []) => {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = new mongoose.Schema({ ...common, ...fields }, { timestamps: true });
  schema.index({ year: 1, month: 1 });
  indexes.forEach((i) => schema.index(i));
  return mongoose.model(name, schema);
};

// Sheet rows deleted in the app, so the next import does not bring them back
export const RemovedSheetRow = mongoose.models.CccpRemovedSheetRow || mongoose.model('CccpRemovedSheetRow', new mongoose.Schema({ key: { type: String, required: true, unique: true }, removedBy: S }, { timestamps: true }));

export const JobOpening = make('CccpJobOpening', {
  date: S, company: { type: String, required: true }, location: S, speciality: S, description: S, experience: S, stream: S, certified: S, venue: S,
  interviewDate: S, interviewTime: S, salary: S, openings: S, mode: S, shift: S, bond: S, deadline: S, taName: S, status: { type: String, default: 'Open' },
  branch: S // set when a franchise partner adds it; empty = Head Office
}, [{ status: 1 }]);

export const InterviewSchedule = make('CccpInterviewSchedule', {
  ...person, email: S, qualification: S, passedOut: S, stream: S, certified: S, branch: S, course: S, joinMonth: S, joinYear: S,
  company: { type: String, required: true }, companyNote: S, location: S, openingId: S, openingDate: S, interviewDate: S, taContact: S,
  status: { type: String, default: 'Shortlisted' }, statusNote: S, rejectReason: S, statusDate: S, followUpDate: S, spokenBy: S, resume: S, remarks: S
}, [{ phone: 1 }, { followUpDate: 1 }, { openingId: 1 }]);

export const PlacedStudent = make('CccpPlacedStudent', {
  ...person, date: S, branch: S, listedBranch: S, certified: S, experience: S, company: S, placedBy: S, course: S, joinMonth: S, joinYear: S, hrName: S, taName: S,
  photo: S, review: S, instaId: S, post: S, canva: S, joiningStatus: S, joiningNote: S, scheduleId: S
}, [{ phone: 1 }, { scheduleId: 1 }]);

export const CertificationCleared = make('CccpCertificationCleared', {
  ...person, date: S, branch: S, joinMonth: S, joinYear: S, hrName: S, course: S, certification: S, percentage: { type: Number, default: null }, experience: S, instaId: S
}, [{ phone: 1 }]);

// Each bulk update of student records from the tracker, with the old values so it can be undone
export const TrackerStudentSync = mongoose.models.CccpTrackerStudentSync || mongoose.model('CccpTrackerStudentSync', new mongoose.Schema({
  by: S, count: { type: Number, default: 0 }, undoneAt: { type: Date, default: null }, undoneBy: S,
  items: { type: [new mongoose.Schema({ student: mongoose.Schema.Types.ObjectId, before: Object, after: Object }, { _id: false })], default: [] }
}, { timestamps: true, minimize: false }));
