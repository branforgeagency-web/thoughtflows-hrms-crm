import mongoose from 'mongoose';

const approvalSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    description: String,
    kind: { type: String, default: 'General Approval' },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'forwarded'], default: 'pending' },
    departmentCode: { type: String, required: true },
    branchName: String,
    requestedBy: String,
    decidedBy: String,
    decidedAt: Date,
    // The record this approval acts on (e.g. a marketing creative) — the
    // decision is written back to it so both dashboards stay in step
    refType: { type: String, default: '' },
    refId: { type: String, default: '' },
    // Leave requests (e.g. Trainer Manager / TL leave, decided by the Department Head of Training)
    leaveFrom: { type: String, default: '' },
    leaveTo: { type: String, default: '' },
    leaveType: { type: String, default: '' },
    requesterRole: { type: String, default: '' }
  },
  { timestamps: true }
);

// Pending-approval counts on every leadership/admin load; creative ↔ approval link
approvalSchema.index({ status: 1, createdAt: -1 });
approvalSchema.index({ refType: 1, refId: 1 });

export default mongoose.models.Approval || mongoose.model('Approval', approvalSchema);
