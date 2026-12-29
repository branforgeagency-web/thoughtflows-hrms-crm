// Daily limit of the "Email Logins" window, for the whole academy together. A new sender that
// mails thousands at once is paused by Amazon SES, so raise it slowly (LOGIN_EMAIL_DAILY_LIMIT)
// and only while the bounce rate in SES stays low.
import EmailDay from '../models/EmailDay.js';

export const loginEmailLimit = () => {
  const raw = String(process.env.LOGIN_EMAIL_DAILY_LIMIT ?? '').trim();
  const n = Number(raw);
  return raw === '' || !Number.isFinite(n) || n < 0 ? 100 : Math.floor(n);
};
export const istDay = (at = Date.now()) => new Date(at + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

export async function loginEmailsLeft() {
  const row = await EmailDay.findOne({ day: istDay() }).select('logins').lean();
  return Math.max(0, loginEmailLimit() - (row?.logins || 0));
}

// Takes one of today's emails before sending. → the day it was taken from, or '' when none is left.
// Counted in the database in one step, so several people or servers can't go over the limit together.
export async function takeLoginEmail() {
  const day = istDay();
  const limit = loginEmailLimit();
  if (limit < 1) return '';
  for (let i = 0; i < 5; i += 1) {
    try {
      await EmailDay.findOneAndUpdate({ day, logins: { $lt: limit } }, { $inc: { logins: 1 } }, { upsert: true });
      return day;
    } catch (e) {
      if (e?.code !== 11000) throw e;
      // The day's row exists: either the limit is reached, or someone else just created it
      const row = await EmailDay.findOne({ day }).select('logins').lean();
      if (row && row.logins >= limit) return '';
    }
  }
  return '';
}
export const giveBackLoginEmail = (day) => EmailDay.updateOne({ day, logins: { $gt: 0 } }, { $inc: { logins: -1 } });
