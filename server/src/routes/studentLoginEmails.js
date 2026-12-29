import Student from '../models/Student.js';
import User, { userDataVersion } from '../models/User.js';
import { normalizeDept } from '../middleware/auth.js';
import { mailInfo } from '../utils/mailer.js';
import { syncEmailBlocks, emailBlocks, bounceStats } from '../utils/emailBlocks.js';
import { failedChecks, emailTypo } from '../utils/emailCheck.js';
import { loginEmailLimit, loginEmailsLeft, takeLoginEmail, giveBackLoginEmail } from '../utils/loginEmailLimit.js';
import { newPasswordLink } from '../utils/studentPasswordLink.js';
import { sendStudentLoginEmail, studentLoginUrl, isRealStudentEmail } from '../utils/studentLoginEmail.js';

// HR → Admitted Students → "Email Logins": send current students (not certified, placed or on
// hold) their Student Portal link, with a one-time link to set a password. Limited per day
// (utils/loginEmailLimit.js), never to an address that bounced or failed the address check, and
// not at all while too many emails bounce (utils/emailBlocks.js, utils/emailCheck.js). The browser sends a few students per request, so a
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
// login changes: a new admission, an email sent, Reset login. Sending never uses this; it
// reads each student again.
let list = null; // { at, version, promise }
function readList() {
  const version = userDataVersion();
  if (list && list.version === version && Date.now() - list.at < LIST_TTL_MS) return list.promise;
  const mine = { at: Date.now(), version };
  mine.promise = Promise.all([
    // answered from the index "login_email_list" alone, without opening the full records
    Student.find({}, LIST_FIELDS).sort({ createdAt: -1 }).lean(),
    User.find({}).select('email status active role department loginEmailedAt').lean(),
    Student.find({ certified: /^(?!.*non).*certified/i }).select('certified').lean()
  ]).then(([students, users, certified]) => {
    const done = new Map(certified.map((c) => [String(c._id), c.certified]));
    return {
      students: students.map((st) => ({ ...st, certified: done.get(String(st._id)) || '' })),
      byEmail: new Map(users.map((u) => [String(u.email).toLowerCase(), u]))
    };
  }).catch((e) => { if (list === mine) list = null; throw e; });
  list = mine;
  return mine.promise;
}
const isCertified = (v) => /certified/i.test(String(v || '')) && !/non/i.test(String(v || ''));
// '' = a current student, who may be mailed from here
const notCurrent = (st) => (st.statusGroup === 'placed' ? 'placed' : st.statusGroup === 'on_hold' ? 'on_hold' : isCertified(st.certified) ? 'certified' : '');

// Addresses that must not be mailed → why: bounced / marked as spam, or failed the address check
const notMailable = async (emails) => {
  const [failed, blocked] = await Promise.all([failedChecks(emails), emailBlocks(emails)]);
  return new Map([...failed, ...blocked]);
};

