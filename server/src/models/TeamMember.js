import mongoose from 'mongoose';

const teamMemberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    role: { type: String, default: 'Staff' },
    departmentCode: { type: String, required: true },
    branchName: String,
    assigned: { type: Number, default: 0 },
    completed: { type: Number, default: 0 },
    pending: { type: Number, default: 0 },
    quality: { type: Number, default: null },
    available: { type: Boolean, default: true },
    // Day the 'not available' flag was set (YYYY-MM-DD). The flag only means
    // "on leave" for that one day; dated leaves use the Approval from/to range.
    unavailableOn: { type: String, default: '' },
    shift: { type: String, default: 'general' },
    weeklySchedule: { type: mongoose.Schema.Types.Mixed, default: null },
    monthlySchedule: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: true }
);

teamMemberSchema.index({ name: 1 });
teamMemberSchema.index({ departmentCode: 1, branchName: 1 });
teamMemberSchema.index({ departmentCode: 1, available: 1 });

export default mongoose.models.TeamMember || mongoose.model('TeamMember', teamMemberSchema);
