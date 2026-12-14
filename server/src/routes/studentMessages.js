import Student from '../models/Student.js';
import StudentDirectMessage from '../models/StudentDirectMessage.js';
import StudentRequest from '../models/StudentRequest.js';
import { chatUploadUrl, cleanAttachment, attachmentView } from '../utils/chatFiles.js';
import { moduleOff } from './studentExplore.js';

// ============================================================================
// STUDENT ⇄ STUDENT DIRECT MESSAGES (Student Portal → Messages)
//   GET  /student-portal/dm/contacts           who I can message (my batch + people I already chat with)
//   GET  /student-portal/dm/threads            my conversations with last message + unread
//   GET  /student-portal/dm/unread             unread count for the sidebar badge
//   GET  /student-portal/dm/with/:peerId       messages with one student (marks them read)
//   POST /student-portal/dm/with/:peerId       send { text }
//   POST /student-portal/dm/with/:peerId/block toggle block
//   POST /student-portal/dm/messages/:id/report report a message → HR desk (chat_report)
//   POST /student-portal/dm/with/:peerId/upload-url signed S3 link to share a file
// Rules: students of the same batch can start a chat; either side can block;
// a student who turned "Let batchmates message me" off can't be messaged.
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
const SELECT = 'studentId name location branch course batchId batchName portalPrefs hrName';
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
  const canStart = (st, peer) => sameBatch(st, peer) && allowsDm(peer);

  router.get('/student-portal/dm/contacts', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const batchmates = (st.batchId || st.batchName)
        ? await Student.find({
          studentId: { $ne: st.studentId },
          $or: [
            ...(st.batchId ? [{ batchId: st.batchId }] : []),
            ...(st.batchName ? [{ batchName: new RegExp(`^${st.batchName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }] : [])
          ]
        }).select(SELECT).limit(150).lean()
        : [];
      const blocked = blockedBy(st);
      res.json(batchmates.filter((p) => allowsDm(p) && (prefsOf(p).privacy || {}).dir !== false).map((p) => ({
        id: p.studentId, name: firstName(p.name), branch: branchOf(p), batch: p.batchName || '', blocked: blocked.has(p.studentId)
      })));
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
      const byId = new Map(peers.map((p) => [p.studentId, p]));
      const blocked = blockedBy(st);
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
          blocked: blocked.has(peerIds[i])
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
      res.json({
        peer: { id: peer.studentId, name: firstName(peer.name), branch: branchOf(peer), batch: peer.batchName || '' },
        messages: msgs.reverse().map((m) => view(m, st.studentId)),
        iBlocked,
        canSend: !iBlocked && !theyBlocked && (msgs.length ? allowsDm(peer) : canStart(st, peer)),
        reason: iBlocked ? 'You blocked this student.'
          : theyBlocked || !allowsDm(peer) ? 'This student is not accepting messages.'
          : !msgs.length && !canStart(st, peer) ? 'You can start a chat only with students of your own batch.' : ''
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/student-portal/dm/with/:peerId', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const text = clean(req.body?.text, 2000);
      const peer = await peerOf(req.params.peerId);
      if (!peer || peer.studentId === st.studentId) return res.status(404).json({ error: 'Student not found' });
      if (blockedBy(st).has(peer.studentId)) return res.status(403).json({ error: 'Unblock this student to send a message' });
      if (blockedBy(peer).has(st.studentId)) return res.status(403).json({ error: 'This student is not accepting messages' });
      const key = threadKeyOf(st.studentId, peer.studentId);
      const attachment = cleanAttachment(req.body?.attachment, dmPrefix(key));
      if (!text && !attachment) return res.status(400).json({ error: 'Type a message or attach a file' });
      const hasThread = await StudentDirectMessage.exists({ threadKey: key });
      if (!allowsDm(peer)) return res.status(403).json({ error: 'This student is not accepting messages' });
      if (!hasThread && !canStart(st, peer)) return res.status(403).json({ error: 'You can start a chat only with students of your own batch' });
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

  router.post('/student-portal/dm/messages/:id/report', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const m = await StudentDirectMessage.findById(req.params.id).catch(() => null);
      if (!m || m.toId !== st.studentId) return res.status(404).json({ error: 'Message not found' });
      if (m.reported) return res.json({ ok: true });
      m.reported = true;
      m.reportedAt = new Date();
      m.reportNote = clean(req.body?.note, 500);
      await m.save();
      await StudentRequest.create({
        studentId: st.studentId, studentName: st.name, course: st.course, batch: st.batchName || '',
        type: 'chat_report', audience: 'hr', hrName: st.hrName || '',
        subject: `Reported message from ${m.fromName} (${m.fromId})`,
        message: m.reportNote,
        details: { messageId: String(m._id), fromId: m.fromId, fromName: m.fromName, text: m.text, sentAt: m.createdAt }
      });
      await pushNotification({
        audience: 'hr', type: 'request_chat_report', recipientName: st.hrName || '',
        title: `${st.name} reported a chat message`, message: `From ${m.fromName} (${m.fromId}): "${m.text.slice(0, 120)}"`,
        studentId: st.studentId, createdBy: st.name
      });
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}
