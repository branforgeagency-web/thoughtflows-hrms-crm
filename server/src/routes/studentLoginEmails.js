import Student from '../models/Student.js';
import User, { userDataVersion } from '../models/User.js';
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
const LIST_FIELDS = Object.fromEntries(FIELDS.split(' ').map((f) => [f, 1]));
const LIST_TTL_MS = 60 * 1000;

// Every student (only the fields above, newest first) and every login, read together and
// shared by everyone who opens the window. Kept for a minute, and dropped as soon as any
// login changes: a new admission, an email sent, Reset login. Passwords are not kept, only
// whether there is a readable one. Sending never uses this; it reads each student again.
let list = null; // { at, version, promise }
function readList() {
  const version = userDataVersion();
  if (list && list.version === version && Date.now() - list.at < LIST_TTL_MS) return list.promise;
  const mine = { at: Date.now(), version };
  mine.promise = Promise.all([
    // answered from the index "login_email_list" alone, without opening the full records
    Student.find({}, LIST_FIELDS).sort({ createdAt: -1 }).lean(),
    User.find({}).select('email password status active role department loginEmailedAt').lean()
  ]).then(([students, users]) => ({
    students,
    byEmail: new Map(users.map(({ password, ...u }) => [String(u.email).toLowerCase(), { ...u, password: !password || isEncrypted(password) ? '' : 'yes' }]))
  })).catch((e) => { if (list === mine) list = null; throw e; });
  list = mine;
  return mine.promise;
}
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

  // One row per email address, newest student first
  function toRows(students, byEmail) {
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
  const scopeOf = async (req) => {
    await d.ensureStaffNamesLoaded();
    return d.fastStudentScope(req, await d.studentRoleScope(req, {}));
  };

  // The students this person may see and change, for the window
  async function listFor(req) {
    const [and, { students, byEmail }] = await Promise.all([scopeOf(req), readList()]);
    // An HR's / branch's scope is a list of ids; anything else is asked from the database
    const byIds = and.length === 1 && Array.isArray(and[0]?._id?.$in);
    let mine = students;
    if (and.length) {
      const ids = new Set((byIds ? and[0]._id.$in : (await Student.find({ $and: and }).select('_id').lean()).map((x) => x._id)).map(String));
      mine = students.filter((st) => ids.has(String(st._id)));
    }
    return toRows(mine.filter((st) => d.ownsStudent(req, st)), byEmail);
  }

  // The chosen students, read fresh for sending
  async function rowsFor(req, ids) {
    const and = [...(await scopeOf(req)), { _id: { $in: ids } }];
    const students = (await Student.find({ $and: and }).select(FIELDS).sort({ createdAt: -1 }).lean())
      .filter((st) => d.ownsStudent(req, st));
    const users = await User.find({ email: { $in: [...new Set(students.map(mailOf).filter(Boolean))] } })
      .select('email password status active role department loginEmailedAt').lean();
    return toRows(students, new Map(users.map((u) => [String(u.email).toLowerCase(), u])));
  }

  router.get('/students/login-emails', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (!allowed(req)) return res.status(403).json({ error: 'Only HR, Admin and Leadership can email student logins.' });
      const rows = await listFor(req);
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
      const { provider, sender } = mailInfo();
      res.json({ sent: true, provider, sender, messageId: r.messageId || '' });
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
