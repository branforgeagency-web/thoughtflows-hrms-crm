import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  timestamp: {
    type: String,
    default: () => new Date().toISOString().replace('T', ' ').slice(0, 19)
  },
  user: {
    type: String,
    required: true
  },
  action: {
    type: String,
    required: true
  },
  category: {
    type: String,
    default: 'General'
  },
  severity: {
    type: String,
    default: 'Info'
  },
  ip: {
    type: String,
    default: ''
  },
  details: String
}, {
  timestamps: true
});

auditLogSchema.index({ createdAt: -1 }); // Admin audit log (latest 100)

export default mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
