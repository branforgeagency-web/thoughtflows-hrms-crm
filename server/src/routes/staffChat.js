import mongoose from 'mongoose';
import User from '../models/User.js';
import StaffDirectMessage from '../models/StaffDirectMessage.js';

// ============================================================================
// FOUNDER ⇄ EMPLOYEE CHAT (Founders Hub → Team Chat · Messages button on staff dashboards)
//   GET  /staff-chat/me              am I a founder? + unread count
//   GET  /staff-chat/directory?q=    founders: every active employee · employees: the founders
//   GET  /staff-chat/threads         my conversations (last message, unread)
//   GET  /staff-chat/unread          unread count (badge)
//   GET  /staff-chat/with/:userId    messages with one person (marks them read)
//   POST /staff-chat/with/:userId    send { text }
// Rule: every conversation has a founder on one side. Founders can message any
// employee; employees can message / reply to founders only. Students never reach
// these routes (student logins are limited by STUDENT_RULES in middleware/auth.js,
// and the routes refuse student accounts again here).
// "Founder" = the same people who can open the Founders Hub.
// ============================================================================

export const isFounderUser = (u = {}) => /\badmin\b|director|founder|\bceo\b|owner/i.test(String(u.role || ''))
  || (['admin', 'leadership'].includes(String(u.department || '').toLowerCase()) && !/branch|business\s*lead/i.test(String(u.role || '')));
const INACTIVE_RX = /inactive|disabled|suspended|relieved/i;
const isStudentAccount = (u = {}) => String(u.department || '').toLowerCase() === 'student' || Boolean(u.studentId);
const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const escRx = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const threadKeyOf = (a, b) => [String(a), String(b)].sort().join('|');
const SELECT = 'name email role department branch status active';
const card = (u) => ({
  id: String(u._id),
  name: clean(u.name, 80) || clean(u.email, 80),
  role: clean(u.role, 60),
  department: clean(u.department, 40),
  branch: clean(u.branch, 60),
  founder: isFounderUser(u)
});
const activeStaff = (u) => u && u.active !== false && !INACTIVE_RX.test(String(u.status || '')) && !isStudentAccount(u);

