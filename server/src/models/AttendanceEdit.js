import mongoose from 'mongoose';

// Admin's correction of one employee's attendance for one day. Kept apart from the
// automatic login / logout record (Attendance), so the original is never lost and
// "Restore automatic" always works. Empty / null field = use the automatic value.
const attendanceEditSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    employeeName: { type: String, default: '' },
    nameKey: { type: String, default: '' },
    // false when another employee has the same name: then only the email may match
    nameUnique: { type: Boolean, default: false },
    date: { type: String, required: true }, // YYYY-MM-DD
    // Present · Half day · Absent · Week off · Holiday · Leave · Half-day leave (leaveType = code of the leave policy)
    status: { type: String, enum: ['', 'P', 'HD', 'A', 'WO', 'H', 'L', 'HL'], default: '' },
    leaveType: { type: String, default: '' },
    loginMin: { type: Number, default: null }, // minutes after midnight, IST
    logoutMin: { type: Number, default: null },
    breakMinutes: { type: Number, default: null },
    breakBase: { type: Number, default: 0 }, // recorded break when edited; later breaks still add up
    late: { type: String, enum: ['', 'yes', 'no'], default: '' },
    note: { type: String, default: '' },
    editedBy: { type: String, default: '' },
    editedAt: { type: Date, default: null },
    history: {
      type: [{ _id: false, by: String, byEmail: String, at: Date, action: String, status: String, leaveType: String, loginMin: Number, logoutMin: Number, breakMinutes: Number, late: String, note: String }],
      default: []
    }
  },
  { timestamps: true }
);

attendanceEditSchema.index({ email: 1, date: 1 }, { unique: true });
attendanceEditSchema.index({ date: 1 });

export default mongoose.models.AttendanceEdit || mongoose.model('AttendanceEdit', attendanceEditSchema);
