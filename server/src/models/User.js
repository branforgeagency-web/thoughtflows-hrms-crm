import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  username: {
    type: String,
    default: '',
    trim: true,
    lowercase: true
  },
  phone: {
    type: String,
    default: ''
  },
  password: {
    type: String,
    required: true
  },
  role: {
    type: String,
    default: 'Staff'
  },
  department: {
    type: String,
    default: 'Medical Coding Faculty'
  },
  branch: {
    type: String,
    default: ''
  },
  // Branch Head / Business Lead looking after more than one branch: the extra
  // branches (besides `branch`, their home branch). They switch between them
  // on their desk; every branch-limited screen then follows the chosen one.
  managedBranches: {
    type: [String],
    default: []
  },
  // Training org-chart assignment (Head of Trainer settable) — which zone a
  // Trainer Manager/TL covers, and which Manager a Trainer TL reports to.
  zone: {
    type: String,
    default: ''
  },
  zoneLabel: {
    type: String,
    default: ''
  },
  managerId: {
    type: String,
    default: ''
  },
  managerName: {
    type: String,
    default: ''
  },
  status: {
    type: String,
    default: 'Active'
  },
  lastLogin: {
    type: String,
    default: 'Never'
  },
  initials: {
    type: String,
    default: 'TF'
  },
  // Employee photo (small JPEG data URL, resized in the browser). select:false keeps it
  // out of every user list — ask for it with .select('+photo') where it is shown.
  photo: {
    type: String,
    default: '',
    select: false
  },
  // Personal details the employee keeps up to date from "My Profile" (navbar).
  // The login name above stays as it is (leads, admissions and targets are
  // matched on it); fullName is the name as on their documents.
  profile: {
    fullName: { type: String, default: '' },
    dateOfJoining: { type: String, default: '' }, // YYYY-MM-DD
    dob: { type: String, default: '' },
    gender: { type: String, default: '' },
    bloodGroup: { type: String, default: '' },
    maritalStatus: { type: String, default: '' },
    fatherName: { type: String, default: '' },
    nativePlace: { type: String, default: '' },
    currentAddress: { type: String, default: '' },
    permanentAddress: { type: String, default: '' },
    alternatePhone: { type: String, default: '' },
    personalEmail: { type: String, default: '' },
    qualification: { type: String, default: '' },
    languages: { type: String, default: '' },
    previousExperience: { type: String, default: '' },
    emergencyContactName: { type: String, default: '' },
    emergencyContactRelation: { type: String, default: '' },
    emergencyContactPhone: { type: String, default: '' },
    updatedAt: { type: Date, default: null },
    updatedBy: { type: String, default: '' } // Admin's name when Admin made the last change, '' = the employee
  },
  avatarBg: {
    type: String,
    default: 'bg-indigo-600'
  },
  // Student logins: when the welcome email with these login details was last sent.
  // Cleared by Reset login, because the emailed password no longer works.
  loginEmailedAt: {
    type: Date,
    default: null
  },
  // One-time "set your password" link in the login email (utils/studentPasswordLink.js)
  loginLinkHash: {
    type: String,
    select: false
  },
  loginLinkExpires: {
    type: Date,
    select: false
  },
  // Day (YYYY-MM-DD) this HR last got their list of follow-ups due (utils/followUpReminders.js)
  followUpDigestDate: {
    type: String,
    default: ''
  },
  createdFrom: {
    type: String,
    default: ''
  },
  active: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

userSchema.index({ department: 1, active: 1, status: 1 });
userSchema.index({ branch: 1, active: 1 });
userSchema.index({ role: 1, active: 1 });
userSchema.index({ loginLinkHash: 1 }, { sparse: true });
userSchema.index({ createdAt: -1 }); // Admin → User Accounts list order
// Lists of all users come from this index alone, without opening the records (each holds a photo):
// utils/staffDirectory.js and the Email Logins window
userSchema.index({ email: 1, name: 1, role: 1, department: 1, branch: 1, status: 1, active: 1, loginEmailedAt: 1, _id: 1 }, { name: 'user_list' });

// Bumped on every write to users, so cached user lists (Admin → User Accounts) know they are stale
let userWriteVersion = 0;
export const userDataVersion = () => userWriteVersion;
// The same, but only when something in the shared staff list changed (utils/staffDirectory.js):
// a sign-in or a new photo does not make every page read all users again
let staffWriteVersion = 0;
export const staffDataVersion = () => staffWriteVersion;
const LISTED = ['name', 'email', 'role', 'department', 'branch', 'status', 'active'];
userSchema.pre('save', function noteListed(next) {
  this.$locals.listedChanged = this.isNew || LISTED.some((f) => this.isModified(f));
  next();
});
userSchema.post('save', (doc) => { if (doc?.$locals?.listedChanged !== false) staffWriteVersion += 1; });
['insertMany', 'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndReplace'].forEach((op) => userSchema.post(op, () => { staffWriteVersion += 1; }));

const bump = () => {
  userWriteVersion += 1;
  // New / removed logins change which trainers appear in trainer lists
  import('./Trainer.js').then((m) => m.resetCredentialedTrainers?.()).catch(() => {});
};
['save', 'insertMany', 'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndReplace'].forEach((op) => userSchema.post(op, bump));

export default mongoose.models.User || mongoose.model('User', userSchema);
