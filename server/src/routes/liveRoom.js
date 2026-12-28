import mongoose from 'mongoose';
import StaffMeeting from '../models/StaffMeeting.js';
import { LiveRoom, LiveRoomPerson, LiveRoomPoll, LiveRoomVote } from '../models/LiveRoom.js';
import {
  applyLivekitRules, endLivekitRoom, livekitToken, livekitUrl, muteLivekitTracks, openLivekitRoom,
  removeLivekitParticipant, sendLivekitData, setLivekitRoomState, verifyLivekitToken
} from '../utils/livekit.js';

// ============================================================================
// Host tools inside a live room: lock, rules, remove, co-host, waiting room, polls,
// groups (breakout rooms), activity report.
//
// Every request carries the LiveKit token the person joined with. The server signed it, so the
// room and the person can't be faked, and it works for students, demo candidates and guests who
// have no login. Routes are POST /live/room/<action>.
// ============================================================================
const TOPIC = 'tf-room'; // "something changed, read the state again" / a message from the host
const WAIT_GONE_MS = 20000; // stopped asking to come in
const RULES = ['mic', 'video', 'share', 'chat', 'files'];
const isHostId = (id) => /^(trainer|interviewer|observer)-/.test(id);
export const mainRoomOf = (room) => String(room || '').split('--g')[0];
const groupRoom = (room, n) => `${room}--g${n}`;
const fail = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const allowOf = (r) => Object.fromEntries(RULES.map((k) => [k, k === 'files' ? r?.allow?.files === true : r?.allow?.[k] !== false]));

// Reading must not write: 50 students read this at once, and a write could undo the host's change
const ensureRoom = async (room) => await LiveRoom.findOne({ room })
  || LiveRoom.findOneAndUpdate({ room }, { $setOnInsert: { room } }, { upsert: true, new: true, setDefaultsOnInsert: true });
const isMeetingRoom = (room) => room.startsWith('tf-meet-');
async function meetingHosts(room) {
  const id = room.slice('tf-meet-'.length);
  const m = mongoose.isValidObjectId(id) ? await StaffMeeting.findById(id).select('hostKey coHosts').lean() : null;
  return m ? [m.hostKey, ...(m.coHosts || []).map((c) => c.key)].filter(Boolean).map((k) => `staff-${k}`) : [];
}

const openGroups = (r) => (r?.groups?.open && !(r.groups.endsAt && new Date(r.groups.endsAt) < new Date()) ? r.groups.list : []);
const allRooms = (r) => [r.room, ...(r.groups?.list || []).map((g) => groupRoom(r.room, g.n))];
const tellAll = (r, msg = { type: 'refresh' }) => Promise.all(allRooms(r).map((x) => sendLivekitData(x, TOPIC, msg)));

// Classes, demos, interviews: the room's own metadata carries the rules (meetings have their own, in api.js)
async function publish(r, { rules = false } = {}) {
  if (isMeetingRoom(r.room)) {
    // Only the groups: who the hosts are
    const hosts = openGroups(r).length ? await meetingHosts(r.room) : [];
    try { for (const g of openGroups(r)) await setLivekitRoomState(groupRoom(r.room, g.n), { hosts, owner: hosts[0] || '' }); } catch (e) { console.warn('Live room state:', e.message); }
    return;
  }
  const coHosts = (await LiveRoomPerson.find({ room: r.room, coHost: true }).select('identity').lean()).map((p) => p.identity);
  const state = { coHosts, locked: r.locked, allow: allowOf(r), spotlight: r.spotlight || '' };
  try {
    for (const room of [r.room, ...openGroups(r).map((g) => groupRoom(r.room, g.n))]) {
      await setLivekitRoomState(room, state);
      if (rules) await applyLivekitRules(room, allowOf(r), (id) => isHostId(id) || coHosts.includes(id));
    }
  } catch (e) { console.warn('Live room state:', e.message); }
}

// Trainer opens the room: it stays open for 10 minutes without anyone in it (network drop, or the
// trainer visiting a group), and starts with the rules set earlier in this class.
export async function openHostRoom(room) {
  await openLivekitRoom(room);
  await publish(await ensureRoom(room));
}

