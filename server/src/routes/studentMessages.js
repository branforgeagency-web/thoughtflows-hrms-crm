import Student from '../models/Student.js';
import StudentDirectMessage from '../models/StudentDirectMessage.js';
import StudentRequest from '../models/StudentRequest.js';
import { chatUploadUrl, cleanAttachment, attachmentView } from '../utils/chatFiles.js';
import { moduleOff } from './studentExplore.js';
import StudentFollow from '../models/StudentFollow.js';
import { areConnected, cardOf, fillGenders } from './studentSocial.js';

// ============================================================================
// STUDENT ⇄ STUDENT DIRECT MESSAGES (Student Portal → Messages)
//   GET  /student-portal/dm/contacts           who I can message (my batch + people I already chat with)
//   GET  /student-portal/dm/threads            my conversations with last message + unread
//   GET  /student-portal/dm/unread             unread count for the sidebar badge
//   GET  /student-portal/dm/with/:peerId       messages with one student (marks them read)
//   POST /student-portal/dm/with/:peerId       send { text }
//   POST /student-portal/dm/with/:peerId/block toggle block
//   GET  /student-portal/dm/search?q=         find any ThoughtFlows student (name / student ID / branch / course)
//   GET  /student-portal/dm/status             my messaging status (paused by management?) + chat rules
//   POST /student-portal/dm/messages/:id/report report a message → management + HR (chat_report)
//   POST /student-portal/dm/with/:peerId/report report a student / whole conversation → management + HR
//   POST /student-portal/dm/with/:peerId/upload-url signed S3 link to share a file
// Management (Admin / Leadership):
//   GET  /admin/chat-reports                   reported chats with conversation context
//   POST /admin/chat-reports/:id/action        remove message · warn · pause messaging · lift pause · dismiss
// Rules: any ThoughtFlows student can start a chat with any other student; either
// side can block; a student who turned "Let students message me" off can't be
// messaged, and "Show me in the directory" off hides them from search.
// Phone numbers and emails are never exposed.
// ============================================================================

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const threadKeyOf = (a, b) => [a, b].sort().join('|');
const firstName = (n = '') => String(n).trim().split(/\s+/).slice(0, 2).join(' ');
const branchOf = (st) => clean(st?.location || st?.branch || '', 80);
const prefsOf = (st) => st?.portalPrefs || {};
const allowsDm = (st) => (prefsOf(st).privacy || {}).dm !== false;
const blockedBy = (st) => new Set((prefsOf(st).blocked || []).map(String));
const sameBatch = (a, b) => Boolean(
  (a.batchId && b.batchId && String(a.batchId) === String(b.batchId))
  || (a.batchName && b.batchName && a.batchName.trim().toLowerCase() === b.batchName.trim().toLowerCase())
);
const SELECT = 'studentId name location branch course batchId batchName portalPrefs hrName gender profilePhoto leadId phone';
const escRx = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Messaging paused by management (portalPrefs.dmSuspendedUntil)
const pausedUntil = (st) => {
  const u = prefsOf(st).dmSuspendedUntil;
  const d = u ? new Date(u) : null;
  return d && !Number.isNaN(d.getTime()) && d > new Date() ? d : null;
};
const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
export const REPORT_REASONS = {
  harassment: 'Harassment or bullying',
  abusive: 'Abusive or offensive language',
  sexual: 'Sexual or inappropriate content',
  threat: 'Threats or intimidation',
  hate: 'Hate speech (religion, caste, gender, region…)',
  spam: 'Spam, ads or repeated messages',
  fraud: 'Asking for money, fraud or fake jobs',
  privacy: 'Sharing private information',
  other: 'Something else'
};
export const CHAT_RULES = [
  'Be respectful — no abusive, offensive or sexual messages.',
  'No harassment, threats, or repeated messages after someone stops replying.',
  'No hate speech about religion, caste, gender, region or language.',
  'Never ask for or send money, and don’t promote jobs, courses or products.',
  'Don’t share anyone’s phone number, photos or private details.',
  'Don’t share ThoughtFlows course material, recordings or exam content.'
];
const dmPrefix = (key) => `chat-files/dm/${key.replace(/\|/g, '_')}/`;
const view = (m, me) => ({
  id: String(m._id),
  mine: m.fromId === me,
  text: m.deleted ? 'Message removed' : m.text,
  file: m.deleted ? null : attachmentView(m.attachment),
  at: m.createdAt,
  read: Boolean(m.readAt),
  reported: Boolean(m.reported)
});

