// Heavy report pages (analytics, alerts, packages, marketing totals …) are worked out from whole
// collections. The finished answer is kept for up to a minute, per person and per filter, and
// people asking together share one calculation.
//
// It never hides a change made in the portal: every successful save empties it at once, and an
// answer that was being worked out while something was saved is not kept. The minute only covers
// changes made outside a request (background jobs, or another copy of the server).
const PATHS = new Set([
  '/training/alerts', '/training/academic-analytics', '/training/demo-regions', '/training/mastery-lab',
  '/training/student-master', '/training/trainer-master', '/training/modules/summary',
  '/trainer/dmaic', '/trainer/operational-waste', '/trainer360/eod/history', '/trainer360/trainer-team',
  '/leads/transfer/options', '/test-packages', '/test-series', '/question-bank/imports', '/course-builder/bank-topics',
  '/marketing/sources', '/marketing/demands', '/registration-forms/stats', '/feedback/summary', '/hr/lms/certifications'
]);
// Saves that none of these reports read. They come every few seconds, and would keep it always empty
const UNRELATED = /^\/(attendance\/me|notifications|auth|staff-chat|voice|live-room)(\/|$)/i;
const KEEP_MS = 60 * 1000;
const MAX_CHARS = 24 * 1024 * 1024; // all answers together, so a small server never runs short of memory

const kept = new Map(); // key → { at, body }
const building = new Map(); // key → promise of the body, or null when it failed
let saves = 0;
let size = 0;

const drop = (key) => { size -= kept.get(key)?.body.length || 0; kept.delete(key); };
const keep = (key, body) => {
  drop(key);
  if (body.length > MAX_CHARS / 4) return;
  const now = Date.now();
  for (const [k, v] of kept) if (now - v.at >= KEEP_MS || size + body.length > MAX_CHARS) drop(k); // oldest first
  kept.set(key, { at: now, body });
  size += body.length;
};

// Who is asking, exactly: the same page is limited differently for each person, branch and desk
const HEADERS = ['x-view-as', 'x-view-as-tl', 'x-view-as-branch', 'x-active-branch', 'x-franchise-desk'];
const keyOf = (req) => {
  const u = { ...(req.user || {}) };
  delete u.iat; delete u.exp;
  return JSON.stringify([req.originalUrl, u, HEADERS.map((h) => req.headers[h] || '')]);
};

export function reportCache(req, res, next) {
  if (req.method !== 'GET') {
    if (!UNRELATED.test(req.path)) {
      const clear = () => { saves += 1; size = 0; kept.clear(); building.clear(); };
      clear(); // answers being worked out right now may miss this save
      res.on('finish', () => { if (res.statusCode < 400) clear(); });
    }
    return next();
  }
  if (!PATHS.has(req.path)) return next();
  const key = keyOf(req);
  const hit = kept.get(key);
  const send = (body) => res.type('application/json').send(body);
  if (hit && Date.now() - hit.at < KEEP_MS) return send(hit.body);
  const waiting = building.get(key);
  if (waiting) { waiting.then((body) => (body === null ? next() : send(body))); return undefined; }

  const startedAt = saves;
  let done;
  const mine = new Promise((resolve) => { done = resolve; });
  building.set(key, mine);
  const finish = (body) => { if (building.get(key) === mine) building.delete(key); done(body); };
  const json = res.json.bind(res);
  res.json = (data) => {
    res.json = json;
    if (res.statusCode !== 200) { finish(null); return json(data); }
    const body = JSON.stringify(data);
    if (saves === startedAt) keep(key, body);
    finish(body);
    return send(body);
  };
  res.on('close', () => finish(null)); // ended some other way: the others work it out themselves
  return next();
}
