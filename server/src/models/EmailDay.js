import mongoose from 'mongoose';

// How many "Email Logins" emails went out on each day (Indian date), for the daily limit
const emailDaySchema = new mongoose.Schema({
  day: { type: String, required: true, unique: true }, // YYYY-MM-DD
  logins: { type: Number, default: 0 }
}, { timestamps: true });

export default mongoose.models.EmailDay || mongoose.model('EmailDay', emailDaySchema);
