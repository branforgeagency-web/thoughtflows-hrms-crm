import mongoose from 'mongoose';

const attendanceSchema = new mongoose.Schema(
  {
    branchName: { type: String, required: true },
    employeeName: { type: String, required: true },
    userEmail: { type: String, default: '' },
    date: { type: String, required: true }, // YYYY-MM-DD
    checkIn: String,
    checkOut: String,
    status: { type: String, enum: ['in', 'break', 'out', 'absent'], default: 'absent' },
    hoursWorked: { type: Number, default: 0 },
    // Break tracking (self clock-in from staff dashboards)
    breakMinutes: { type: Number, default: 0 },
    breakStartedAt: { type: Date, default: null },
    // The running break: what kind and how long it was planned for (Tea 15 · Lunch 30 · Personal 10 …)
    breakType: { type: String, default: '' },
    breakPlannedMins: { type: Number, default: 0 },
    // Every finished break today. source: 'button' (Resume) · 'away' (confirmed after being away) · 'close' (closed with the day)
    breakLog: {
      type: [{ type: { type: String, default: '' }, start: Date, end: Date, minutes: Number, source: { type: String, default: '' } }],
      default: []
    },
    department: { type: String, default: '' },
    // Training staff (auto login/logout attendance): trainer | part_time | tl | manager | head
    staffRole: { type: String, default: '' },
    trainerId: { type: String, default: '' },
    // How the day was opened / closed: 'login' | 'logout' | 'manual'
    startSource: { type: String, default: '' },
    endSource: { type: String, default: '' },
    // Part-time trainers: logout reminders already sent today (utils/partTimeLogoutReminder.js)
    logoutReminderStage: { type: Number, default: 0 },
    // Official work session tracking
    workStartTime: { type: Date, default: null },
    workEndTime: { type: Date, default: null },
    workingMinutes: { type: Number, default: 0 },
    sessionStatus: { 
      type: String, 
      enum: ['Not Started', 'In Progress', 'Completed', 'not_started', 'in_progress', 'completed'], 
      default: 'Not Started' 
    },
    // Geolocation tracking on login and logout
    loginLocation: {
      latitude: Number,
      longitude: Number,
      accuracy: Number,
      address: String,
      mapsUrl: String
    },
    loginAddress: { type: String, default: '' },
    loginTime: { type: Date, default: null },
    logoutLocation: {
      latitude: Number,
      longitude: Number,
      accuracy: Number,
      address: String,
      mapsUrl: String
    },
    logoutAddress: { type: String, default: '' },
    logoutTime: { type: Date, default: null },
    // Every login / logout location of the day (re-logins after lunch etc.) — the
    // first login location above is never overwritten
    locationLog: {
      type: [{ kind: String, at: Date, address: String, mapsUrl: String, latitude: Number, longitude: Number }],
      default: []
    }
  },
  { timestamps: true }
);

attendanceSchema.index({ branchName: 1, employeeName: 1, date: 1 }, { unique: true });
// Self-attendance / day views look up by date + name (no branch) — this keeps them off a collection scan
attendanceSchema.index({ date: 1, employeeName: 1 });

export default mongoose.models.Attendance || mongoose.model('Attendance', attendanceSchema);
