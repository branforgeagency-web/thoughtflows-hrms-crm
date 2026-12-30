// Request timing: adds a Server-Timing header (visible in the browser's
// Network tab → Timing) and logs every API call slower than SLOW_REQUEST_MS
// (default 800 ms) as  [slow] 2350ms GET /api/leads?branch=Hopes … (user, role)
// so the calls that keep a dashboard from loading in 2 s can be found in the
// Render logs.
//
// It also keeps per-endpoint stats in memory (since the last server start /
// reset) for the Admin → Speed Monitor tab: calls, average, p95, slowest, and
// the last few slow calls with who made them.
const SLOW_MS = Number(process.env.SLOW_REQUEST_MS) || 800;
const SAMPLE = 100;             // recent durations kept per endpoint (for p95)
const MAX_ROUTES = 600;

const stats = new Map();
let since = new Date();

// /api/students/6b0e…/payments?x=1 → /api/students/:id/payments
const routeKey = (method, url) => {
  const path = String(url || '').split('?')[0]
    .replace(/\/[0-9a-f]{24}(?=\/|$)/gi, '/:id')
    .replace(/\/(TF|RC|ST|LD|DM)(?=[-A-Z]*\d)[-A-Z0-9]{4,}(?=\/|$)/gi, '/:code')
    .replace(/\/\d{4}-\d{2}(-\d{2})?(?=\/|$)/g, '/:date')
    .replace(/\/\d+(?=\/|$)/g, '/:n');
  return `${method} ${path}`;
};

function record(req, res, t) {
  const url = String(req.originalUrl || req.url || '');
  if (!url.startsWith('/api')) return;
  const key = routeKey(req.method, url);
  let s = stats.get(key);
  if (!s) {
    if (stats.size >= MAX_ROUTES) return;
    s = { route: key, count: 0, totalMs: 0, maxMs: 0, slow: 0, errors: 0, recent: [], slowSamples: [] };
    stats.set(key, s);
  }
  s.count += 1;
  s.totalMs += t;
  if (t > s.maxMs) s.maxMs = t;
  if (res.statusCode >= 500) s.errors += 1;
  s.recent.push(t);
  if (s.recent.length > SAMPLE) s.recent.shift();
  if (t >= SLOW_MS) {
    s.slow += 1;
    s.slowSamples.unshift({
      ms: Math.round(t), url: url.slice(0, 220), status: res.statusCode, at: new Date(),
      user: req.user ? `${req.user.name || req.user.email || '?'} · ${req.user.role || '-'}` : ''
    });
    if (s.slowSamples.length > 5) s.slowSamples.pop();
  }
}

export function getPerfStats() {
  const pct = (arr, p) => {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  };
  const routes = [...stats.values()].map((s) => ({
    route: s.route,
    count: s.count,
    avgMs: Math.round(s.totalMs / s.count),
    p95Ms: Math.round(pct(s.recent, 95)),
    maxMs: Math.round(s.maxMs),
    totalSec: Math.round(s.totalMs / 100) / 10,
    slow: s.slow,
    errors: s.errors,
    slowSamples: s.slowSamples
  })).sort((a, b) => b.totalSec - a.totalSec);
  return { since, slowMs: SLOW_MS, routes };
}

export function resetPerfStats() {
  stats.clear();
  since = new Date();
}

export function requestTiming() {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    const ms = () => Number(process.hrtime.bigint() - start) / 1e6;
    const writeHead = res.writeHead;
    res.writeHead = function patchedWriteHead(...args) {
      if (!res.headersSent) {
        try { res.setHeader('Server-Timing', `app;dur=${ms().toFixed(1)}`); } catch (_) { /* headers already sent */ }
      }
      return writeHead.apply(this, args);
    };
    res.on('finish', () => {
      const t = ms();
      try { record(req, res, t); } catch (_) { /* never break a request for stats */ }
      if (t < SLOW_MS) return;
      const who = req.user ? ` (${req.user.name || req.user.email || '?'} · ${req.user.role || '-'})` : '';
      const url = String(req.originalUrl || req.url || '').slice(0, 220);
      console.warn(`[slow] ${Math.round(t)}ms ${req.method} ${url} → ${res.statusCode}${who}`);
    });
    next();
  };
}
