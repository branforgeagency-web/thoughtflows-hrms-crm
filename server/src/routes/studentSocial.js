import crypto from 'crypto';
import Student from '../models/Student.js';
import StudentLead from '../models/StudentLead.js';
import StudentFollow from '../models/StudentFollow.js';
import { isS3Configured, putObjectBuffer, signedUrlForStoredFile, deleteObjectIn, s3Bucket } from '../utils/s3Storage.js';

// ============================================================================
// TF CONNECT — student social network (Student Portal → TF Connect → Network)
//   GET    /student-portal/social/me                    my profile + counts + whether it is complete
//   GET    /student-portal/social/search?q=             find students by name or Student ID (empty q → suggestions)
//   GET    /student-portal/social/profile/:id           one student's social profile + my relation to them
//   POST   /student-portal/social/follow/:id            send a follow request
//   DELETE /student-portal/social/follow/:id            unfollow, or cancel my pending request
//   GET    /student-portal/social/requests              incoming + sent pending requests
//   POST   /student-portal/social/requests/:id/accept   accept :id's request to follow me
//   POST   /student-portal/social/requests/:id/reject   reject it (deleted, they may ask again)
//   DELETE /student-portal/social/followers/:id         remove someone who follows me
//   GET    /student-portal/social/:id/followers         followers list   (me, or a student I follow)
//   GET    /student-portal/social/:id/following         following list   (me, or a student I follow)
//   POST   /student-portal/social/photo                 upload / replace my profile picture { dataUrl }
//   DELETE /student-portal/social/photo                 remove my profile picture (back to the default avatar)
//   PUT    /student-portal/social/profile               edit my bio, and my gender if the record has none { bio, gender }
// Everything is pinned to the signed-in student (req.user.studentId). Only name,
// Student ID, branch, course, gender (for the default avatar) and photo are shared —
// never phone, email or fees. Two students can message each other once either
// one's follow request to the other is accepted (checked again in studentMessages.js).
// ============================================================================

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const escRx = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const prefsOf = (st) => st?.portalPrefs || {};
const blockedBy = (st) => new Set((prefsOf(st).blocked || []).map(String));
const hiddenFromSearch = (st) => (prefsOf(st).privacy || {}).dir === false;
const branchOf = (st) => clean(st?.branch || st?.location || '', 80);
const SOCIAL_SELECT = 'studentId name branch location course batchName gender profilePhoto socialBio portalPrefs leadId phone status';
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const FOLLOW_REQUESTS_PER_DAY = 60;

export const normGender = (g) => {
  const v = String(g || '').trim().toLowerCase();
  if (/^(f|female|woman|girl|lady)$/.test(v) || v.startsWith('fem')) return 'female';
  if (/^(m|male|man|boy)$/.test(v) || v === 'gents') return 'male';
  return '';
};

// Signed link to the student's picture (null → the app shows the gender default avatar)
export const photoUrlOf = (st) => (st?.profilePhoto?.key
  ? signedUrlForStoredFile({ storageKey: st.profilePhoto.key, expiresIn: 6 * 3600 })
  : null);

// Fill in gender for students whose admission record has none, from the enquiry
// (StudentLead) they came from — by leadId, else by phone. Saved once on the student.
export async function fillGenders(list) {
  const missing = (list || []).filter((s) => s && !normGender(s.gender) && !s._genderChecked);
  if (!missing.length) return list;
  try {
    const leadIds = missing.map((s) => s.leadId).filter((id) => /^[a-f0-9]{24}$/i.test(String(id || '')));
    const phones = missing.filter((s) => !s.leadId && s.phone).map((s) => String(s.phone));
    if (!leadIds.length && !phones.length) return list;
    const leads = await StudentLead.find({
      $or: [
        ...(leadIds.length ? [{ _id: { $in: leadIds } }] : []),
        ...(phones.length ? [{ phone: { $in: phones } }] : [])
      ],
      gender: { $nin: [null, ''] }
    }).select('_id phone gender').lean().catch(() => []);
    const byId = new Map(leads.map((l) => [String(l._id), l]));
    const byPhone = new Map(leads.map((l) => [String(l.phone), l]));
    const writes = [];
    for (const s of missing) {
      const lead = byId.get(String(s.leadId || '')) || byPhone.get(String(s.phone || ''));
      const g = normGender(lead?.gender);
      s._genderChecked = true;
      if (g) {
        s.gender = g;
        writes.push({ updateOne: { filter: { studentId: s.studentId }, update: { $set: { gender: g } } } });
      }
    }
    if (writes.length) await Student.bulkWrite(writes, { ordered: false }).catch(() => {});
  } catch (_) { /* default avatar falls back to neutral */ }
  return list;
}

