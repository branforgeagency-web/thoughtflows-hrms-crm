// One-time "set your password" link for student logins, so no email carries a password.
// Only a hash of the link's code is stored. It works once, for 7 days, and only for student logins.
import crypto from 'crypto';
import User from '../models/User.js';
import { hashPassword, normalizeDept } from '../middleware/auth.js';
import { studentLoginUrl } from './studentLoginEmail.js';

export const LINK_DAYS = 7;
const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

// → { url, fields }: save `fields` on the User, put `url` in the email.
// The code is after the #, which browsers never send to a server, so it stays out of server logs.
export function newPasswordLink() {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    url: `${studentLoginUrl()}#set-password=${token}`,
    fields: { loginLinkHash: hashOf(token), loginLinkExpires: new Date(Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000) }
  };
}

const BAD_LINK = 'This link has already been used or has expired. Sign in with your password, or ask your ThoughtFlows counsellor for a new link.';
async function userOf(token) {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) return null;
  const user = await User.findOne({ loginLinkHash: hashOf(token), loginLinkExpires: { $gt: new Date() } })
    .select('name email role department status active').lean();
  if (!user || normalizeDept(user.department, user.role) !== 'student') return null;
  if (/inactive|disabled|suspended|relieved/i.test(user.status || '') || user.active === false) return null;
  return user;
}

export function registerStudentPasswordLinkRoutes(router) {
  // Whose link is this (shown on the page)
  router.post('/auth/student-link/check', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const user = await userOf(req.body?.token);
      if (!user) return res.status(410).json({ error: BAD_LINK });
      res.json({ name: user.name, email: user.email });
    } catch (e) {
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  router.post('/auth/student-link/set', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const password = req.body?.password;
      if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) return res.status(400).json({ error: 'Use a password of 8 to 72 characters.' });
      if (password !== password.trim()) return res.status(400).json({ error: 'The password cannot start or end with a space.' });
      const user = await userOf(req.body?.token);
      if (!user) return res.status(410).json({ error: BAD_LINK });
      // The hash is matched again, so the same link can't be used twice at the same moment
      const done = await User.updateOne(
        { _id: user._id, loginLinkHash: hashOf(req.body.token) },
        { $set: { password: await hashPassword(password) }, $unset: { loginLinkHash: '', loginLinkExpires: '' } }
      );
      if (!done.modifiedCount) return res.status(410).json({ error: BAD_LINK });
      res.json({ ok: true, email: user.email });
    } catch (e) {
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });
}
