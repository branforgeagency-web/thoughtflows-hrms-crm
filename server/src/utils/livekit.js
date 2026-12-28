import jwt from 'jsonwebtoken';

// ThoughtFlows Live Classroom — LiveKit video layer (replaces Zoom for classes).
// Access tokens are plain HS256 JWTs in LiveKit's format, signed with the
// project's API secret, so no extra server package is needed.
//
// .env:
//   LIVEKIT_URL=wss://<your-project>.livekit.cloud
//   LIVEKIT_API_KEY=...
//   LIVEKIT_API_SECRET=...

const cfg = () => ({
  url: String(process.env.LIVEKIT_URL || '').trim(),
  key: String(process.env.LIVEKIT_API_KEY || '').trim(),
  secret: String(process.env.LIVEKIT_API_SECRET || '').trim()
});

export const livekitConfigured = () => {
  const c = cfg();
  return Boolean(c.url && c.key && c.secret);
};

export const livekitUrl = () => cfg().url;

export const classRoomName = (sess) => `tf-class-${sess._id}`;

export const LIVEKIT_NOT_CONFIGURED =
  'The live classroom is not set up yet. Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET to the server environment.';

// Room rules → LiveKit source names
const allowedSources = (allow) => [
  ...(allow.mic !== false ? ['microphone'] : []),
  ...(allow.video !== false ? ['camera'] : []),
  ...(allow.share !== false ? ['screen_share', 'screen_share_audio'] : [])
];

// Join token for one person in one room.
//   host=true  → trainer: room admin (can mute / remove others)
//   host=false → student: can talk, share camera/screen when allowed, chat
//   allow       → meetings: { mic, video, share } a non-host may use (default: everything)
export function livekitToken({ room, identity, name = '', host = false, metadata = {}, ttlSeconds = 6 * 3600, allow = null }) {
  const c = cfg();
  const now = Math.floor(Date.now() / 1000);
  const sources = host || !allow ? null : allowedSources(allow);
  return jwt.sign(
    {
      iss: c.key,
      sub: identity,
      jti: `${identity}-${now}`,
      nbf: now - 10,
      exp: now + ttlSeconds,
      name,
      metadata: JSON.stringify({ ...metadata, role: host ? 'trainer' : 'student' }),
      video: {
        room,
        roomJoin: true,
        roomAdmin: Boolean(host),
        canPublish: !sources || sources.length > 0,
        canSubscribe: true,
        canPublishData: true,
        canUpdateOwnMetadata: true,
        ...(sources?.length ? { canPublishSources: sources } : {})
      }
    },
    c.secret,
    { algorithm: 'HS256' }
  );
}

// Server-side admin token (RoomService API). Admin rights count only for the room named in it.
function adminToken(room = '') {
  const c = cfg();
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { iss: c.key, sub: 'thoughtflows-server', nbf: now - 10, exp: now + 300, video: { roomCreate: true, roomList: true, roomAdmin: true, ...(room ? { room } : {}) } },
    c.secret,
    { algorithm: 'HS256' }
  );
}