export function registerStaffChatRoutes(router) {
  // The signed-in staff account (by email, else by the token's user id)
  const me = async (req, res) => {
    const u = req.user || {};
    if (!u.email && !u.sub) { res.status(401).json({ error: 'Please sign in' }); return null; }
    if (isStudentAccount(u)) { res.status(403).json({ error: 'Team Chat is for ThoughtFlows staff only.' }); return null; }
    let doc = null;
    if (u.email) doc = await User.findOne({ email: new RegExp(`^${escRx(String(u.email).trim())}$`, 'i') }).select(SELECT).lean();
    if (!doc && mongoose.isValidObjectId(u.sub)) doc = await User.findById(u.sub).select(SELECT).lean();
    if (!doc || !activeStaff(doc)) { res.status(403).json({ error: 'Team Chat needs an active staff account.' }); return null; }
    return doc;
  };
  const peerOf = async (id) => (mongoose.isValidObjectId(id) ? User.findById(id).select(SELECT).lean() : null);
  // One side of every chat must be a founder
  const allowed = (a, b) => String(a._id) !== String(b._id) && activeStaff(b) && (isFounderUser(a) || isFounderUser(b));
  const view = (m, myId) => ({ id: String(m._id), mine: m.fromId === myId, text: m.text, at: m.createdAt, read: Boolean(m.readAt) });

  router.get('/staff-chat/me', async (req, res) => {
    try {
      const u = await me(req, res); if (!u) return;
      const unread = await StaffDirectMessage.countDocuments({ toId: String(u._id), readAt: null });
      res.json({ id: String(u._id), founder: isFounderUser(u), unread });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/staff-chat/directory', async (req, res) => {
    try {
      const u = await me(req, res); if (!u) return;
      const q = clean(req.query.q, 60);
      const filter = { _id: { $ne: u._id }, department: { $not: /^student$/i } };
      if (q) {
        const rx = new RegExp(escRx(q), 'i');
        filter.$or = [{ name: rx }, { email: rx }, { role: rx }, { department: rx }, { branch: rx }];
      }
      const list = (await User.find(filter).select(SELECT).sort({ name: 1 }).limit(600).lean()).filter(activeStaff);
      const iAmFounder = isFounderUser(u);
      res.json(list.filter((p) => iAmFounder || isFounderUser(p)).slice(0, 300).map(card));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/staff-chat/threads', async (req, res) => {
    try {
      const u = await me(req, res); if (!u) return;
      const myId = String(u._id);
      const rows = await StaffDirectMessage.aggregate([
        { $match: { $or: [{ fromId: myId }, { toId: myId }] } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$threadKey', last: { $first: '$$ROOT' }, unread: { $sum: { $cond: [{ $and: [{ $eq: ['$toId', myId] }, { $eq: ['$readAt', null] }] }, 1, 0] } } } },
        { $sort: { 'last.createdAt': -1 } },
        { $limit: 200 }
      ]);
      const peerIds = rows.map((r) => (r.last.fromId === myId ? r.last.toId : r.last.fromId));
      const peers = await User.find({ _id: { $in: peerIds.filter((id) => mongoose.isValidObjectId(id)) } }).select(SELECT).lean();
      const byId = new Map(peers.map((p) => [String(p._id), p]));
      res.json(rows.map((r, i) => {
        const p = byId.get(peerIds[i]);
        return {
          peer: p ? card(p) : { id: peerIds[i], name: r.last.fromId === myId ? r.last.toName : r.last.fromName, role: '', department: '', branch: '', founder: false },
          last: view(r.last, myId),
          unread: r.unread
        };
      }));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/staff-chat/unread', async (req, res) => {
    try {
      const u = await me(req, res); if (!u) return;
      res.json({ unread: await StaffDirectMessage.countDocuments({ toId: String(u._id), readAt: null }) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/staff-chat/with/:userId', async (req, res) => {
    try {
      const u = await me(req, res); if (!u) return;
      const peer = await peerOf(req.params.userId);
      if (!peer) return res.status(404).json({ error: 'Employee not found' });
      const myId = String(u._id);
      const key = threadKeyOf(myId, peer._id);
      const msgs = await StaffDirectMessage.find({ threadKey: key }).sort({ createdAt: -1 }).limit(300).lean();
      if (!msgs.length && !allowed(u, peer)) return res.status(403).json({ error: 'You can chat with the founders only.' });
      await StaffDirectMessage.updateMany({ threadKey: key, toId: myId, readAt: null }, { $set: { readAt: new Date() } });
      const can = allowed(u, peer);
      res.json({
        peer: card(peer),
        messages: msgs.reverse().map((m) => view(m, myId)),
        canSend: can,
        reason: can ? '' : (!activeStaff(peer) ? 'This employee is no longer active.' : 'You can chat with the founders only.')
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/staff-chat/with/:userId', async (req, res) => {
    try {
      const u = await me(req, res); if (!u) return;
      const peer = await peerOf(req.params.userId);
      if (!peer) return res.status(404).json({ error: 'Employee not found' });
      if (!allowed(u, peer)) return res.status(403).json({ error: activeStaff(peer) ? 'You can chat with the founders only.' : 'This employee is no longer active.' });
      const text = clean(req.body?.text, 4000);
      if (!text) return res.status(400).json({ error: 'Type a message' });
      const myId = String(u._id);
      const recent = await StaffDirectMessage.countDocuments({ fromId: myId, createdAt: { $gte: new Date(Date.now() - 60000) } });
      if (recent >= 40) return res.status(429).json({ error: 'Slow down a little — try again in a minute' });
      const m = await StaffDirectMessage.create({
        threadKey: threadKeyOf(myId, peer._id), fromId: myId, fromName: u.name || u.email, toId: String(peer._id), toName: peer.name || peer.email, text
      });
      res.status(201).json(view(m.toObject(), myId));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}