// Before a join token is given to anyone who is not a host.
//   → { waiting: true } the host has not let them in yet (ask again in a few seconds)
//   → { allow } they may come in · throws 403 / 423 with a message for the person
// ownLock: meetings keep their lock and removed list themselves.
export async function liveRoomGate(room, identity, name, { ownLock = false } = {}) {
  const r = await ensureRoom(room);
  const p = await LiveRoomPerson.findOne({ room, identity }).lean();
  if (p?.state === 'removed') throw fail(403, 'The host removed you from this class, so you can\'t join it again.');
  if (p?.state === 'denied' && Date.now() - new Date(p.updatedAt) < 60000) throw fail(403, 'The host did not let you in. You can ask again in a minute.');
  const known = p && ['in', 'admitted'].includes(p.state); // came back after a network drop
  if (!known && r.locked && !ownLock) throw fail(423, 'The host has locked this class. Ask your trainer to unlock it so you can join.');
  const waiting = !known && r.waitingRoom;
  await LiveRoomPerson.updateOne({ room, identity }, { $set: { name: text(name, 80), state: waiting ? 'waiting' : 'in', seenAt: new Date() } }, { upsert: true });
  if (!waiting) return { waiting: false, allow: isMeetingRoom(room) ? null : allowOf(r) };
  if (p?.state !== 'waiting') await sendLivekitData(room, TOPIC, { type: 'refresh' });
  return { waiting: true };
}