async function roomService(method, body) {
  if (!livekitConfigured()) return null;
  const base = livekitUrl().replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
  const res = await fetch(`${base}/twirp/livekit.RoomService/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken(body?.room)}` },
    body: JSON.stringify(body || {})
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// Closes the room for everyone (End Class). Never throws — ending the class in
// our DB must not fail because LiveKit is unreachable.
export async function endLivekitRoom(room) {
  if (!room) return;
  try { await roomService('DeleteRoom', { room }); } catch (e) { console.warn('LiveKit DeleteRoom:', e.message); }
}

// Who is in the room right now: [{ identity, name }]
export async function listLivekitParticipants(room) {
  if (!room) return [];
  try {
    const r = await roomService('ListParticipants', { room });
    return (r?.data?.participants || []).map((p) => ({ identity: p.identity, name: p.name || p.identity }));
  } catch (_) { return []; }
}

// Trainer removes a participant from the room
export async function removeLivekitParticipant(room, identity) {
  return roomService('RemoveParticipant', { room, identity });
}

// Open a room before anyone joins. It stays open 10 minutes with nobody in it, so a class survives
// the trainer's internet dropping, or the trainer visiting a group.
export async function openLivekitRoom(room) {
  try { await roomService('CreateRoom', { name: room, empty_timeout: 600, departure_timeout: 600 }); } catch (e) { console.warn('LiveKit CreateRoom:', e.message); }
}

// A small message from the server to everyone in the room (nobody there → nothing happens)
export async function sendLivekitData(room, topic, msg) {
  try { await roomService('SendData', { room, topic, kind: 'RELIABLE', data: Buffer.from(JSON.stringify(msg)).toString('base64') }); } catch (e) { console.warn('LiveKit SendData:', e.message); }
}

// Meeting state every screen reads (locked, what is allowed, who is host, spotlight).
// It lives on the room itself, so people who join later get it too.
export async function setLivekitRoomState(room, state) {
  const metadata = JSON.stringify(state || {});
  const r = await roomService('UpdateRoomMetadata', { room, metadata });
  // Nobody has joined yet: open the room with it
  if (r && !r.ok) await roomService('CreateRoom', { name: room, metadata, empty_timeout: 600, departure_timeout: 600 });
}

// What everyone in the room may do, after the host changed the rules or the hosts.
// isHost(identity) → true for people the rules don't apply to.
export async function applyLivekitRules(room, allow, isHost) {
  const r = await roomService('ListParticipants', { room });
  if (!r?.ok) return;
  // Not the recorder: changing its permissions would show it in the meeting and hide the REC sign
  const people = (r.data?.participants || []).filter((p) => !p.permission?.recorder && !/^EG_/.test(p.identity));
  await Promise.all(people.map((p) => {
    const sources = isHost(p.identity) ? ['microphone', 'camera', 'screen_share', 'screen_share_audio'] : allowedSources(allow);
    return roomService('UpdateParticipant', {
      room, identity: p.identity,
      permission: { can_subscribe: true, can_publish: sources.length > 0, can_publish_data: true, can_update_metadata: true, can_publish_sources: sources.map((s) => s.toUpperCase()) }
    });
  }));
}

// ---- Class recording (LiveKit Egress → our S3 bucket) ---------------------
// The whole room (speaker layout: trainer's screen/camera large, audio of
// everyone) is recorded to one MP4 at `filepath` in the S3 bucket.
// .env: CLASS_RECORDING=off disables it · CLASS_RECORDING_PRESET (default H264_720P_30)
function recordToken() {
  const c = cfg();
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { iss: c.key, sub: 'thoughtflows-recorder', nbf: now - 10, exp: now + 300, video: { roomRecord: true, roomCreate: true, roomAdmin: true } },
    c.secret,
    { algorithm: 'HS256' }
  );
}

async function twirp(service, method, body) {
  const base = livekitUrl().replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
  const res = await fetch(`${base}/twirp/livekit.${service}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${recordToken()}` },
    body: JSON.stringify(body || {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data?.msg || data?.message || `LiveKit ${method} failed (${res.status})`);
    e.status = res.status;
    throw e;
  }
  return data;
}

export const classRecordingEnabled = () => livekitConfigured() && String(process.env.CLASS_RECORDING || 'on').toLowerCase() !== 'off';

export async function startRoomRecording(room, filepath) {
  const bucket = process.env.AWS_STORAGE_BUCKET_NAME || process.env.S3_BUCKET || '';
  if (!bucket || !process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    throw new Error('S3 is not configured on the server (AWS_* keys) — class recording needs it.');
  }
  // The room must exist before a recorder can join it (the trainer may not have connected yet)
  await twirp('RoomService', 'CreateRoom', { name: room, empty_timeout: 600 }).catch(() => {});
  const data = await startEgress({
    room_name: room,
    layout: process.env.CLASS_RECORDING_LAYOUT || 'speaker',
    preset: process.env.CLASS_RECORDING_PRESET || 'H264_720P_30',
    file_outputs: [{
      file_type: 'MP4',
      filepath,
      s3: {
        access_key: process.env.AWS_ACCESS_KEY_ID,
        secret: process.env.AWS_SECRET_ACCESS_KEY,
        region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1',
        bucket
      }
    }]
  });
  return { egressId: data.egress_id || data.egressId || '', status: data.status || '' };
}