export function registerStudentMessageRoutes(router, deps) {
  const { findPortalStudent, pushNotification } = deps;
  const isStudent = (req) => req.user?.department === 'student';
  const me = async (req, res) => {
    if (!isStudent(req)) { res.status(403).json({ error: 'Only students can use Messages' }); return null; }
    if (await moduleOff('messages')) { res.status(403).json({ error: 'Messages are switched off by the academy.' }); return null; }
    const st = await findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email });
    if (!st) res.status(404).json({ error: 'Student record not found' });
    return st;
  };
  const peerOf = (id) => Student.findOne({ studentId: String(id) }).select(SELECT).lean();
  // TF Connect rule: two students can message only after one of them accepted the other's follow request
  const canStart = (st, peer) => allowsDm(peer) && !blockedBy(peer).has(st.studentId);
  const NOT_CONNECTED = 'You can message this student once one of you accepts the other\'s follow request in TF Connect.';
  // studentIds I am connected with (accepted follow either way)
  const connectionIds = async (sid) => {
    const rows = await StudentFollow.find({ status: 'accepted', $or: [{ followerId: sid }, { followingId: sid }] }).select('followerId followingId').lean();
    return new Set(rows.map((r) => (r.followerId === sid ? r.followingId : r.followerId)));
  };
  const avatarOf = (p) => { if (!p) return { photo: null, gender: '' }; const c = cardOf(p); return { photo: c.photo, gender: c.gender }; };

  // Find any ThoughtFlows student to message (respects "show me in the directory")
  router.get('/student-portal/dm/search', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const q = clean(req.query.q, 60);
      if (q.length < 2) return res.json([]);
      const rx = new RegExp(escRx(q), 'i');
      const list = await Student.find({
        studentId: { $ne: st.studentId },
        $or: [{ name: rx }, { studentId: new RegExp(`^${escRx(q)}`, 'i') }, { branch: rx }, { location: rx }, { course: rx }, { batchName: rx }]
      }).select(SELECT).limit(80).lean();
      const blocked = blockedBy(st);
      const conn = await connectionIds(st.studentId);
      const shown = list
        .filter((p) => conn.has(p.studentId) && allowsDm(p) && !blockedBy(p).has(st.studentId))
        .slice(0, 30);
      await fillGenders(shown);
      res.json(shown.map((p) => ({ id: p.studentId, name: firstName(p.name), branch: branchOf(p), course: p.course || '', batch: p.batchName || '', batchmate: sameBatch(st, p), blocked: blocked.has(p.studentId), ...avatarOf(p) })));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/dm/status', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const until = pausedUntil(st);
      res.json({
        paused: Boolean(until), pausedUntil: until, pauseReason: until ? (prefsOf(st).dmSuspendReason || '') : '',
        warnings: (prefsOf(st).dmWarnings || []).slice(-3),
        rules: CHAT_RULES, reasons: REPORT_REASONS
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/dm/contacts', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const conn = [...(await connectionIds(st.studentId))];
      const students = conn.length ? await Student.find({ studentId: { $in: conn } }).select(SELECT).limit(500).lean() : [];
      await fillGenders(students);
      const blocked = blockedBy(st);
      const list = students
        .filter((p) => allowsDm(p) && !blockedBy(p).has(st.studentId))
        .map((p) => ({
          ...avatarOf(p),
          id: p.studentId,
          name: firstName(p.name),
          branch: branchOf(p),
          course: p.course || '',
          batch: p.batchName || '',
          batchmate: sameBatch(st, p),
          blocked: blocked.has(p.studentId)
        }))
        .sort((a, b) => Number(b.batchmate) - Number(a.batchmate) || a.name.localeCompare(b.name));
      res.json(list);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/dm/threads', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const sid = st.studentId;
      const rows = await StudentDirectMessage.aggregate([
        { $match: { $or: [{ fromId: sid }, { toId: sid }] } },
        { $sort: { createdAt: -1 } },
        { $group: {
          _id: '$threadKey',
          last: { $first: '$$ROOT' },
          unread: { $sum: { $cond: [{ $and: [{ $eq: ['$toId', sid] }, { $eq: ['$readAt', null] }] }, 1, 0] } }
        } },
        { $sort: { 'last.createdAt': -1 } },
        { $limit: 100 }
      ]);
      const peerIds = rows.map((r) => (r.last.fromId === sid ? r.last.toId : r.last.fromId));
      const peers = await Student.find({ studentId: { $in: peerIds } }).select(SELECT).lean();
      await fillGenders(peers);
      const byId = new Map(peers.map((p) => [p.studentId, p]));
      const blocked = blockedBy(st);
      const conn = await connectionIds(sid);
      res.json(rows.map((r, i) => {
        const p = byId.get(peerIds[i]);
        const fallbackName = r.last.fromId === sid ? r.last.toName : r.last.fromName;
        return {
          peerId: peerIds[i],
          name: firstName(p?.name || fallbackName || 'Student'),
          branch: branchOf(p),
          batch: p?.batchName || '',
          last: view(r.last, sid),
          unread: r.unread,
          blocked: blocked.has(peerIds[i]),
          connected: conn.has(peerIds[i]),
          ...avatarOf(p)
        };
      }));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/dm/unread', async (req, res) => {
    try {
      const sid = String(req.user?.studentId || '');
      if (!isStudent(req) || !sid || await moduleOff('messages')) return res.json({ unread: 0 });
      const st = await Student.findOne({ studentId: sid }).select('portalPrefs').lean();
      const blocked = [...blockedBy(st)];
      const q = { toId: sid, readAt: null };
      if (blocked.length) q.fromId = { $nin: blocked };
      res.json({ unread: await StudentDirectMessage.countDocuments(q) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/dm/with/:peerId', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const peer = await peerOf(req.params.peerId);
      if (!peer) return res.status(404).json({ error: 'Student not found' });
      const key = threadKeyOf(st.studentId, peer.studentId);
      const msgs = await StudentDirectMessage.find({ threadKey: key }).sort({ createdAt: -1 }).limit(200).lean();
      await StudentDirectMessage.updateMany({ threadKey: key, toId: st.studentId, readAt: null }, { $set: { readAt: new Date() } });
      const iBlocked = blockedBy(st).has(peer.studentId);
      const theyBlocked = blockedBy(peer).has(st.studentId);
      const connected = await areConnected(st.studentId, peer.studentId);
      await fillGenders([peer]);
      res.json({
        peer: { id: peer.studentId, name: firstName(peer.name), branch: branchOf(peer), batch: peer.batchName || '', ...avatarOf(peer) },
        messages: msgs.reverse().map((m) => view(m, st.studentId)),
        iBlocked,
        connected,
        canSend: connected && !pausedUntil(st) && !iBlocked && !theyBlocked && (msgs.length ? allowsDm(peer) : canStart(st, peer)),
        reason: pausedUntil(st) ? `Your messaging is paused by ThoughtFlows management until ${fmtDate(pausedUntil(st))}.`
          : iBlocked ? 'You blocked this student.'
          : !connected ? NOT_CONNECTED
          : theyBlocked || !allowsDm(peer) ? 'This student is not accepting messages.'
          : !msgs.length && !canStart(st, peer) ? 'This student is not accepting new chats.' : ''
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/student-portal/dm/with/:peerId', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const text = clean(req.body?.text, 2000);
      const paused = pausedUntil(st);
      if (paused) return res.status(403).json({ error: `Your messaging is paused by ThoughtFlows management until ${fmtDate(paused)}.` });
      const peer = await peerOf(req.params.peerId);
      if (!peer || peer.studentId === st.studentId) return res.status(404).json({ error: 'Student not found' });
      if (blockedBy(st).has(peer.studentId)) return res.status(403).json({ error: 'Unblock this student to send a message' });
      if (blockedBy(peer).has(st.studentId)) return res.status(403).json({ error: 'This student is not accepting messages' });
      if (!(await areConnected(st.studentId, peer.studentId))) return res.status(403).json({ error: NOT_CONNECTED, code: 'NOT_CONNECTED' });
      const key = threadKeyOf(st.studentId, peer.studentId);
      const attachment = cleanAttachment(req.body?.attachment, dmPrefix(key));
      if (!text && !attachment) return res.status(400).json({ error: 'Type a message or attach a file' });
      const hasThread = await StudentDirectMessage.exists({ threadKey: key });
      if (!allowsDm(peer)) return res.status(403).json({ error: 'This student is not accepting messages' });
      if (!hasThread && !canStart(st, peer)) return res.status(403).json({ error: 'This student is not accepting new chats' });
      // New chats: at most 20 new people a day, so nobody can spam the whole academy
      if (!hasThread) {
        const since = new Date(Date.now() - 864e5);
        const started = await StudentDirectMessage.distinct('threadKey', { fromId: st.studentId, createdAt: { $gte: since } });
        const older = started.length ? await StudentDirectMessage.distinct('threadKey', { threadKey: { $in: started }, createdAt: { $lt: since } }) : [];
        if (started.length - older.length >= 20) return res.status(429).json({ error: 'You have started 20 new chats today — try again tomorrow.' });
      }
      // Light rate limit: 30 messages a minute
      const recent = await StudentDirectMessage.countDocuments({ fromId: st.studentId, createdAt: { $gte: new Date(Date.now() - 60000) } });
      if (recent >= 30) return res.status(429).json({ error: 'Slow down a little — try again in a minute' });
      // Notify only when this starts a new unread run, so the bell isn't flooded
      const alreadyUnread = await StudentDirectMessage.exists({ threadKey: key, toId: peer.studentId, readAt: null });
      const m = await StudentDirectMessage.create({ threadKey: key, fromId: st.studentId, fromName: st.name, toId: peer.studentId, toName: peer.name, text: text || `📎 ${attachment.name}`, attachment });
      if (!alreadyUnread) {
        await pushNotification({
          audience: 'student', type: 'dm', recipientId: peer.studentId, studentId: peer.studentId,
          title: `New message from ${firstName(st.name)}`, message: (text || (attachment ? `📎 ${attachment.name}` : '')).slice(0, 120), createdBy: st.name
        });
      }
      res.status(201).json(view(m.toObject(), st.studentId));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.post('/student-portal/dm/with/:peerId/upload-url', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const peer = await peerOf(req.params.peerId);
      if (!peer) return res.status(404).json({ error: 'Student not found' });
      if (!(await areConnected(st.studentId, peer.studentId))) return res.status(403).json({ error: NOT_CONNECTED, code: 'NOT_CONNECTED' });
      res.json(chatUploadUrl(dmPrefix(threadKeyOf(st.studentId, peer.studentId)), req.body || {}));
    } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
  });

  router.post('/student-portal/dm/with/:peerId/block', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const peerId = clean(req.params.peerId, 60);
      const prefs = { ...(st.portalPrefs || {}) };
      const list = new Set((prefs.blocked || []).map(String));
      const nowBlocked = !list.has(peerId);
      if (nowBlocked) list.add(peerId); else list.delete(peerId);
      prefs.blocked = [...list].slice(0, 200);
      st.portalPrefs = prefs;
      st.markModified('portalPrefs');
      await st.save();
      res.json({ blocked: nowBlocked });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // Shared by both report routes: a chat_report request (HR desk) + management alert
  async function fileReport({ st, peerId, peerName, message, reason, note }) {
    const key = threadKeyOf(st.studentId, peerId);
    const ctx = await StudentDirectMessage.find({ threadKey: key }).sort({ createdAt: -1 }).limit(20).lean();
    const context = ctx.reverse().map((m) => ({ id: String(m._id), from: m.fromId === st.studentId ? 'reporter' : 'reported', name: m.fromName, text: m.deleted ? '(removed)' : m.text, at: m.createdAt, flagged: message ? String(m._id) === String(message._id) : false }));
    const offender = await Student.findOne({ studentId: peerId }).select('studentId name batchName branch location hrName').lean();
    const prior = await StudentRequest.countDocuments({ type: 'chat_report', 'details.fromId': peerId });
    const label = REPORT_REASONS[reason] || REPORT_REASONS.other;
    const doc = await StudentRequest.create({
      studentId: st.studentId, studentName: st.name, course: st.course, batch: st.batchName || '',
      type: 'chat_report', audience: 'hr', hrName: st.hrName || '',
      subject: `${message ? 'Reported message' : 'Reported student'} — ${label}: ${peerName} (${peerId})`,
      message: note,
      details: {
        scope: message ? 'message' : 'student', reason, reasonLabel: label,
        messageId: message ? String(message._id) : '', fromId: peerId, fromName: peerName,
        fromBatch: offender?.batchName || '', fromBranch: branchOf(offender), fromHr: offender?.hrName || '',
        text: message ? message.text : '', sentAt: message ? message.createdAt : null,
        reporterBranch: branchOf(st), priorReports: prior, context, management: true
      }
    });
    const title = `Chat report: ${st.name} reported ${peerName}`;
    const body = `${label}${message ? ` — "${String(message.text).slice(0, 100)}"` : ''}${prior ? ` · ${prior} earlier report${prior === 1 ? '' : 's'} against this student` : ''}`;
    await pushNotification({ audience: 'leadership', type: 'chat_report', title, message: body, studentId: st.studentId, createdBy: st.name }).catch(() => {});
    await pushNotification({ audience: 'hr', type: 'request_chat_report', recipientName: st.hrName || '', title, message: body, studentId: st.studentId, createdBy: st.name }).catch(() => {});
    return doc;
  }

  router.post('/student-portal/dm/messages/:id/report', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const m = await StudentDirectMessage.findById(req.params.id).catch(() => null);
      if (!m || m.toId !== st.studentId) return res.status(404).json({ error: 'Message not found' });
      if (m.reported) return res.json({ ok: true, already: true });
      const reason = REPORT_REASONS[req.body?.reason] ? req.body.reason : 'other';
      m.reported = true;
      m.reportedAt = new Date();
      m.reportNote = clean(req.body?.note, 500);
      await m.save();
      await fileReport({ st, peerId: m.fromId, peerName: m.fromName, message: m, reason, note: m.reportNote });
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // Report a student / the whole conversation (e.g. repeated harassment)
  router.post('/student-portal/dm/with/:peerId/report', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const peer = await peerOf(req.params.peerId);
      if (!peer || peer.studentId === st.studentId) return res.status(404).json({ error: 'Student not found' });
      const key = threadKeyOf(st.studentId, peer.studentId);
      if (!(await StudentDirectMessage.exists({ threadKey: key, fromId: peer.studentId }))) return res.status(400).json({ error: 'You can report a student once they have messaged you.' });
      const dup = await StudentRequest.exists({ type: 'chat_report', studentId: st.studentId, 'details.fromId': peer.studentId, 'details.scope': 'student', status: 'Open' });
      if (dup) return res.json({ ok: true, already: true });
      const reason = REPORT_REASONS[req.body?.reason] ? req.body.reason : 'other';
      await fileReport({ st, peerId: peer.studentId, peerName: peer.name, message: null, reason, note: clean(req.body?.note, 500) });
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // ---- Management: review reported chats and act --------------------------------
  // Access is limited to Admin / Leadership by ADMIN_ROUTES in middleware/auth.js
  const isManagement = (req) => Boolean(req.user) && req.user.department !== 'student';
  router.get('/admin/chat-reports', async (req, res) => {
    try {
      if (!isManagement(req)) return res.status(403).json({ error: 'Only management can review chat reports.' });
      const status = String(req.query.status || 'open');
      const q = { type: 'chat_report', ...(status === 'open' ? { status: 'Open' } : status === 'closed' ? { status: { $in: ['Resolved', 'Declined'] } } : {}) };
      const list = await StudentRequest.find(q).sort({ createdAt: -1 }).limit(200).lean();
      const ids = [...new Set(list.map((r) => r.details?.fromId).filter(Boolean))];
      const [offenders, counts] = await Promise.all([
        ids.length ? Student.find({ studentId: { $in: ids } }).select('studentId portalPrefs').lean() : [],
        ids.length ? StudentRequest.aggregate([{ $match: { type: 'chat_report', 'details.fromId': { $in: ids } } }, { $group: { _id: '$details.fromId', n: { $sum: 1 }, reporters: { $addToSet: '$studentId' } } }]) : []
      ]);
      const offById = new Map(offenders.map((o) => [o.studentId, o]));
      const cnt = new Map(counts.map((c) => [c._id, c]));
      const openCount = await StudentRequest.countDocuments({ type: 'chat_report', status: 'Open' });
      res.json({
        openCount, reasons: REPORT_REASONS,
        reports: list.map((r) => {
          const d = r.details || {};
          const off = offById.get(d.fromId);
          const until = pausedUntil(off);
          return {
            id: String(r._id), status: r.status, at: r.createdAt, response: r.response || '', respondedBy: r.respondedBy || '', respondedAt: r.respondedAt,
            scope: d.scope || (d.messageId ? 'message' : 'student'), reason: d.reason || 'other', reasonLabel: d.reasonLabel || REPORT_REASONS[d.reason] || 'Reported message',
            note: r.message || '', text: d.text || '', messageId: d.messageId || '',
            reporter: { id: r.studentId, name: r.studentName, batch: r.batch, branch: d.reporterBranch || '' },
            reported: { id: d.fromId, name: d.fromName, batch: d.fromBatch || '', branch: d.fromBranch || '', hr: d.fromHr || '', totalReports: cnt.get(d.fromId)?.n || 1, reporters: (cnt.get(d.fromId)?.reporters || []).length, pausedUntil: until, warnings: (prefsOf(off).dmWarnings || []).length },
            context: d.context || []
          };
        })
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/admin/chat-reports/:id/action', async (req, res) => {
    try {
      if (!isManagement(req)) return res.status(403).json({ error: 'Only management can act on chat reports.' });
      const r = await StudentRequest.findById(req.params.id).catch(() => null);
      if (!r || r.type !== 'chat_report') return res.status(404).json({ error: 'Report not found' });
      const action = String(req.body?.action || '');
      const note = clean(req.body?.note, 500);
      const by = clean(req.user?.name || 'Management', 80);
      const d = r.details || {};
      const offender = d.fromId ? await Student.findOne({ studentId: d.fromId }) : null;
      const done = [];
      const removeMsg = async () => { if (d.messageId) { await StudentDirectMessage.updateOne({ _id: d.messageId }, { $set: { deleted: true } }).catch(() => {}); done.push('message removed'); } };
      const setPrefs = async (fn) => { if (!offender) return; const p = { ...(offender.portalPrefs || {}) }; fn(p); offender.portalPrefs = p; offender.markModified('portalPrefs'); await offender.save(); };
      if (action === 'remove') await removeMsg();
      else if (action === 'warn') {
        await removeMsg();
        await setPrefs((p) => { p.dmWarnings = [...(p.dmWarnings || []), { at: new Date(), reason: d.reasonLabel || '', by }].slice(-10); });
        if (offender) await pushNotification({ audience: 'student', type: 'support', recipientId: offender.studentId, studentId: offender.studentId, title: 'Warning from ThoughtFlows management', message: `A message you sent broke the chat rules (${d.reasonLabel || 'reported'}). ${note || 'Please keep chats respectful — repeated reports will pause your messaging.'}`, createdBy: 'ThoughtFlows' });
        done.push('warning sent');
      } else if (action === 'pause') {
        const days = Math.min(365, Math.max(1, Math.round(Number(req.body?.days) || 7)));
        const until = new Date(Date.now() + days * 864e5);
        await removeMsg();
        await setPrefs((p) => { p.dmSuspendedUntil = until.toISOString(); p.dmSuspendReason = d.reasonLabel || 'Chat rules'; p.dmWarnings = [...(p.dmWarnings || []), { at: new Date(), reason: `Paused ${days} days — ${d.reasonLabel || ''}`, by }].slice(-10); });
        if (offender) await pushNotification({ audience: 'student', type: 'support', recipientId: offender.studentId, studentId: offender.studentId, title: 'Your student messaging is paused', message: `ThoughtFlows management paused your messaging until ${fmtDate(until)} (${d.reasonLabel || 'chat rules'}). ${note}`.trim(), createdBy: 'ThoughtFlows' });
        done.push(`messaging paused ${days} day${days === 1 ? '' : 's'}`);
      } else if (action === 'unpause') {
        await setPrefs((p) => { delete p.dmSuspendedUntil; delete p.dmSuspendReason; });
        if (offender) await pushNotification({ audience: 'student', type: 'support', recipientId: offender.studentId, studentId: offender.studentId, title: 'Your messaging is open again', message: 'ThoughtFlows management lifted the pause on your student messaging. Please follow the chat rules.', createdBy: 'ThoughtFlows' });
        done.push('pause lifted');
      } else if (action !== 'dismiss') return res.status(400).json({ error: 'Unknown action' });
      if (action !== 'unpause') {
        r.status = action === 'dismiss' ? 'Declined' : 'Resolved';
        r.response = [action === 'dismiss' ? 'No rule broken' : done.join(', '), note].filter(Boolean).join(' — ');
        r.respondedBy = by;
        r.respondedAt = new Date();
        await r.save();
        await pushNotification({ audience: 'student', type: 'support', recipientId: r.studentId, studentId: r.studentId, title: 'Your chat report was reviewed', message: action === 'dismiss' ? 'Management reviewed your report and found no rule was broken. You can still block the student anytime.' : 'Thank you — management reviewed your report and took action.', createdBy: 'ThoughtFlows' }).catch(() => {});
      }
      res.json({ ok: true, done });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}