const reportRow = (p, votes, right, polls) => ({
  identity: p.identity, name: p.name || p.identity,
  minutes: Math.round(p.inSec / 60),
  onScreen: p.inSec ? Math.min(100, Math.round((p.onScreenSec / p.inSec) * 100)) : null,
  talkSec: Math.round(p.talkSec), camMin: Math.round(p.camSec / 60),
  chats: p.chats, hands: p.hands, reactions: p.reactions, answered: votes, right, polls
});
export async function engagementReport(room) {
  const [people, polls, votes] = await Promise.all([
    LiveRoomPerson.find({ room }).lean(), LiveRoomPoll.find({ room }).sort({ createdAt: 1 }).lean(), LiveRoomVote.find({ room }).lean()
  ]);
  const correct = new Map(polls.map((p) => [String(p._id), p.correct]));
  const rows = people.filter((p) => !isHostId(p.identity) && (p.inSec > 0 || p.state === 'in')).map((p) => {
    const mine = votes.filter((v) => v.identity === p.identity);
    return reportRow(p, mine.length, mine.filter((v) => correct.get(v.poll) >= 0 && correct.get(v.poll) === v.choice).length, polls.length);
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { people: rows, polls: polls.map((p) => pollView(p, votes, true)), quizzes: polls.filter((p) => p.correct >= 0).length };
}
function pollView(p, votes, full, me = '') {
  const id = String(p._id);
  const mine = votes.filter((v) => v.poll === id);
  const own = mine.find((v) => v.identity === me);
  const out = { id, question: p.question, options: p.options, open: p.open, shared: p.shared, quiz: p.correct >= 0, voted: own ? own.choice : null };
  if (full || p.shared) Object.assign(out, { correct: p.correct, counts: p.options.map((_, i) => mine.filter((v) => v.choice === i).length), answers: mine.length });
  if (full) out.who = mine.map((v) => ({ name: v.name, choice: v.choice }));
  return out;
}

export function registerLiveRoomRoutes(router) {
  // fn({ body, me, name, room, inRoom, host }) → the answer
  const route = (action, hostOnly, fn) => router.post(`/live/room/${action}`, async (req, res) => {
    try {
      const t = verifyLivekitToken(req.body?.token);
      if (!t) throw fail(401, 'Your classroom session has expired. Please rejoin.');
      const room = mainRoomOf(t.room);
      const me = t.identity;
      const person = await LiveRoomPerson.findOne({ room, identity: me }).select('coHost state name').lean();
      if (person?.state === 'removed') throw fail(403, 'You were removed from this class.');
      const host = t.admin || Boolean(person?.coHost) || (isMeetingRoom(room) && (await meetingHosts(room)).includes(me));
      if (hostOnly && !host) throw fail(403, 'Only the host can do this.');
      res.json(await fn({ body: req.body || {}, me, name: t.name || person?.name || '', room, inRoom: t.room, host }) || { ok: true });
    } catch (e) {
      if (!e.status) console.error('Live room:', action, e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. Please try again.' });
    }
  });

  const stateFor = async ({ room, me, host }) => {
    const r = await ensureRoom(room);
    const polls = await LiveRoomPoll.find(host ? { room } : { room, $or: [{ open: true }, { shared: true }] }).sort({ createdAt: -1 }).limit(host ? 30 : 5).lean();
    const votes = polls.length ? await LiveRoomVote.find({ poll: { $in: polls.map((p) => String(p._id)) } }).lean() : [];
    const groups = openGroups(r);
    const mine = groups.find((g) => g.members.includes(me));
    const out = {
      host, locked: r.locked, waitingRoom: r.waitingRoom, allow: allowOf(r), spotlight: r.spotlight,
      polls: polls.map((p) => pollView(p, votes, host, me)),
      groups: groups.length ? { endsAt: r.groups.endsAt, mine: mine ? { n: mine.n, name: mine.name } : null, ...(host ? { list: groups } : {}) } : null
    };
    if (host) {
      const people = await LiveRoomPerson.find({ room, $or: [{ state: 'waiting' }, { help: true }, { state: 'removed' }, { coHost: true }] }).lean();
      out.waiting = people.filter((p) => p.state === 'waiting' && Date.now() - new Date(p.seenAt) < WAIT_GONE_MS).map((p) => ({ identity: p.identity, name: p.name }));
      out.help = groups.length ? people.filter((p) => p.help).map((p) => ({ identity: p.identity, name: p.name })) : [];
      out.removed = people.filter((p) => p.state === 'removed').map((p) => ({ identity: p.identity, name: p.name }));
      out.coHosts = people.filter((p) => p.coHost).map((p) => p.identity);
    }
    return out;
  };
  route('state', false, stateFor);

  // { locked?, waitingRoom?, allow?: {mic, video, share, chat, files}, spotlight? }
  route('settings', true, async (c) => {
    const { body: b, room } = c;
    const set = {};
    if (typeof b.waitingRoom === 'boolean') set.waitingRoom = b.waitingRoom;
    if (typeof b.allow?.files === 'boolean') set['allow.files'] = b.allow.files;
    if (!isMeetingRoom(room)) {
      if (typeof b.locked === 'boolean') set.locked = b.locked;
      if (typeof b.spotlight === 'string') set.spotlight = b.spotlight.slice(0, 200);
      for (const k of ['mic', 'video', 'share', 'chat']) if (typeof b.allow?.[k] === 'boolean') set[`allow.${k}`] = b.allow[k];
    }
    await ensureRoom(room);
    const r = await LiveRoom.findOneAndUpdate({ room }, { $set: set }, { new: true });
    if (set.waitingRoom === false) await LiveRoomPerson.updateMany({ room, state: 'waiting' }, { $set: { state: 'admitted' } });
    await publish(r, { rules: ['mic', 'video', 'share'].some((k) => `allow.${k}` in set) });
    await tellAll(r);
    return stateFor(c);
  });

  // { identity, action: admit | deny | remove | allowback | cohost | uncohost }  (admit: identity '*' = everyone waiting)
  route('person', true, async (c) => {
    const { body: b, room, me, inRoom } = c;
    const id = text(b.identity, 200);
    const who = { room, identity: id };
    if (!id) throw fail(400, 'Pick a person.');
    const r = await ensureRoom(room);
    if (b.action === 'admit') await LiveRoomPerson.updateMany(id === '*' ? { room, state: 'waiting' } : { ...who, state: 'waiting' }, { $set: { state: 'admitted' } });
    else if (b.action === 'deny') await LiveRoomPerson.updateOne({ ...who, state: 'waiting' }, { $set: { state: 'denied' } });
    else if (b.action === 'allowback') await LiveRoomPerson.updateOne({ ...who, state: 'removed' }, { $set: { state: 'admitted' } });
    else if (isMeetingRoom(room)) throw fail(400, 'Use the meeting\'s own host controls for this.');
    else if (id === me || isHostId(id)) throw fail(400, 'This can\'t be done to a host.');
    else if (b.action === 'cohost' || b.action === 'uncohost') {
      await LiveRoomPerson.updateOne(who, { $set: { coHost: b.action === 'cohost', ...(b.name ? { name: text(b.name, 80) } : {}) } }, { upsert: true });
      await publish(r, { rules: true });
    } else if (b.action === 'remove') {
      await LiveRoomPerson.updateOne(who, { $set: { state: 'removed', coHost: false, help: false, ...(b.name ? { name: text(b.name, 80) } : {}) } }, { upsert: true });
      if (r.spotlight === id) { r.spotlight = ''; await LiveRoom.updateOne({ room }, { $set: { spotlight: '' } }); }
      await publish(r);
      const out = await removeLivekitParticipant(inRoom, id);
      if (out && !out.ok && out.status !== 404) throw fail(502, 'Could not remove them. Please try again.');
    } else throw fail(400, 'Unknown action.');
    await tellAll(r);
    return stateFor(c);
  });

  // Co-hosts too: { identity | '*', what: mic | camera | screen }
  route('mute', true, async ({ body: b, me, inRoom }) => {
    const id = text(b.identity, 200);
    if (!id) throw fail(400, 'Pick a person.');
    return { ok: true, muted: await muteLivekitTracks(inRoom, id, [['camera', 'screen'].includes(b.what) ? b.what : 'mic'], me) };
  });

  // ---- polls and quick quizzes: one open at a time
  route('poll', true, async (c) => {
    const { body: b, room } = c;
    const question = text(b.question, 300);
    const given = (Array.isArray(b.options) ? b.options : []).map((o) => text(o, 160));
    const options = given.filter(Boolean).slice(0, 6);
    if (!question) throw fail(400, 'Write the question.');
    if (options.length < 2) throw fail(400, 'Give at least 2 answers.');
    const right = Number.isInteger(b.correct) && given[b.correct] ? given.slice(0, b.correct).filter(Boolean).length : -1;
    await LiveRoomPoll.updateMany({ room, open: true }, { $set: { open: false } });
    await LiveRoomPoll.create({ room, question, options, correct: right < options.length ? right : -1 });
    await tellAll(await ensureRoom(room));
    return stateFor(c);
  });
  // { id, action: close | share | hide | delete }
  route('poll-update', true, async (c) => {
    const { body: b, room } = c;
    if (!mongoose.isValidObjectId(b.id)) throw fail(400, 'Unknown poll.');
    const which = { _id: b.id, room };
    if (b.action === 'delete') {
      if ((await LiveRoomPoll.deleteOne(which)).deletedCount) await LiveRoomVote.deleteMany({ poll: String(b.id) });
    } else {
      const set = { close: { open: false }, share: { open: false, shared: true }, hide: { shared: false } }[b.action];
      if (!set) throw fail(400, 'Unknown action.');
      await LiveRoomPoll.updateOne(which, { $set: set });
    }
    await tellAll(await ensureRoom(room));
    return stateFor(c);
  });
  route('vote', false, async (c) => {
    const { body: b, room, me, name } = c;
    const p = mongoose.isValidObjectId(b.id) ? await LiveRoomPoll.findOne({ _id: b.id, room }).lean() : null;
    if (!p?.open) throw fail(409, 'This poll is closed.');
    if (!Number.isInteger(b.choice) || !p.options[b.choice]) throw fail(400, 'Pick an answer.');
    // The first answer counts in a quiz; in a poll it can be changed while it is open
    const vote = { poll: String(p._id), identity: me };
    if (p.correct >= 0 && await LiveRoomVote.exists(vote)) throw fail(409, 'You have already answered.');
    await LiveRoomVote.updateOne(vote, { $set: { room, name, choice: b.choice } }, { upsert: true });
    return stateFor(c);
  });

  // ---- groups (breakout rooms): { groups: [{ name, members: [identity] }], minutes }
  route('groups-open', true, async (c) => {
    const { body: b, room } = c;
    const taken = new Set();
    const list = (Array.isArray(b.groups) ? b.groups : []).slice(0, 20).map((g, i) => ({
      n: i + 1, name: text(g?.name, 40) || `Group ${i + 1}`,
      members: (Array.isArray(g?.members) ? g.members : []).map((m) => text(m, 200)).filter((m) => m && !isHostId(m) && !taken.has(m) && taken.add(m))
    }));
    if (!list.some((g) => g.members.length)) throw fail(400, 'Put at least one person in a group.');
    const minutes = Math.min(120, Math.max(0, Number(b.minutes) || 0));
    await ensureRoom(room);
    const r = await LiveRoom.findOneAndUpdate({ room }, { $set: { groups: { open: true, endsAt: minutes ? new Date(Date.now() + minutes * 60000) : null, list } } }, { new: true });
    await LiveRoomPerson.updateMany({ room, help: true }, { $set: { help: false } });
    for (const g of list) await openLivekitRoom(groupRoom(room, g.n));
    await publish(r);
    await tellAll(r);
    return stateFor(c);
  });
  route('groups-close', true, async (c) => {
    const before = await ensureRoom(c.room);
    const r = await LiveRoom.findOneAndUpdate({ room: c.room }, { $set: { 'groups.open': false } }, { new: true });
    await LiveRoomPerson.updateMany({ room: c.room, help: true }, { $set: { help: false } });
    await tellAll(before);
    // Anyone still there after the message is brought back by the room closing
    setTimeout(() => { (r.groups?.list || []).forEach((g) => endLivekitRoom(groupRoom(c.room, g.n))); }, 15000).unref?.();
    return stateFor(c);
  });
  // Move one person: { identity, n } (n 0 = the main class)
  route('groups-move', true, async (c) => {
    const r = await ensureRoom(c.room);
    const id = text(c.body.identity, 200);
    if (!openGroups(r).length) throw fail(409, 'The groups are closed.');
    r.groups.list = r.groups.list.map((g) => ({ n: g.n, name: g.name, members: [...g.members.filter((m) => m !== id), ...(g.n === Number(c.body.n) ? [id] : [])] }));
    await LiveRoom.updateOne({ room: c.room }, { $set: { 'groups.list': r.groups.list } });
    await tellAll(r);
    return stateFor(c);
  });
  // Token for my group (a host: any group)
  route('groups-join', false, async ({ body: b, room, me, name, host }) => {
    const r = await ensureRoom(room);
    const g = openGroups(r).find((x) => (host ? x.n === Number(b.n) : x.members.includes(me)));
    if (!g) throw fail(404, 'You are not in a group now.');
    if (host) await LiveRoomPerson.updateMany({ room, identity: { $in: g.members }, help: true }, { $set: { help: false } });
    const token = livekitToken({ room: groupRoom(room, g.n), identity: me, name, host, allow: host || isMeetingRoom(room) ? null : allowOf(r), metadata: { group: g.name } });
    return { serverUrl: livekitUrl(), token, group: { n: g.n, name: g.name } };
  });
  route('help', false, async ({ room, me, body: b }) => {
    await LiveRoomPerson.updateOne({ room, identity: me }, { $set: { help: b.on !== false } });
    await tellAll(await ensureRoom(room));
  });
  route('say', true, async ({ room, body: b, name }) => {
    const message = text(b.text, 300);
    if (!message) throw fail(400, 'Write a message.');
    await tellAll(await ensureRoom(room), { type: 'say', text: message, from: name });
  });

  // ---- activity: what my own screen counted since the last time
  route('stats', false, async ({ room, me, name, body: b }) => {
    const num = (v, max) => Math.min(max, Math.max(0, Number(v) || 0));
    const sec = num(b.inSec, 180);
    if (!sec) return;
    await LiveRoomPerson.updateOne({ room, identity: me }, {
      $inc: { inSec: sec, onScreenSec: num(b.onScreenSec, sec), talkSec: num(b.talkSec, sec), camSec: num(b.camSec, sec), chats: num(b.chats, 60), hands: num(b.hands, 30), reactions: num(b.reactions, 60) },
      $set: { seenAt: new Date() }, $setOnInsert: { name }
    }, { upsert: true });
  });
  route('report', true, ({ room }) => engagementReport(room));
}