async function startEgress(body) {
  try { return await twirp('Egress', 'StartRoomCompositeEgress', body); } catch (e) {
    console.warn('LiveKit StartRoomCompositeEgress:', e.status || '', e.message);
    // LiveKit answers 503 when no recorder takes the job
    if (e.status === 503 || /no response from servers|not enough cpu|resource exhausted/i.test(e.message)) {
      throw new Error('the recording server is busy with another recording, or it is not running. Try again in a few minutes.');
    }
    throw e;
  }
}

// What the recorder says about one recording: { status, error }, or null when it does
// not know it. status: STARTING | ACTIVE | ENDING | COMPLETE | FAILED | ABORTED | LIMIT_REACHED
const EGRESS_STATUS = ['STARTING', 'ACTIVE', 'ENDING', 'COMPLETE', 'FAILED', 'ABORTED', 'LIMIT_REACHED'];
export async function getRoomRecording(egressId) {
  const data = await twirp('Egress', 'ListEgress', { egress_id: egressId });
  const it = (data.items || [])[0];
  if (!it) return null;
  const status = typeof it.status === 'number' ? EGRESS_STATUS[it.status] : String(it.status || 'STARTING').replace(/^EGRESS_/, '');
  return { status, error: it.error || '' };
}

export async function stopRoomRecording(egressId) {
  if (!egressId) return null;
  try { return await twirp('Egress', 'StopEgress', { egress_id: egressId }); } catch (e) {
    // Already finished (room closed) is fine
    console.warn('LiveKit StopEgress:', e.message);
    return null;
  }
}

// ---- Host moderation (participants list: mute mic / stop camera) ----------
// The browser sends back the LiveKit token it joined with. We verify it with
// our API secret, so the room and identity can't be faked, and only a token
// issued as room admin (trainer / meeting host / interviewer) may moderate.
export function verifyLivekitToken(token) {
  try {
    const c = cfg();
    const p = jwt.verify(String(token || ''), c.secret, { algorithms: ['HS256'] });
    if (!p?.video?.room) return null;
    let metadata = {};
    try { metadata = JSON.parse(p.metadata || '{}'); } catch (_) { /* ignore */ }
    return { room: p.video.room, identity: p.sub, name: p.name || '', admin: Boolean(p.video.roomAdmin), metadata };
  } catch (_) { return null; }
}

// Protobuf enums may come back as names or numbers depending on the server build
const SRC = { 0: 'UNKNOWN', 1: 'CAMERA', 2: 'MICROPHONE', 3: 'SCREEN_SHARE', 4: 'SCREEN_SHARE_AUDIO' };
const TYPE = { 0: 'AUDIO', 1: 'VIDEO', 2: 'DATA' };
const norm = (v, map) => (typeof v === 'number' ? map[v] : String(v || '').toUpperCase()) || '';
function trackKind(t) {
  const src = norm(t.source, SRC);
  const type = norm(t.type, TYPE);
  if (src === 'MICROPHONE' || (src === 'UNKNOWN' || !src) && type === 'AUDIO') return 'mic';
  if (src === 'CAMERA' || (src === 'UNKNOWN' || !src) && type === 'VIDEO') return 'camera';
  if (src === 'SCREEN_SHARE' || src === 'SCREEN_SHARE_AUDIO') return 'screen';
  return '';
}

// Mute the given kinds ('mic' | 'camera' | 'screen') of one participant, or of
// everyone except `exceptIdentity` when identity is '*'. LiveKit lets a host
// only turn things OFF; the participant turns them back on themselves.
// Returns how many tracks were muted.
export async function muteLivekitTracks(room, identity, kinds, exceptIdentity = '') {
  const r = await roomService('ListParticipants', { room });
  if (!r?.ok) throw new Error('Could not reach the live room. Please try again.');
  const want = new Set(kinds);
  let muted = 0;
  for (const p of r.data?.participants || []) {
    if (identity === '*' ? p.identity === exceptIdentity : p.identity !== identity) continue;
    for (const t of p.tracks || []) {
      if (t.muted || !want.has(trackKind(t))) continue;
      const m = await roomService('MutePublishedTrack', { room, identity: p.identity, track_sid: t.sid, muted: true });
      if (m?.ok) muted += 1;
    }
  }
  return muted;
}
