import mongoose from 'mongoose';

const billingDealSchema = new mongoose.Schema({
  deal: {
    type: String,
    required: true
  },
  type: {
    type: String,
    default: 'Campus'
  },
  amount: {
    type: Number,
    default: 0
  },
  status: {
    type: String,
    default: 'Payment Pending'
  },
  invoiceDate: String,
  paidDate: String,
  notes: String,
  branch: { type: String, default: '' } // set when a franchise partner adds it; empty = Head Office
}, {
  timestamps: true
});

billingDealSchema.index({ status: 1, updatedAt: 1 }); // Master Home: pending and overdue billing
billingDealSchema.index({ createdAt: -1 });

export default mongoose.models.BillingDeal || mongoose.model('BillingDeal', billingDealSchema);