export function registerStudentLoginEmailRoutes(router, d) {
  const allowed = (req) => ['hr', 'admin', 'leadership'].includes(normalizeDept(req.user?.department, req.user?.role));

  // Why this student can't be mailed ('' = can)
  const problemOf = (email, user, blocked) => {
    if (!isRealStudentEmail(email)) return email ? 'Email address is not valid' : 'No email address';
    if (blocked.has(email)) return blocked.get(email);
    if (emailTypo(email)) return emailTypo(email);
    if (!user) return 'No login yet. Use Reset login on this student';
    if (normalizeDept(user.department, user.role) !== 'student') return 'This email belongs to a staff login';
    if (/inactive|disabled|suspended|relieved/i.test(user.status || '') || user.active === false) return 'Login is switched off';
    return '';
  };

  // One row per email address, newest student first
  function toRows(students, byEmail, blocked) {
    const seen = new Set();
    const rows = [];
    for (const st of students) {
      const email = mailOf(st);
      if (email && seen.has(email)) continue;
      if (email) seen.add(email);
      const user = byEmail.get(email);
      rows.push({ st, email, user, problem: problemOf(email, user, blocked) });
    }
    return rows;
  }
  const scopeOf = async (req) => {
    await d.ensureStaffNamesLoaded();
    return d.fastStudentScope(req, await d.studentRoleScope(req, {}));
  };

  // The students this person may see and change, for the window
  async function listFor(req) {
    const [and, { students, byEmail }, blocked] = await Promise.all([scopeOf(req), readList(), syncEmailBlocks().then(() => notMailable())]);
    // An HR's / branch's scope is a list of ids; anything else is asked from the database
    const byIds = and.length === 1 && Array.isArray(and[0]?._id?.$in);
    let mine = students;
    if (and.length) {
      const ids = new Set((byIds ? and[0]._id.$in : (await Student.find({ $and: and }).select('_id').lean()).map((x) => x._id)).map(String));
      mine = students.filter((st) => ids.has(String(st._id)));
    }
    return toRows(mine.filter((st) => d.ownsStudent(req, st)), byEmail, blocked);
  }

  // The chosen students, read fresh for sending
  async function rowsFor(req, ids) {
    const and = [...(await scopeOf(req)), { _id: { $in: ids } }];
    const students = (await Student.find({ $and: and }).select(`${FIELDS} certified`).sort({ createdAt: -1 }).lean())
      .filter((st) => d.ownsStudent(req, st));
    const emails = [...new Set(students.map(mailOf).filter(Boolean))];
    const [users, blocked] = await Promise.all([
      User.find({ email: { $in: emails } }).select('email status active role department loginEmailedAt +loginLinkHash +loginLinkExpires').lean(),
      notMailable(emails)
    ]);
    return toRows(students, new Map(users.map((u) => [String(u.email).toLowerCase(), u])), blocked);
  }

  router.get('/students/login-emails', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (!allowed(req)) return res.status(403).json({ error: 'Only HR, Admin and Leadership can email student logins.' });
      const rows = await listFor(req);
      const leftOut = { certified: 0, placed: 0, on_hold: 0 };
      rows.forEach(({ st }) => { const g = notCurrent(st); if (g) leftOut[g] += 1; });
      const bounces = await syncEmailBlocks(); // already fresh from listFor
      res.json({
        ...mailInfo(),
        portalUrl: studentLoginUrl(),
        dailyLimit: loginEmailLimit(),
        leftToday: await loginEmailsLeft(),
        bounceListError: bounces.ok ? '' : bounces.reason,
        bounceStats: await bounceStats(),
        leftOut,
        students: rows.filter(({ st }) => !notCurrent(st)).map(({ st, email, user, problem }) => ({
          id: String(st._id), name: st.name || '', studentId: st.studentId || '', email,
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
      const r = await sendStudentLoginEmail({ name: 'Sample Student', email: to, setPasswordUrl: `${studentLoginUrl()}#set-password=SAMPLE-ONLY`, welcome: false, studentId: 'SAMPLE', course: 'CPC', admitted: true });
      if (!r.sent) return res.status(502).json({ error: `Not sent: ${r.reason}` });
      const { provider, sender } = mailInfo();
      res.json({ sent: true, provider, sender, messageId: r.messageId || '' });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // body: { ids: [student _id], againBefore?: ISO time } → { results: [{ id, sent, reason }], stop, limitReached }
  // againBefore: also mail students whose last email is older than this time (Send again)
  router.post('/students/login-emails', async (req, res) => {
    try {
      if (!allowed(req)) return res.status(403).json({ error: 'Only HR, Admin and Leadership can email student logins.' });
      const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter((x) => /^[0-9a-f]{24}$/i.test(x)))];
      if (!ids.length) return res.status(400).json({ error: 'Select at least one student.' });
      if (ids.length > MAX_PER_CALL) return res.status(400).json({ error: `Send up to ${MAX_PER_CALL} at a time.` });
      const again = req.body?.againBefore ? new Date(req.body.againBefore) : null;
      if (again && Number.isNaN(again.getTime())) return res.status(400).json({ error: 'Wrong time.' });

      // Without the list of bounced addresses nothing goes out in bulk
      const info = mailInfo();
      if (!info.configured) return res.json({ results: [], stop: `email is not set up on the server. ${info.setup}` });
      const bounces = await syncEmailBlocks();
      if (!bounces.ok) return res.json({ results: [], stop: bounces.reason });
      const { stop: tooMany } = await bounceStats();
      if (tooMany) return res.json({ results: [], stop: tooMany });

      const rows = await rowsFor(req, ids);
      const results = [];
      let stop = '';
      let limitReached = false;
      const one = async ({ st, email, user, problem }) => {
        const id = String(st._id);
        if (notCurrent(st)) return results.push({ id, sent: false, reason: 'Not a current student (certified, placed or on hold)' });
        if (problem) return results.push({ id, sent: false, reason: problem });
        if (stop || limitReached) return; // not tried: stays "to send"
        const day = await takeLoginEmail();
        if (!day) { limitReached = true; return; }
        // Claimed first, so two people pressing Send together can't mail a student twice
        const now = new Date();
        const link = newPasswordLink();
        const claim = await User.updateOne(
          { _id: user._id, $or: [{ loginEmailedAt: null }, ...(again ? [{ loginEmailedAt: { $lt: again } }] : [])] },
          { $set: { loginEmailedAt: now, ...link.fields } }
        );
        if (!claim.modifiedCount) await giveBackLoginEmail(day);
        if (!claim.modifiedCount) return results.push({ id, sent: false, already: true, reason: 'Already emailed' });
        const mail = await sendStudentLoginEmail({ name: st.name, email, setPasswordUrl: link.url, studentId: st.studentId, course: st.course, admitted: true, welcome: false });
        if (mail.sent) return results.push({ id, sent: true, at: now });
        // Not sent: as if it was never tried, and a link emailed earlier works again
        await giveBackLoginEmail(day);
        await User.updateOne({ _id: user._id, loginLinkHash: link.fields.loginLinkHash }, {
          $set: { loginEmailedAt: user.loginEmailedAt || null, ...(user.loginLinkHash ? { loginLinkHash: user.loginLinkHash, loginLinkExpires: user.loginLinkExpires } : {}) },
          ...(user.loginLinkHash ? {} : { $unset: { loginLinkHash: '', loginLinkExpires: '' } })
        });
        // Daily limit used up, wrong key, blocked sender: every next one would fail too
        if (mail.stop) stop = mail.reason;
        else results.push({ id, sent: false, reason: mail.reason });
      };
      for (let i = 0; i < rows.length && !stop && !limitReached; i += AT_ONCE) await Promise.all(rows.slice(i, i + AT_ONCE).map(one));
      res.json({ results, stop, limitReached });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}
