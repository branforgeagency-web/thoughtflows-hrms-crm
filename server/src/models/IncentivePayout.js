import mongoose from 'mongoose';

// Extra-hour incentive for one trainer for one month:
// pending (generated from the Hours Scorecard) → approved → paid (or rejected)
const incentivePayoutSchema = new mongoose.Schema(
  {
    month: { type: String, required: true }, // YYYY-MM
    trainerId: { type: String, required: true },
    trainerName: { type: String, default: '' },
    branch: { type: String, default: '' },
    hours: { type: Number, default: 0 },
    targetHours: { type: Number, default: 90 },
    extraHours: { type: Number, default: 0 },
    rate: { type: Number, default: 0 },
    amount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'approved', 'paid', 'rejected'], default: 'pending' },
    note: { type: String, default: '' },
    approvedBy: { type: String, default: '' },
    approvedAt: { type: Date, default: null },
    paidBy: { type: String, default: '' },
    paidAt: { type: Date, default: null },
    paymentRef: { type: String, default: '' },
    generatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);
incentivePayoutSchema.index({ month: 1, trainerId: 1 }, { unique: true });
export default mongoose.models.IncentivePayout || mongoose.model('IncentivePayout', incentivePayoutSchema);