// Public card for one student (what other students may see)
export const cardOf = (p) => ({
  id: p.studentId,
  name: clean(p.name, 80),
  branch: branchOf(p),
  course: clean(p.course, 80),
  gender: normGender(p.gender),
  bio: clean(p.socialBio, 150),
  photo: photoUrlOf(p)
});

export async function areConnected(a, b) {
  if (!a || !b || a === b) return false;
  return Boolean(await StudentFollow.exists({
    status: 'accepted',
    $or: [{ followerId: a, followingId: b }, { followerId: b, followingId: a }]
  }));
}

export function registerStudentSocialRoutes(router, deps) {
  const { findPortalStudent, pushNotification } = deps;

  const me = async (req, res) => {
    if (req.user?.department !== 'student') { res.status(403).json({ error: 'Only students can use TF Connect' }); return null; }
    const st = await findPortalStudent({ studentId: req.user?.studentId, email: req.user?.email });
    if (!st) { res.status(404).json({ error: 'Student record not found' }); return null; }
    return st;
  };
  const peerOf = (id) => Student.findOne({ studentId: clean(id, 60) }).select(SOCIAL_SELECT).lean();
  const isDropped = (p) => /drop|discontinu|inactive|cancel/i.test(String(p?.status || ''));

  // My relation with many students at once
  async function relationsFor(myId, ids) {
    if (!ids.length) return new Map();
    const rows = await StudentFollow.find({
      $or: [{ followerId: myId, followingId: { $in: ids } }, { followerId: { $in: ids }, followingId: myId }]
    }).select('followerId followingId status').lean();
    const map = new Map(ids.map((id) => [id, { following: 'none', followsYou: 'none' }]));
    for (const r of rows) {
      if (r.followerId === myId && map.has(r.followingId)) map.get(r.followingId).following = r.status === 'accepted' ? 'accepted' : 'requested';
      if (r.followingId === myId && map.has(r.followerId)) map.get(r.followerId).followsYou = r.status === 'accepted' ? 'accepted' : 'requested';
    }
    for (const v of map.values()) v.canMessage = v.following === 'accepted' || v.followsYou === 'accepted';
    return map;
  }
  async function cardsWithRelation(myId, people) {
    await fillGenders(people);
    const rel = await relationsFor(myId, people.map((p) => p.studentId));
    return people.map((p) => ({ ...cardOf(p), relation: rel.get(p.studentId) || { following: 'none', followsYou: 'none', canMessage: false } }));
  }
  const countsOf = async (id) => {
    const [followers, following] = await Promise.all([
      StudentFollow.countDocuments({ followingId: id, status: 'accepted' }),
      StudentFollow.countDocuments({ followerId: id, status: 'accepted' })
    ]);
    return { followers, following };
  };
  const notify = (to, title, message) => pushNotification({
    audience: 'student', type: 'social', recipientId: to, studentId: to, title, message, createdBy: 'TF Connect'
  }).catch(() => {});

  router.get('/student-portal/social/me', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const obj = st.toObject ? st.toObject() : st;
      await fillGenders([obj]);
      const [counts, requestsIn, requestsOut] = await Promise.all([
        countsOf(st.studentId),
        StudentFollow.countDocuments({ followingId: st.studentId, status: 'pending' }),
        StudentFollow.countDocuments({ followerId: st.studentId, status: 'pending' })
      ]);
      res.json({
        profile: { ...cardOf(obj), batch: clean(obj.batchName, 80) },
        counts: { ...counts, requestsIn, requestsOut },
        profileComplete: Boolean(obj.profilePhoto?.key),
        // Name, Student ID, branch and course come from the admission record (HR edits them)
        genderOnRecord: Boolean(normGender(obj.gender)),
        photoStorage: isS3Configured()
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/social/search', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const q = clean(req.query.q, 60);
      const blocked = blockedBy(st);
      let people;
      if (q.length >= 2) {
        const rx = new RegExp(escRx(q), 'i');
        people = await Student.find({
          studentId: { $nin: [st.studentId, null, ''] },
          $or: [{ name: rx }, { studentId: new RegExp(`^${escRx(q)}`, 'i') }]
        }).select(SOCIAL_SELECT).limit(80).lean();
      } else {
        // Suggestions: my batch first, then my branch
        const or = [];
        if (st.batchName) or.push({ batchName: st.batchName });
        const br = branchOf(st);
        if (br) or.push({ branch: br }, { location: br });
        people = or.length
          ? await Student.find({ studentId: { $nin: [st.studentId, null, ''] }, $or: or }).select(SOCIAL_SELECT).sort({ updatedAt: -1 }).limit(60).lean()
          : [];
      }
      people = people.filter((p) => !isDropped(p) && !hiddenFromSearch(p) && !blockedBy(p).has(st.studentId) && !blocked.has(p.studentId)).slice(0, 30);
      if (q.length < 2 && st.batchName) {
        const mine = String(st.batchName).toLowerCase();
        people.sort((a, b) => Number(String(b.batchName || '').toLowerCase() === mine) - Number(String(a.batchName || '').toLowerCase() === mine));
      }
      res.json(await cardsWithRelation(st.studentId, people));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/student-portal/social/profile/:id', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const peer = await peerOf(req.params.id);
      if (!peer || isDropped(peer)) return res.status(404).json({ error: 'Student not found' });
      const self = peer.studentId === st.studentId;
      if (!self && (blockedBy(peer).has(st.studentId) || blockedBy(st).has(peer.studentId))) return res.status(404).json({ error: 'Student not found' });
      const [card] = await cardsWithRelation(st.studentId, [peer]);
      const counts = await countsOf(peer.studentId);
      const rel = self ? { following: 'self', followsYou: 'self', canMessage: false } : card.relation;
      res.json({
        ...card,
        relation: rel,
        self,
        counts,
        // Follower / following lists are open to the student and to people who follow them
        canSeeLists: self || rel.following === 'accepted'
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/student-portal/social/follow/:id', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      if (!st.profilePhoto?.key) return res.status(400).json({ error: 'Add your profile picture first — it is needed to complete your TF Connect profile.', code: 'PHOTO_REQUIRED' });
      const peer = await peerOf(req.params.id);
      if (!peer || peer.studentId === st.studentId || isDropped(peer)) return res.status(404).json({ error: 'Student not found' });
      if (blockedBy(peer).has(st.studentId) || blockedBy(st).has(peer.studentId)) return res.status(403).json({ error: 'You can’t follow this student.' });
      const existing = await StudentFollow.findOne({ followerId: st.studentId, followingId: peer.studentId }).lean();
      if (existing) return res.json({ status: existing.status === 'accepted' ? 'accepted' : 'requested' });
      const today = await StudentFollow.countDocuments({ followerId: st.studentId, createdAt: { $gte: new Date(Date.now() - 864e5) } });
      if (today >= FOLLOW_REQUESTS_PER_DAY) return res.status(429).json({ error: `You have sent ${FOLLOW_REQUESTS_PER_DAY} follow requests today — try again tomorrow.` });
      try {
        await StudentFollow.create({ followerId: st.studentId, followingId: peer.studentId, status: 'pending' });
      } catch (e) {
        if (e?.code !== 11000) throw e; // double click — already created
      }
      await notify(peer.studentId, `${clean(st.name, 60)} wants to follow you`, `${st.studentId}${branchOf(st) ? ` · ${branchOf(st)}` : ''} — open TF Connect → Requests to accept or reject.`);
      res.status(201).json({ status: 'requested' });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.delete('/student-portal/social/follow/:id', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const r = await StudentFollow.deleteOne({ followerId: st.studentId, followingId: clean(req.params.id, 60) });
      res.json({ ok: true, removed: r.deletedCount > 0 });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.get('/student-portal/social/requests', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const [incoming, sent] = await Promise.all([
        StudentFollow.find({ followingId: st.studentId, status: 'pending' }).sort({ createdAt: -1 }).limit(200).lean(),
        StudentFollow.find({ followerId: st.studentId, status: 'pending' }).sort({ createdAt: -1 }).limit(200).lean()
      ]);
      const ids = [...new Set([...incoming.map((r) => r.followerId), ...sent.map((r) => r.followingId)])];
      const people = ids.length ? await Student.find({ studentId: { $in: ids } }).select(SOCIAL_SELECT).lean() : [];
      const cards = new Map((await cardsWithRelation(st.studentId, people)).map((c) => [c.id, c]));
      res.json({
        incoming: incoming.map((r) => cards.get(r.followerId) && { ...cards.get(r.followerId), requestedAt: r.createdAt }).filter(Boolean),
        sent: sent.map((r) => cards.get(r.followingId) && { ...cards.get(r.followingId), requestedAt: r.createdAt }).filter(Boolean)
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/student-portal/social/requests/:id/:action', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const action = String(req.params.action);
      if (!['accept', 'reject'].includes(action)) return res.status(400).json({ error: 'action must be accept or reject' });
      const fromId = clean(req.params.id, 60);
      const reqDoc = await StudentFollow.findOne({ followerId: fromId, followingId: st.studentId, status: 'pending' });
      if (!reqDoc) return res.status(404).json({ error: 'This follow request is no longer pending.' });
      if (action === 'reject') {
        await reqDoc.deleteOne();
        return res.json({ ok: true, status: 'rejected' });
      }
      reqDoc.status = 'accepted';
      reqDoc.respondedAt = new Date();
      await reqDoc.save();
      await notify(fromId, `${clean(st.name, 60)} accepted your follow request`, 'You can now message each other in TF Connect → Personal Messages.');
      res.json({ ok: true, status: 'accepted' });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.delete('/student-portal/social/followers/:id', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const r = await StudentFollow.deleteOne({ followerId: clean(req.params.id, 60), followingId: st.studentId });
      res.json({ ok: true, removed: r.deletedCount > 0 });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  const listRoute = (kind) => async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const id = clean(req.params.id, 60) === 'me' ? st.studentId : clean(req.params.id, 60);
      if (id !== st.studentId) {
        const iFollow = await StudentFollow.exists({ followerId: st.studentId, followingId: id, status: 'accepted' });
        if (!iFollow) return res.status(403).json({ error: 'Follow this student to see their followers and following.' });
      }
      const rows = kind === 'followers'
        ? await StudentFollow.find({ followingId: id, status: 'accepted' }).sort({ respondedAt: -1 }).limit(500).lean()
        : await StudentFollow.find({ followerId: id, status: 'accepted' }).sort({ respondedAt: -1 }).limit(500).lean();
      const ids = rows.map((r) => (kind === 'followers' ? r.followerId : r.followingId));
      const people = ids.length ? await Student.find({ studentId: { $in: ids } }).select(SOCIAL_SELECT).lean() : [];
      const blocked = blockedBy(st);
      const visible = people.filter((p) => !isDropped(p) && !blocked.has(p.studentId) && !blockedBy(p).has(st.studentId));
      const order = new Map(ids.map((x, i) => [x, i]));
      const cards = await cardsWithRelation(st.studentId, visible);
      res.json(cards.sort((a, b) => order.get(a.id) - order.get(b.id)));
    } catch (e) { res.status(500).json({ error: e.message }); }
  };
  router.get('/student-portal/social/:id/followers', listRoute('followers'));
  router.get('/student-portal/social/:id/following', listRoute('following'));

  router.put('/student-portal/social/profile', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const set = {};
      if (req.body?.bio !== undefined) {
        const bio = String(req.body.bio || '').replace(/\s+/g, ' ').trim();
        if (bio.length > 150) return res.status(400).json({ error: 'Keep your bio within 150 characters.' });
        // Same rule as chats: no phone numbers, emails or links on profiles
        if (/(\d[\s-]?){8,}/.test(bio)) return res.status(400).json({ error: 'Phone numbers are not allowed in your bio.' });
        if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(bio)) return res.status(400).json({ error: 'Email addresses are not allowed in your bio.' });
        if (/(https?:\/\/|www\.|\.(com|in|net|org|me|ly|io)\b)/i.test(bio)) return res.status(400).json({ error: 'Links are not allowed in your bio.' });
        set.socialBio = bio;
      }
      if (req.body?.gender !== undefined) {
        const g = normGender(req.body.gender);
        if (!g) return res.status(400).json({ error: 'Choose Male or Female.' });
        const obj = st.toObject ? st.toObject() : st;
        await fillGenders([obj]);
        // Gender comes from the admission / enquiry record; students may only fill it in when it is missing
        if (normGender(obj.gender) && normGender(obj.gender) !== g) return res.status(403).json({ error: 'Your gender is already on your admission record. Ask your HR to correct it.' });
        set.gender = g;
      }
      if (!Object.keys(set).length) return res.status(400).json({ error: 'Nothing to update.' });
      await Student.updateOne({ _id: st._id }, { $set: set });
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.delete('/student-portal/social/photo', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      const key = st.profilePhoto?.key || '';
      await Student.updateOne({ _id: st._id }, { $set: { profilePhoto: { key: '', updatedAt: new Date() } } });
      // Only our own profile-photo keys are deleted from storage
      if (key.startsWith('profile-photos/students/') && isS3Configured()) await deleteObjectIn(s3Bucket(), key).catch(() => {});
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // Profile picture: the browser crops / shrinks it and sends a JPEG/PNG/WebP data URL
  router.post('/student-portal/social/photo', async (req, res) => {
    try {
      const st = await me(req, res); if (!st) return;
      if (!isS3Configured()) return res.status(503).json({ error: 'Photo storage is not set up on the server.' });
      const m = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.dataUrl || ''));
      if (!m) return res.status(400).json({ error: 'Upload a JPG, PNG or WebP photo.' });
      const buf = Buffer.from(m[3], 'base64');
      if (!buf.length || buf.length > MAX_PHOTO_BYTES) return res.status(413).json({ error: 'The photo must be under 3 MB.' });
      // Check the file really is that image type (magic bytes)
      const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
      const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
      if (!(isJpeg || isPng || isWebp)) return res.status(400).json({ error: 'That file is not a valid photo.' });
      const ext = isJpeg ? 'jpg' : isPng ? 'png' : 'webp';
      const safeId = String(st.studentId).replace(/[^a-zA-Z0-9_-]/g, '_');
      const key = `profile-photos/students/${safeId}/${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
      await putObjectBuffer(key, buf, m[1]);
      await Student.updateOne({ _id: st._id }, { $set: { profilePhoto: { key, updatedAt: new Date() } } });
      res.json({ ok: true, photo: signedUrlForStoredFile({ storageKey: key, expiresIn: 6 * 3600 }) });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}
