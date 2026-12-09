import mongoose from 'mongoose';

const hrTargetSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    target: { type: Number, required: true, default: 0 },
    achieved: { type: Number, default: 0 },
    unit: { type: String, default: 'Count' },
    period: { type: String, enum: ['today', 'week', 'month'], default: 'today' },
    assignedTo: { type: String, default: 'All HR' },
    departmentCode: { type: String, default: 'DEP-HR-001' },
    assignedBy: { type: String, default: '' },
    // Monthly task allocation (Branch Head / HR Department Head → branch HRs)
    month: { type: String, default: '' },        // "YYYY-MM" the task is for
    metric: { type: String, default: 'custom' }, // admissions | fees | demos | calls | leads | custom
    branch: { type: String, default: '' },       // branch the task was assigned for ("All HR" of this branch)
    notes: { type: String, default: '' },
    // metric "daily": per-day target with alternatives — the HR meets the day by
    // completing ANY one option, e.g. [{calls:60},{admissions:5},{calls:40,admissions:2}]
    options: { type: [{ _id: false, calls: { type: Number, default: 0 }, admissions: { type: Number, default: 0 } }], default: [] },
    // metric "daily" (newer): several tasks per day that must ALL be done,
    // e.g. [{metric:'calls',count:60},{metric:'admissions',count:2},{metric:'demos',count:3}]
    dailyTasks: { type: [{ _id: false, metric: { type: String, default: '' }, count: { type: Number, default: 0 } }], default: [] },
    // Manual progress for "custom" tasks, logged by the HR: { hr, date "YYYY-MM-DD", count }
    entries: { type: [{ hr: String, date: String, count: Number, at: Date }], default: [] }
  },
  { timestamps: true }
);

hrTargetSchema.index({ period: 1, createdAt: -1 });
hrTargetSchema.index({ assignedTo: 1, period: 1, createdAt: -1 });
hrTargetSchema.index({ month: 1, branch: 1, createdAt: -1 });

export default mongoose.models.HrTarget || mongoose.model('HrTarget', hrTargetSchema);
