import mongoose from 'mongoose';

// HR Portal requests raised by staff:
//   ijp        Internal Job Promotion request — no target role; only when the person meets
//              BOTH the service-time and target-achievement rules (same as increments)
//              pending_hr → shortlisted (under review) → approved | rejected  (old records: selected)
//   increment  Salary increment request
//              pending_head → pending_hr → approved | rejected
//   grievance  Raising an issue — goes straight to the HR Department Head / Admin (never the reporting head)
//              open → in_review → resolved | closed
// Any of them can be withdrawn (cancelled) by the employee while still open.
const decisionSchema = new mongoose.Schema(
  { by: String, byEmail: String, at: Date, note: String, action: String },
  { _id: false }
);

const hrPortalRequestSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['ijp', 'grievance', 'increment'], required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    userId: { type: String, default: '' },
    employeeName: { type: String, required: true },
    department: { type: String, default: '' }, // normalised (hr, training …)
    role: { type: String, default: '' },
    branch: { type: String, default: '' },
    status: { type: String, required: true },

    // IJP = promotion request (no role ladder); their eligibility at the time is kept
    // with it. targetRole / targetRoleLabel are only on old records and never shown.
    currentRoleLabel: { type: String, default: '' },
    targetRole: { type: String, default: '' }, // tl | branch_head | business_lead | dept_head
    targetRoleLabel: { type: String, default: '' },
    performance: { type: mongoose.Schema.Types.Mixed, default: null },
    postingId: { type: String, default: '' },
    postingTitle: { type: String, default: '' },
    currentDetails: {
      designation: { type: String, default: '' },
      joiningDate: { type: String, default: '' },
      experience: { type: String, default: '' },
      reportingTo: { type: String, default: '' },
      notes: { type: String, default: '' }
    },
    achievements: { type: String, default: '' },
    responsibilities: { type: String, default: '' },

    // Grievance
    category: { type: String, default: '' },
    subject: { type: String, default: '' },
    description: { type: String, default: '' },
    priority: { type: String, enum: ['', 'low', 'medium', 'high'], default: '' },
    response: { type: String, default: '' },

    // Increment
    currentSalary: { type: Number, default: 0 }, // monthly gross at the time of the request
    requestedSalary: { type: Number, default: 0 },
    justification: { type: String, default: '' },
    approvedSalary: { type: Number, default: 0 },
    effectiveFrom: { type: String, default: '' }, // YYYY-MM

    headDecision: { type: decisionSchema, default: null },
    hrDecision: { type: decisionSchema, default: null },
    history: { type: [decisionSchema], default: [] }
  },
  { timestamps: true }
);

hrPortalRequestSchema.index({ email: 1, kind: 1, createdAt: -1 });
hrPortalRequestSchema.index({ kind: 1, status: 1, department: 1 });

export default mongoose.models.HrPortalRequest || mongoose.model('HrPortalRequest', hrPortalRequestSchema);
