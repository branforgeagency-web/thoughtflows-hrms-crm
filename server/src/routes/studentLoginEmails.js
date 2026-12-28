import Student from '../models/Student.js';
import User from '../models/User.js';
import { normalizeDept } from '../middleware/auth.js';
import { mailInfo } from '../utils/mailer.js';
import { sendStudentLoginEmail, studentLoginUrl, isRealStudentEmail } from '../utils/studentLoginEmail.js';

// HR → Admitted Students → "Email Logins": send every admitted student their Student
// Portal link, email and password. The browser sends a few students per request, so a
// long list never times out and can be stopped and continued. User.loginEmailedAt marks
// who already got it, so nobody is mailed twice.
const MAX_PER_CALL = 20;
const AT_ONCE = 4;
const FIELDS = 'name studentId email course statusGroup hrName counselorAssigned allocatedTo counselor counselorName bookedBy createdBy assignedTo spokenBy branch leadBranch location addedByBranch createdAt';
const mailOf = (st) => String(st?.email || '').trim().toLowerCase();
const isEncrypted = (v) => /^\$2[aby]\$/.test(String(v || '')); // can't be read back

export function registerStudentLoginEmailRoutes(router, d) {
  const allowed = (req) => ['hr', 'admin', 'leadership'].includes(normalizeDept(req.user?.department, req.user?.role));

  // Why this student can't be mailed ('' = can)
  const problemOf = (email, user) => {
    if (!isRealStudentEmail(email)) return email ? 'Email address is not valid' : 'No email address';
    if (!user) return 'No login yet. Use Reset login on this student';
    if (normalizeDept(user.department, user.role) !== 'student') return 'This email belongs to a staff login';
    if (/inactive|disabled|suspended|relieved/i.test(user.status || '') || user.active === false) return 'Login is switched off';
    if (!user.password || isEncrypted(user.password)) return "Password can't be read. Use Reset login on this student";
    return '';
  };

  // The students this person may see and change, newest first, one row per email address
  async function rowsFor(req, ids = null) {
    await d.ensureStaffNamesLoaded();
    const scope = await d.studentRoleScope(req, {});
    const and = [...(await d.fastStudentScope(req, scope)), ...(ids ? [{ _id: { $in: ids } }] : [])];
    const students = (await Student.find(and.length ? { $and: and } : {}).select(FIELDS).sort({ createdAt: -1 }).lean())
      .filter((st) => d.ownsStudent(req, st));
    const users = await User.find({ email: { $in: [...new Set(students.map(mailOf).filter(Boolean))] } })
      .select('email password status active role department loginEmailedAt').lean();
    const byEmail = new Map(users.map((u) => [String(u.email).toLowerCase(), u]));
    const seen = new Set();
    const rows = [];
    for (const st of students) {
      const email = mailOf(st);
      if (email && seen.has(email)) continue;
      if (email) seen.add(email);
      const user = byEmail.get(email);
      rows.push({ st, email, user, problem: problemOf(email, user) });
    }
    return rows;
  }

  router.get('/students/login-emails', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (!allowed(req)) return res.status(403).json({ error: 'Only HR, Admin and Leadership can email student logins.' });
      const rows = await rowsFor(req);
      res.json({
        ...mailInfo(),
        portalUrl: studentLoginUrl(),
        students: rows.map(({ st, email, user, problem }) => ({
          id: String(st._id), name: st.name || '', studentId: st.studentId || '', email,
          group: st.statusGroup === 'placed' || st.statusGroup === 'on_hold' ? st.statusGroup : 'in_course',
          problem, sentAt: (!problem && user.loginEmailedAt) || null
        }))
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // One sample with made-up details, to see how the email looks before sending
  router.post('/students/login-emails/test', async (req, res) => {
    try {
      if (!allowed(req)) return res.status(403).json({ error: 'Only HR, Admin and Leadership can email student logins.' });
      const to = String(req.body?.to || '').trim().toLowerCase();
      if (!isRealStudentEmail(to)) return res.status(400).json({ error: 'Type a correct email address.' });
      const r = await sendStudentLoginEmail({ name: 'Sample Student', email: to, password: 'SAMPLE-ONLY', studentId: 'SAMPLE', course: 'CPC', admitted: true });
      if (!r.sent) return res.status(502).json({ error: `Not sent: ${r.reason}` });
      res.json({ sent: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // body: { ids: [student _id], againBefore?: ISO time } → { results: [{ id, sent, reason }], stop }
  // againBefore: also mail students whose last email is older than this time (Send again)
  router.post('/students/login-emails', async (req, res) => {
    try {
      if (!allowed(req)) return res.status(403).json({ error: 'Only HR, Admin and Leadership can email student logins.' });
      const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter((x) => /^[0-9a-f]{24}$/i.test(x)))];
      if (!ids.length) return res.status(400).json({ error: 'Select at least one student.' });
      if (ids.length > MAX_PER_CALL) return res.status(400).json({ error: `Send up to ${MAX_PER_CALL} at a time.` });
      const again = req.body?.againBefore ? new Date(req.body.againBefore) : null;
      if (again && Number.isNaN(again.getTime())) return res.status(400).json({ error: 'Wrong time.' });

      const rows = await rowsFor(req, ids);
      const results = [];
      let stop = '';
      const one = async ({ st, email, user, problem }) => {
        const id = String(st._id);
        if (problem) return results.push({ id, sent: false, reason: problem });
        if (stop) return; // not tried: stays "to send"
        // Claimed first, so two people pressing Send together can't mail a student twice
        const now = new Date();
        const claim = await User.updateOne(
          { _id: user._id, password: user.password, $or: [{ loginEmailedAt: null }, ...(again ? [{ loginEmailedAt: { $lt: again } }] : [])] },
          { $set: { loginEmailedAt: now } }
        );
        if (!claim.modifiedCount) return results.push({ id, sent: false, already: true, reason: 'Already emailed' });
        const mail = await sendStudentLoginEmail({ name: st.name, email, password: user.password, studentId: st.studentId, course: st.course, admitted: true });
        if (mail.sent) return results.push({ id, sent: true, at: now });
        await User.updateOne({ _id: user._id, loginEmailedAt: now }, { $set: { loginEmailedAt: user.loginEmailedAt || null } });
        // Daily limit used up, wrong key, blocked sender: every next one would fail too
        if (mail.stop) stop = mail.reason;
        else results.push({ id, sent: false, reason: mail.reason });
      };
      for (let i = 0; i < rows.length && !stop; i += AT_ONCE) await Promise.all(rows.slice(i, i + AT_ONCE).map(one));
      res.json({ results, stop });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}
