import mongoose from 'mongoose';

// Money going out (and petty cash handed to a branch), entered by Accounts and approved by Admin.
// kind: expense | petty (cash given to a branch) | refund (to a student) | salary (payslips paid)
// Nothing counts in any total until it is approved.
const stepSchema = new mongoose.Schema({ by: String, at: Date, action: String, note: String }, { _id: false });

const accountEntrySchema = new mongoose.Schema({
  kind: { type: String, enum: ['expense', 'petty', 'refund', 'salary'], required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn'], default: 'pending' },
  day: { type: String, required: true }, // YYYY-MM-DD, the day the money moved
  amount: { type: Number, required: true, min: 1 },
  branch: { type: String, default: '' }, // branch name; '' = Head office
  category: { type: String, default: '' },
  paidTo: { type: String, default: '' },
  mode: { type: String, default: '' },
  reference: { type: String, default: '' },
  note: { type: String, default: '' },
  // refund
  studentId: { type: String, default: '' },
  studentName: { type: String, default: '' },
  // salary
  month: { type: String, default: '' },
  slips: { type: [{ _id: false, id: String, name: String, branch: String, net: Number }], default: undefined },
  requestedBy: { type: String, default: '' },
  decidedBy: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
  decisionNote: { type: String, default: '' },
  history: { type: [stepSchema], default: [] }
}, { timestamps: true });

accountEntrySchema.index({ status: 1, day: -1 });
accountEntrySchema.index({ kind: 1, day: -1 });

export default mongoose.models.AccountEntry || mongoose.model('AccountEntry', accountEntrySchema);
