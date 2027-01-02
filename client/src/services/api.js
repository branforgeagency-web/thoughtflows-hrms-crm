import axios from 'axios';
import { isAmplifyStorageConfigured, uploadRecordingFile, getStorageFileUrl, extractStorageKey, MAX_PRESIGN_SECONDS } from './amplifyStorage';

const RAW_API_URL = import.meta.env.VITE_API_URL || '';
export const API_BASE = RAW_API_URL 
  ? (RAW_API_URL.endsWith('/api') ? RAW_API_URL : `${RAW_API_URL}/api`)
  : '/api';

if (RAW_API_URL) {
  axios.defaults.baseURL = RAW_API_URL;
}

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json'
  }
});

// ---------------------------------------------------------------------------
// Login session: every API call carries the signed token from /auth/login
// ---------------------------------------------------------------------------
export const getAuthToken = () => {
  try {
    const raw = sessionStorage.getItem('thoughtflows_user') || localStorage.getItem('thoughtflows_user');
    const u = JSON.parse(raw || 'null');
    return u?.token || '';
  } catch (_) {
    return '';
  }
};

// Franchise partner: which of their three dashboards is open ('hr' | 'training' | 'cccp' | '').
// Sent with every request; the server then answers for that dashboard, own branch only.
const FRANCHISE_DESK_KEY = 'tf_franchise_desk';
export const getFranchiseDesk = () => { try { return sessionStorage.getItem(FRANCHISE_DESK_KEY) || ''; } catch (_) { return ''; } };
export const setFranchiseDesk = (desk) => {
  if (getFranchiseDesk() === (desk || '')) return;
  try { if (desk) sessionStorage.setItem(FRANCHISE_DESK_KEY, desk); else sessionStorage.removeItem(FRANCHISE_DESK_KEY); } catch (_) {}
  clearApiGetCache(); // nothing from one dashboard is reused on another
};
const deskHeader = () => { const d = getFranchiseDesk(); return d ? { 'X-Franchise-Desk': d } : {}; };

export const authHeaders = () => {
  const t = getAuthToken();
  return t ? { Authorization: `Bearer ${t}`, ...deskHeader() } : {};
};
// File links belong to the login and, for a franchise partner, to the open dashboard
const fileSession = () => { const t = getAuthToken(); return t ? `${t}${getFranchiseDesk()}` : ''; };

// For links opened directly by the browser (downloads, <audio>, <iframe>):
// a short-lived *file* token from /auth/file-token — never the session token.
// It is fetched in the background with the first API call and refreshed
// every 10 minutes (it lives 15).
let fileToken = { value: '', at: 0, session: '' };
let fileTokenPromise = null;
let fileTokenFailUntil = 0;
const FILE_TOKEN_REFRESH_MS = 10 * 60 * 1000;
export const ensureFileToken = () => {
  const session = fileSession();
  if (!session) return Promise.resolve('');
  const fresh = fileToken.value && fileToken.session === session && Date.now() - fileToken.at < FILE_TOKEN_REFRESH_MS;
  if (fresh) return Promise.resolve(fileToken.value);
  if (Date.now() < fileTokenFailUntil) return Promise.resolve(fileToken.value || '');
  if (!fileTokenPromise) {
    fileTokenPromise = axios.post(`${API_BASE}/auth/file-token`, {}, { headers: authHeaders() })
      .then((r) => {
        fileToken = { value: r.data?.token || '', at: Date.now(), session };
        fileTokenFailUntil = 0;
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('thoughtflows_file_token'));
        return fileToken.value;
      })
      .catch((err) => {
        const cooldown = err?.response?.status === 429 ? 60000 : 30000;
        fileTokenFailUntil = Date.now() + cooldown;
        return '';
      })
      .finally(() => { fileTokenPromise = null; });
  }
  return fileTokenPromise;
};
export const withAuthToken = (url) => {
  const t = fileToken.session === fileSession() ? fileToken.value : '';
  if (!t) ensureFileToken();
  return t ? `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(t)}` : url;
};
// Open a protected file in a new tab, making sure the file token is fresh first
export const openProtectedFile = async (url) => {
  const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  await ensureFileToken();
  const target = withAuthToken(url);
  if (win) win.location.href = target; else if (typeof window !== 'undefined') window.location.href = target;
};

// Call recordings: synchronous URL formatter (fallback / initial render)
export const recordingUrl = (url, storageKey) => {
  if (!url && !storageKey) return '';
  const raw = url || '';
  if (raw.startsWith('blob:') || raw.startsWith('data:')) return raw;
  if (raw.startsWith('/recordings')) {
    const full = RAW_API_URL ? `${RAW_API_URL.replace(/\/api\/?$/, '')}${raw}` : raw;
    return withAuthToken(full);
  }
  return raw;
};

// Permanent playback link for a saved recording: the API server streams it from
// the S3 bucket with its own credentials, so the link itself never expires.
export const recordingStreamUrl = (rec) => {
  const id = rec && typeof rec === 'object' ? (rec._id || rec.id) : '';
  if (!id || !/^[a-f0-9]{24}$/i.test(String(id))) return '';
  return withAuthToken(`${API_BASE.replace(/\/$/, '')}/recordings/${id}/audio`);
};
export const recordingStreamUrlAsync = async (rec) => {
  try { await ensureFileToken(); } catch (_) {}
  return recordingStreamUrl(rec);
};

// Asynchronously resolve a guaranteed-fresh, live playable/downloadable URL for a call recording.
// Re-signs AWS S3 storage keys and expired S3 links using SigV4 presigning, ensures valid file tokens
// for server-hosted files, and passes external URLs directly.
export const resolveRecordingAudioUrl = async (recOrUrl, customStorageKey) => {
  if (!recOrUrl) return '';
  const url = typeof recOrUrl === 'string' ? recOrUrl : (recOrUrl.audioUrl || recOrUrl.storageUrl || '');
  const key = customStorageKey || (typeof recOrUrl === 'object' ? recOrUrl.storageKey : '');

  // 1. Blob and data URLs: return immediately (used during recording preview)
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }

  // 2. AWS S3 storage: re-sign using Amplify Storage
  const s3Key = key || extractStorageKey(url);
  if (s3Key) {
    try {
      const freshUrl = await getStorageFileUrl(s3Key, { expiresIn: MAX_PRESIGN_SECONDS });
      if (freshUrl) return freshUrl;
    } catch (err) {
      console.warn('Could not re-sign S3 URL for recording:', s3Key, err);
    }
    // Amplify could not sign it: fall back to the server's permanent link
    const stream = typeof recOrUrl === 'object' ? await recordingStreamUrlAsync(recOrUrl) : '';
    if (stream) return stream;
  }

  // 3. Local server file (/recordings/...)
  if (url.startsWith('/recordings')) {
    try {
      await ensureFileToken();
    } catch (_) {}
    const full = RAW_API_URL ? `${RAW_API_URL.replace(/\/api\/?$/, '')}${url}` : url;
    return withAuthToken(full);
  }

  // 4. External telephony provider URL or fallback
  return url;
};

// Safely download a call recording audio file.
// Resolves the fresh signed URL, fetches as a Blob (to bypass cross-origin browser download restrictions),
// and triggers a same-origin Blob download with the proper filename.
export const downloadRecordingAudio = async (recOrUrl, customFilename, storageKey) => {
  const url = await resolveRecordingAudioUrl(recOrUrl, storageKey);
  if (!url) {
    throw new Error('Recording audio URL is not available.');
  }

  let filename = customFilename;
  if (!filename) {
    const leadName = (typeof recOrUrl === 'object' && recOrUrl.leadName ? recOrUrl.leadName : 'call').replace(/[^a-zA-Z0-9_-]/g, '_');
    const leadPhone = (typeof recOrUrl === 'object' && recOrUrl.leadPhone ? recOrUrl.leadPhone : '').replace(/[^0-9]/g, '');
    const ext = (typeof recOrUrl === 'object' && recOrUrl.fileName && recOrUrl.fileName.split('.').pop()) ||
      (String(url).split('?')[0].match(/\.(\w+)$/) || [])[1] || 'webm';
    filename = `call_${leadName}${leadPhone ? `_${leadPhone}` : ''}.${ext}`;
  }

  if (url.startsWith('blob:')) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  const MISSING_MSG = 'This recording file is missing from storage (the upload did not finish). Please upload it again from the phone (Sync Phone Recordings).';
  try {
    let response = await fetch(url, { mode: 'cors' });
    if (response.status === 404 || response.status === 403) {
      // S3 has no object at that key — try the server's permanent stream before giving up
      const stream = typeof recOrUrl === 'object' ? await recordingStreamUrlAsync(recOrUrl) : '';
      if (stream && stream !== url) {
        const viaServer = await fetch(stream).catch(() => null);
        if (viaServer && viaServer.ok) response = viaServer;
      }
      if (!response.ok) {
        const err = new Error(MISSING_MSG);
        err.isMissingFile = true;
        throw err;
      }
    }
    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  } catch (fetchErr) {
    if (fetchErr?.isMissingFile) throw fetchErr;
    console.warn('Direct blob fetch failed, falling back to window.open:', fetchErr);
    const fallbackLink = document.createElement('a');
    fallbackLink.href = url;
    fallbackLink.download = filename;
    fallbackLink.target = '_blank';
    fallbackLink.rel = 'noopener noreferrer';
    document.body.appendChild(fallbackLink);
    fallbackLink.click();
    document.body.removeChild(fallbackLink);
  }
};

// ---- Branch switcher (Branch Head / Business Lead managing several branches) ----
const ACTIVE_BRANCH_KEY = 'tf_active_branch';
const readStoredUser = () => { try { return JSON.parse(sessionStorage.getItem('thoughtflows_user') || 'null'); } catch (_) { return null; } };
export const getActiveBranch = () => {
  try {
    const v = JSON.parse(sessionStorage.getItem(ACTIVE_BRANCH_KEY) || 'null');
    const u = readStoredUser();
    return v && u && v.email && String(v.email).toLowerCase() === String(u.email || '').toLowerCase() ? v.branch : '';
  } catch (_) { return ''; }
};
// Branches this signed-in account may switch between (home branch first)
export const getSwitchableBranches = () => {
  const u = readStoredUser();
  const extra = Array.isArray(u?.managedBranches) ? u.managedBranches : [];
  if (!u || !extra.length) return [];
  const home = u.homeBranch || u.branch || '';
  return [home, ...extra].filter(Boolean).filter((b, i, a) => a.findIndex((x) => x.toLowerCase() === b.toLowerCase()) === i);
};
// Open another of my branches: every desk reloads scoped to it
export const switchActiveBranch = (branch) => {
  const u = readStoredUser();
  if (!u) return;
  const home = u.homeBranch || u.branch || '';
  try {
    sessionStorage.setItem(ACTIVE_BRANCH_KEY, JSON.stringify({ email: u.email || '', branch }));
    ['thoughtflows_user', 'thoughtflows_hr_user'].forEach((k) => {
      const raw = sessionStorage.getItem(k);
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (!obj || String(obj.email || '').toLowerCase() !== String(u.email || '').toLowerCase()) return;
      sessionStorage.setItem(k, JSON.stringify({ ...obj, homeBranch: obj.homeBranch || home, branch }));
    });
  } catch (_) {}
  window.location.reload();
};
export const clearActiveBranch = () => { try { sessionStorage.removeItem(ACTIVE_BRANCH_KEY); } catch (_) {} };

const attachToken = (config) => {
  const t = getAuthToken();
  if (t && !config.headers?.Authorization) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${t}`;
  }
  const desk = deskHeader();
  if (t && desk['X-Franchise-Desk']) config.headers = Object.assign(config.headers || {}, desk);
  // Multi-branch Branch Head: tell the server which of their branches is open
  // (the server only accepts the account's own assigned branches)
  const ab = getActiveBranch();
  if (t && ab) {
    config.headers = config.headers || {};
    config.headers['X-Active-Branch'] = ab;
  }
  // Warm the short-lived file-link token once per session instead of spamming on every request
  if (
    t &&
    !String(config.url || '').includes('/auth/file-token') &&
    (fileToken.session !== fileSession() || !fileToken.value) &&
    Date.now() > fileTokenFailUntil
  ) {
    setTimeout(() => ensureFileToken(), 150);
  }
  return config;
};

// ---------------------------------------------------------------------------
// GET deduplication, short-TTL cache, concurrency pacer & 429 backoff
// Prevents dashboard mounts from firing 15+ simultaneous requests that trip
// upstream edge rate limits (HTTP 429 Too Many Requests).
// ---------------------------------------------------------------------------
// HTTP/1.1 allows 6 sockets per host and the API is now gzip-compressed, so a
// hard cap of 3 with a 45ms gap was leaving the browser idle. The 429 backoff
// below still protects the upstream edge: on the first 429 the pacer
// automatically drops back to the old conservative settings.
const FAST_CONCURRENT_GETS = 6;
const SAFE_CONCURRENT_GETS = 3;
const FAST_DISPATCH_GAP_MS = 0;
const SAFE_DISPATCH_GAP_MS = 45;
let maxConcurrentGets = FAST_CONCURRENT_GETS;
let minDispatchGapMs = FAST_DISPATCH_GAP_MS;
let throttleResetTimer = null;

// Back off to the conservative pacing for a while after a 429, then recover.
const degradePacer = () => {
  maxConcurrentGets = SAFE_CONCURRENT_GETS;
  minDispatchGapMs = SAFE_DISPATCH_GAP_MS;
  if (throttleResetTimer) clearTimeout(throttleResetTimer);
  throttleResetTimer = setTimeout(() => {
    throttleResetTimer = null;
    maxConcurrentGets = FAST_CONCURRENT_GETS;
    minDispatchGapMs = FAST_DISPATCH_GAP_MS;
  }, 60000);
};

const inFlightGets = new Map();
const getResponseCache = new Map();
const getQueue = [];
let activeGets = 0;
let lastDispatchAt = 0;
let rateLimitedUntil = 0;
let pumpTimer = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Bumped on every write. A GET that was already on the wire when a write
// landed carries pre-write data: it must not be cached, nor handed to callers
// who ask after the write (they get a fresh request instead).
let cacheGeneration = 0;
const clearApiGetCache = () => {
  cacheGeneration += 1;
  getResponseCache.clear();
  inFlightGets.clear();
};
// Starting / ending a break changes only attendance. Dropping every cached answer for it made
// each open dashboard load all its lists again, which is what made End Break slow.
const clearAttendanceCache = () => {
  [getResponseCache, inFlightGets].forEach((m) => [...m.keys()].forEach((k) => {
    if (k.split('|')[0].toLowerCase().includes('attendance')) m.delete(k);
  }));
};

// How long a cached response is served without re-asking the server.
const getCacheTtlMs = (url, config) => {
  if (config?.responseType || config?.skipCache) return 0;
  const u = String(url || '').toLowerCase();
  if (u.startsWith('/auth/')) return 0;
  if (u.startsWith('/attendance/me')) return 0; // small, and the break screen must never read an old one
  // Reference data that effectively never changes during a session
  if (['/branches', '/departments', '/settings', '/trainer/heads', '/courses', '/course-fee-rates', '/trainer/settings', '/trainer/credentials'].some((p) => u.startsWith(p))) {
    return 10 * 60 * 1000;
  }
  // Summary/aggregate endpoints
  if (['/stats', '/hr/hub-summary', '/hr/targets', '/leadership/team', '/hr/staff-attendance', '/notifications', '/student-requests', '/student-tickets'].some((p) => u.startsWith(p))) {
    return 60000;
  }
  // Big operational collections (students, leads, demos, batches...)
  return 45000;
};

// After the TTL expires a cached response is still handed back *immediately*
// while a fresh copy is fetched in the background (stale-while-revalidate).
// This is what makes switching tabs or reopening a dashboard feel instant
// instead of re-showing a loading state for data the user just looked at.
const STALE_WHILE_REVALIDATE_MS = 3 * 60 * 1000;

// Map a URL back to the entity name the dashboards already listen for, so a
// background refresh that brings back changed data triggers the same re-render
// path as a normal data update.
const URL_ENTITY = [
  ['/students', 'students'],
  ['/leads', 'leads'],
  ['/demos', 'demos'],
  ['/batches', 'batches'],
  ['/branches', 'branches'],
  ['/trainer/settings', 'trainers'],
  ['/trainer/doubts', 'doubts'],
  ['/trainer/attendance', 'trainer_attendance'],
  ['/trainer/assessments', 'assessments'],
  ['/training/materials', 'materials'],
  ['/notifications', 'notifications'],
  ['/closures', 'closures'],
  ['/hr/targets', 'targets'],
  ['/leadership/team', 'team'],
  ['/cccp/', 'cccp'],
  ['/marketing/', 'marketing'],
  ['/recordings', 'recordings'],
  ['/fees/rates', 'fee_rates']
];
const entityForUrl = (url) => {
  const u = String(url || '').toLowerCase();
  const hit = URL_ENTITY.find(([prefix]) => u.startsWith(prefix));
  return hit ? hit[1] : '';
};

// Change-detector for background refreshes: a fingerprint of the whole answer, taken from its
// text as it arrives. (Comparing only the length and the first and last record of a long list
// missed every edit in the middle of it, so the old value stayed on screen.)
api.defaults.transformResponse = [
  function fingerprint(data) {
    if (typeof data === 'string') {
      let h = 2166136261;
      for (let i = 0; i < data.length; i += 1) h = Math.imul(h ^ data.charCodeAt(i), 16777619);
      this.fingerprint = `${data.length}:${h >>> 0}`;
    }
    return data;
  },
  ...[].concat(api.defaults.transformResponse || [])
];
const fingerprintOf = (res) => res?.config?.fingerprint || '';

// A write to any entity clears the cache, so staleness never outlives an edit.

const buildGetCacheKey = (url, config) => {
  const params = config?.params;
  let paramStr = '';
  if (params && typeof params === 'object') {
    const sorted = Object.keys(params)
      .filter((k) => params[k] !== undefined)
      .sort()
      .reduce((acc, k) => { acc[k] = params[k]; return acc; }, {});
    paramStr = JSON.stringify(sorted);
  }
  // Admin viewing a TL / branch desk gets its own cache — never the all-branch answers
  const viewAs = `${api.defaults.headers.common['X-View-As'] || ''}~${api.defaults.headers.common['X-View-As-Tl'] || ''}~${api.defaults.headers.common['X-View-As-Branch'] || ''}`;
  return `${url}|${paramStr}|${getAuthToken().slice(-12)}|${viewAs}|${getFranchiseDesk()}`;
};

const parseRetryAfterMs = (err, attempt) => {
  const ra = err?.response?.headers?.['retry-after'];
  if (ra !== undefined && ra !== null && String(ra).trim() !== '') {
    const secs = Number(ra);
    if (!Number.isNaN(secs) && secs >= 0) {
      return Math.min(15000, Math.max(1000, Math.round(secs * 1000)));
    }
  }
  return Math.min(12000, 2000 * Math.pow(2, attempt) + Math.floor(Math.random() * 400));
};

const pumpGetQueue = () => {
  if (pumpTimer) {
    clearTimeout(pumpTimer);
    pumpTimer = null;
  }
  while (activeGets < maxConcurrentGets && getQueue.length > 0) {
    const now = Date.now();
    const waitMs = Math.max(rateLimitedUntil - now, lastDispatchAt + minDispatchGapMs - now);
    if (waitMs > 0) {
      pumpTimer = setTimeout(() => {
        pumpTimer = null;
        pumpGetQueue();
      }, waitMs);
      return;
    }
    const task = getQueue.shift();
    if (!task) return;
    activeGets += 1;
    lastDispatchAt = Date.now();
    task();
  }
};

const enqueueGet = (fn) => new Promise((resolve, reject) => {
  getQueue.push(() => {
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        activeGets = Math.max(0, activeGets - 1);
        pumpGetQueue();
      });
  });
  pumpGetQueue();
});

const rawApiGet = api.get.bind(api);

// Issue the network request, cache the result, de-duplicate concurrent callers.
const dispatchGet = (url, config, ttl, key) => {
  if (inFlightGets.has(key)) return inFlightGets.get(key);

  const startedGeneration = cacheGeneration;
  const reqPromise = (async () => {
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const res = await enqueueGet(() => rawApiGet(url, config));
        if (ttl > 0 && startedGeneration === cacheGeneration) {
          if (getResponseCache.size >= 300) getResponseCache.clear();
          getResponseCache.set(key, { at: Date.now(), res });
        }
        return res;
      } catch (err) {
        if (err?.response?.status === 429 && attempt < 2) {
          degradePacer();
          const waitMs = parseRetryAfterMs(err, attempt);
          rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + waitMs);
          await sleep(waitMs);
          continue;
        }
        throw err;
      }
    }
  })().finally(() => {
    if (inFlightGets.get(key) === reqPromise) inFlightGets.delete(key);
  });

  inFlightGets.set(key, reqPromise);
  return reqPromise;
};

// Every dashboard polls on a 60s timer. In a background tab those polls are
// pure waste — they load the server and compete for bandwidth with whatever
// the user is actually looking at. While the tab is hidden a cached answer is
// served instead, however old; on return the cache is dropped so the next
// read is fresh.
let pageHidden = false;
if (typeof document !== 'undefined') {
  pageHidden = document.visibilityState === 'hidden';
  document.addEventListener('visibilitychange', () => {
    const nowHidden = document.visibilityState === 'hidden';
    if (pageHidden && !nowHidden) {
      // Coming back into view: everything on screen should re-read from the server.
      getResponseCache.clear();
    }
    pageHidden = nowHidden;
  });
}

api.get = (url, config = {}) => {
  const ttl = getCacheTtlMs(url, config);
  const key = buildGetCacheKey(url, config);

  // Hidden tab: answer from cache at any age rather than polling the server.
  if (pageHidden && !config.skipCache && getResponseCache.has(key)) {
    return Promise.resolve(getResponseCache.get(key).res);
  }

  if (ttl > 0 && getResponseCache.has(key)) {
    const cached = getResponseCache.get(key);
    const age = Date.now() - cached.at;

    // Fresh — serve straight from cache.
    if (age < ttl) return Promise.resolve(cached.res);

    // Stale but recent — serve the cached copy *now* so the dashboard paints
    // immediately, and refresh in the background. The next render (or the
    // next data-update event) picks up the new data.
    if (age < ttl + STALE_WHILE_REVALIDATE_MS) {
      dispatchGet(url, { ...config, silentLoader: true }, ttl, key)
        .then((fresh) => {
          // Only nudge a re-render when the payload actually changed; the
          // cache is fresh by now, so the reload reads it without a request.
          const changed = fingerprintOf(fresh) !== fingerprintOf(cached.res);
          const entity = entityForUrl(url);
          if (changed && entity && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('thoughtflows_data_updated', { detail: { entity } }));
          }
        })
        .catch(() => {});
      return Promise.resolve(cached.res);
    }

    getResponseCache.delete(key);
  }

  return dispatchGet(url, config, ttl, key);
};

// Warm the endpoints every dashboard needs, in the background, right after
// login — so the first dashboard open reads them out of cache.
const PREWARM_PATHS = ['/branches', '/departments', '/stats/students', '/stats/leads', '/stats/today'];
export const prewarmCommonData = () => {
  if (!getAuthToken()) return;
  const isStudent = String(readStoredUser()?.department || '').toLowerCase() === 'student';
  PREWARM_PATHS.forEach((path) => {
    if (isStudent && path === '/branches') return;
    api.get(path, { silentLoader: true }).catch(() => {});
  });
};

let sessionExpiredHandled = false;
const handleAuthError = (error) => {
  const code = error?.response?.data?.code;
  // Only log out a user who was logged in (a visitor with no token just gets the error)
  if (error?.response?.status === 401 && (code === 'AUTH_EXPIRED' || code === 'AUTH_REQUIRED') && getAuthToken() && !sessionExpiredHandled) {
    sessionExpiredHandled = true;
    try {
      sessionStorage.removeItem('thoughtflows_user');
      sessionStorage.removeItem('thoughtflows_dashboard');
      sessionStorage.removeItem('thoughtflows_hr_user');
      sessionStorage.removeItem('thoughtflows_hr_role');
      sessionStorage.removeItem('thoughtflows_hr_active_tab');
      localStorage.removeItem('thoughtflows_user');
      localStorage.removeItem('thoughtflows_dashboard');
    } catch (_) {}
    const isRegisterPage = typeof window !== 'undefined' && (
      window.location.pathname.includes('/register') ||
      window.location.search.includes('register')
    );
    if (!isRegisterPage && typeof window !== 'undefined') {
      window.location.reload();
    }
  }
  return Promise.reject(error);
};

// ---------------------------------------------------------------------------
// Global API Loading Tracker (tracks all `api` and `axios` requests)
// ---------------------------------------------------------------------------
let activeLoaderRequests = 0;
const loaderListeners = new Set();

const notifyLoaderListeners = () => {
  loaderListeners.forEach((fn) => {
    try {
      fn(activeLoaderRequests);
    } catch (_) {}
  });
};

export const subscribeApiLoading = (listener) => {
  if (typeof listener !== 'function') return () => {};
  loaderListeners.add(listener);
  listener(activeLoaderRequests);
  return () => loaderListeners.delete(listener);
};

const isSilentLoaderUrl = (url = '') => {
  const u = String(url).toLowerCase();
  return u.includes('/health') || u.includes('/auth/file-token');
};

const trackRequestStart = (config) => {
  if (config && !config.silentLoader && !isSilentLoaderUrl(config.url) && !config._trackedLoader) {
    config._trackedLoader = true;
    activeLoaderRequests += 1;
    notifyLoaderListeners();
  }
  return config;
};

const trackRequestEnd = (config) => {
  if (config?._trackedLoader) {
    config._trackedLoader = false;
    activeLoaderRequests = Math.max(0, activeLoaderRequests - 1);
    notifyLoaderListeners();
  }
};

// Demo / session join links saved while testing locally carry a localhost
// address. On the live site, point them at the live site instead.
const LOCAL_JOIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(\/join\/(?:demo|session)\/.*)$/i;
const fixLocalJoinLinks = (data, depth = 0) => {
  if (typeof window === 'undefined' || depth > 6 || !data || typeof data !== 'object') return data;
  if (/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) return data;
  const origin = window.location.origin;
  if (Array.isArray(data)) { data.forEach((v) => fixLocalJoinLinks(v, depth + 1)); return data; }
  for (const k of Object.keys(data)) {
    const v = data[k];
    if (typeof v === 'string') {
      const m = v.match(LOCAL_JOIN_RE);
      if (m) data[k] = origin + m[1];
    } else if (v && typeof v === 'object') fixLocalJoinLinks(v, depth + 1);
  }
  return data;
};

api.interceptors.request.use((config) => trackRequestStart(attachToken(config)));
api.interceptors.response.use(
  (r) => {
    trackRequestEnd(r?.config);
    try { fixLocalJoinLinks(r?.data); } catch (_) {}
    const method = String(r?.config?.method || 'get').toLowerCase();
    if (!['get', 'head', 'options'].includes(method)) {
      if (r.config?.attendanceOnly) clearAttendanceCache(); else clearApiGetCache();
    }
    return r;
  },
  (err) => {
    trackRequestEnd(err?.config);
    // A GET that hit a gateway timeout / server waking up (502/503/504, or no
    // response at all) is safe to repeat — retry it once after a short pause
    // instead of showing the user an error.
    const cfg = err?.config;
    const status = err?.response?.status;
    const method = String(cfg?.method || 'get').toLowerCase();
    const retryable = !status || [502, 503, 504].includes(status);
    // Saves (POST / PUT / PATCH / DELETE) that hit the hosting edge's rate limit (429).
    // The edge refuses the request before it reaches our server, so nothing was saved —
    // wait (Retry-After, else 2s → 4s → 8s) and send it again instead of failing the save.
    if (cfg && status === 429 && method !== 'get' && !axios.isCancel(err) && (cfg.__retry429 || 0) < 3) {
      const attempt = cfg.__retry429 || 0;
      cfg.__retry429 = attempt + 1;
      degradePacer();
      const waitMs = parseRetryAfterMs(err, attempt);
      rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + waitMs);
      return new Promise((resolve) => setTimeout(resolve, waitMs)).then(() => api(cfg));
    }
    if (cfg && method === 'get' && retryable && !cfg.__retried && !axios.isCancel(err)) {
      cfg.__retried = true;
      return new Promise((resolve) => setTimeout(resolve, 1500)).then(() => api(cfg));
    }
    return handleAuthError(err);
  }
);
axios.interceptors.request.use((config) => trackRequestStart(attachToken(config)));
axios.interceptors.response.use(
  (r) => {
    trackRequestEnd(r?.config);
    return r;
  },
  (err) => {
    trackRequestEnd(err?.config);
    return handleAuthError(err);
  }
);

// Real-Time Cross-Dashboard Sync Event Bus (in-tab + multi-tab)
export const notifyDataUpdate = (entity, { keepCache = false } = {}) => {
  if (!keepCache) clearApiGetCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('thoughtflows_data_updated', { detail: { entity } }));
    try {
      localStorage.setItem('thoughtflows_sync_event', JSON.stringify({ entity, time: Date.now() }));
    } catch (_) {}
  }
};

export const onDataUpdate = (callback) => {
  if (typeof window === 'undefined') return () => {};
  const handler = (e) => {
    if (callback) callback(e.detail?.entity);
  };
  const storageHandler = (e) => {
    if (e.key === 'thoughtflows_sync_event' && e.newValue) {
      try {
        const data = JSON.parse(e.newValue);
        if (callback) callback(data?.entity);
      } catch (_) {}
    }
  };
  window.addEventListener('thoughtflows_data_updated', handler);
  window.addEventListener('storage', storageHandler);
  return () => {
    window.removeEventListener('thoughtflows_data_updated', handler);
    window.removeEventListener('storage', storageHandler);
  };
};

// For screens that reload on any change. One save sends several signals (students, batches,
// notifications …): they are answered with a single reload instead of one each.
export const onDataUpdateSoon = (callback, delayMs = 400) => {
  let timer = null;
  const off = onDataUpdate(() => { clearTimeout(timer); timer = setTimeout(callback, delayMs); });
  return () => { clearTimeout(timer); off(); };
};

// Students API
export const getStudents = async (params) => {
  const res = await api.get('/students', { params });
  return res.data;
};

// Every student of the Training department, in parts of 500 (utils/trainingStudents.js on the
// server keeps the list ready). One request for all of them was too slow on the live server.
const TRAINING_PART = 500;
// fields: only these columns, for a page that just counts them
export const getTrainingStudents = async (fields) => {
  const part = (page) => getStudents({ scope: 'training', page, limit: TRAINING_PART, ...(fields ? { fields } : {}) });
  const first = await part(1);
  if (Array.isArray(first)) return first;
  const parts = [first.students || []];
  const pages = Number(first.totalPages) || 1;
  for (let p = 2; p <= pages; p += 4) { // four at a time
    const got = await Promise.all([p, p + 1, p + 2, p + 3].filter((n) => n <= pages).map(part));
    got.forEach((r) => parts.push(r.students || []));
  }
  // A student added while loading can move onto the next part: keep each one once
  const byId = new Map(parts.flat().map((s) => [String(s._id), s]));
  return [...byId.values()];
};

// Handover Desk: one page of students + counts of the whole desk
export const getHandoverDesk = async (params) => (await api.get('/students/handover', { params, skipCache: true })).data;

// Registration Form PDF stored in AWS S3 → { url (short-lived download link), fileName, generatedAt }
export const getRegistrationFormLink = async (id) => (await api.get(`/students/${encodeURIComponent(id)}/registration-form`, { skipCache: true })).data;

// Dropdown values for the Admitted Students filter bar (scoped to the signed-in user)
export const getStudentFilterOptions = async (params = {}) => {
  const res = await api.get('/students/filter-options', { params });
  return res.data;
};

export const createStudent = async (studentData) => {
  const res = await api.post('/students', studentData);
  notifyDataUpdate('students');
  return res.data;
};

// Bulk admission upload — rows already mapped from the sheet. Returns
// { created, failed, results: [{ rowNo, ok, studentId, error, studentLogin }] }.
export const createStudentsBulk = async (students) => {
  const res = await api.post('/students/bulk', { students });
  notifyDataUpdate('students');
  return res.data;
};

// Match a branch MIS sheet with the portal. apply=false only previews.
// → { results: [{ rowNo, status, studentId, changes, notes }] }
export const matchMisSheet = async ({ students, hrBranch, apply, keepOldHr = false }) => {
  const res = await api.post('/students/mis-match', { students, hrBranch, apply, keepOldHr });
  return res.data;
};
export const getMisExtras = async (payload) => {
  const res = await api.post('/students/mis-extras', payload);
  return res.data;
};

// Check for duplicate student/lead registration by phone or email
export const checkDuplicateStudent = async (params) => {
  const res = await api.get('/students/check-duplicate', { params });
  return res.data;
};

// Public next student ID preview for registration form
export const getNextStudentId = async (params) => {
  const res = await api.get('/students/next-id', { params });
  return res.data;
};

// Training hierarchy and credentials (heads, managers, team leads, faculty)
export const getTrainerCredentials = async () => {
  const res = await api.get('/auth/trainer-credentials');
  return res.data;
};

// Create / reset a student's portal login — returns { email, password } once
export const resetStudentLogin = async (id) => {
  const res = await api.post(`/students/${encodeURIComponent(id)}/reset-login`);
  return res.data;
};

// Trainer dashboards: portal login of a handed-over student → { email, password, active }
export const getStudentLoginDetails = async (id) => (await api.get(`/students/${encodeURIComponent(id)}/login-details`, { skipCache: true })).data;
// Several students at once → { logins: [{ name, studentId, email, password }], skipped: [{ id, name, reason }] }
export const getStudentLoginsBulk = async (ids) => (await api.post('/students/login-details', { ids })).data;

// Email Logins (current students only): { configured, sender, portalUrl, dailyLimit, leftToday, bounceListError,
// leftOut: { certified, placed, on_hold }, students: [{ id, name, studentId, email, problem, sentAt }] }
// old: true = the list of last time, sent at once; ask again with fresh for the current one
export const getStudentLoginEmails = async (fresh = false) => (await api.get('/students/login-emails', { skipCache: true, timeout: 60000, ...(fresh ? { params: { fresh: 1 } } : {}) })).data;
// Up to 20 students per call → { results: [{ id, sent, already, reason, at }], stop, limitReached }
export const sendStudentLoginEmails = async (ids, againBefore = '') => (await api.post('/students/login-emails', { ids, ...(againBefore ? { againBefore } : {}) }, { timeout: 90000 })).data;
export const sendTestLoginEmail = async (to) => (await api.post('/students/login-emails/test', { to })).data;

export const updateStudent = async (id, studentData) => {
  const res = await api.put(`/students/${id}`, studentData);
  notifyDataUpdate('students');
  notifyDataUpdate('leads');
  notifyDataUpdate('placements');
  notifyDataUpdate('student_requests');
  notifyDataUpdate('student_submissions');
  notifyDataUpdate('users');
  return res.data;
};

export const deleteStudent = async (id) => {
  const res = await api.delete(`/students/${id}`);
  notifyDataUpdate('students');
  notifyDataUpdate('leads');
  notifyDataUpdate('placements');
  notifyDataUpdate('student_requests');
  notifyDataUpdate('student_submissions');
  notifyDataUpdate('users');
  return res.data;
};

// Leads & Pipeline API
export const getLeads = async (params) => {
  const res = await api.get('/leads', { params });
  return res.data;
};
// How many leads each branch has in each stage: { counts: [{ branch, stage, n }], totalCount }.
// For pages that only count leads — the lead list itself is many MB.
export const getLeadCounts = async () => {
  const res = await api.get('/leads', { params: { counts: 'branch' } });
  return { counts: res.data?.counts || [], totalCount: res.data?.totalCount || 0 };
};

export const getLeadFilterOptions = async (params) => {
  const res = await api.get('/leads/filter-options', { params });
  return res.data;
};

// Branch Head / HR Department Head Home: one month's overall totals (enquiries,
// calls, demos, admissions, fees) for the desk's scope
export const getHrMonthSummary = async (params) => {
  const res = await api.get('/hr/month-summary', { params });
  return res.data;
};

// Branch-wise report: each branch's own students vs students its HRs admitted
// into other branches (and other branches' HRs into it)
export const getHrBranchReport = async (params) => {
  const res = await api.get('/hr/branch-report', { params });
  return res.data;
};
// Cross-branch students of one branch (dir: 'outgoing' | 'incoming') — loaded when the list is opened
export const getHrBranchReportStudents = async (params) => {
  const res = await api.get('/hr/branch-report/students', { params });
  return res.data;
};

export const getHrLeadCounts = async (params) => {
  const res = await api.get('/hr/lead-counts', { params });
  return res.data;
};

// Server attaches lmsWarning when a lead goes to a counsellor who hasn't finished
// LMS certification; dashboards show it as a toast.
const surfaceLmsWarning = (data) => {
  if (data?.lmsWarning && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('thoughtflows_lms_warning', { detail: { message: data.lmsWarning } }));
  }
};

export const createLead = async (leadData) => {
  const res = await api.post('/leads', leadData);
  surfaceLmsWarning(res.data);
  notifyDataUpdate('leads');
  return res.data;
};

export const createLeadsBulk = async (leads, defaultOptions = {}) => {
  const res = await api.post('/leads/bulk', { leads, ...defaultOptions });
  notifyDataUpdate('leads');
  return res.data;
};

const SYNTH_LEAD_ERROR = 'This admitted student has no lead record — open them from Admitted Students to make changes.';
const isSyntheticLeadId = (id) => String(id || '').startsWith('synth-');
export const updateLead = async (id, leadData) => {
  if (isSyntheticLeadId(id)) throw new Error(SYNTH_LEAD_ERROR);
  const res = await api.put(`/leads/${id}`, leadData);
  surfaceLmsWarning(res.data);
  notifyDataUpdate('leads');
  return res.data;
};

export const deleteLead = async (id) => {
  if (isSyntheticLeadId(id)) throw new Error(SYNTH_LEAD_ERROR);
  const res = await api.delete(`/leads/${id}`);
  notifyDataUpdate('leads');
  notifyDataUpdate('students');
  return res.data;
};

export const getLeadWhatsAppMessages = async (id) => {
  const res = await api.get(`/leads/${id}/whatsapp`);
  return res.data;
};

export const sendLeadWhatsAppMessage = async (id, data) => {
  const res = await api.post(`/leads/${id}/whatsapp`, data);
  return res.data;
};

// Demos API
export const getDemos = async (params) => {
  const res = await api.get('/demos', { params });
  return res.data;
};
// Trainer Head & Trainer Manager — assign an unassigned demo to a faculty member
export const assignDemo = async (id, { toTrainerId, reason, timeSlot }) => {
  const res = await api.post(`/demos/${id}/assign`, { toTrainerId, reason, timeSlot });
  notifyDataUpdate('demos');
  return res.data;
};

// Trainer Head & Trainer Manager — move one demo (or every upcoming demo of a trainer,
// optionally scoped to one date) to a different trainer, e.g. on leave.
export const reassignDemo = async (id, { toTrainerId, reason, timeSlot }) => {
  const res = await api.post(`/demos/${id}/reassign`, { toTrainerId, reason, timeSlot });
  notifyDataUpdate('demos');
  return res.data;
};
export const bulkReassignDemos = async ({ fromTrainerId, toTrainerId, date, reason }) => {
  const res = await api.post('/demos/bulk-reassign', { fromTrainerId, toTrainerId, date, reason });
  notifyDataUpdate('demos');
  return res.data;
};
// Move a (typically missed) demo to a new date/time, optionally to a different
// trainer in the same step. Head of Trainer only.
export const rescheduleDemo = async (id, { preferredDate, timeSlot, toTrainerId, reason }) => {
  const res = await api.post(`/demos/${id}/reschedule`, { preferredDate, timeSlot, toTrainerId, reason });
  notifyDataUpdate('demos');
  return res.data;
};

// Live preview of which trainers will be notified for a given
// language + location + date + time (Demo Booking Notification Requirement)
export const getEligibleTrainers = async ({ language, location, preferredDate, timeSlot, course }) => {
  const res = await api.get('/demos/eligible-trainers', {
    params: { language, location, preferredDate, timeSlot, course }
  });
  return res.data;
};

// Real click-to-call bridge (Knowlarity or Edesy — set by TELEPHONY_PROVIDER on the server) — dials
// the HR's phone first, then the lead, and bridges them. No simulated call state anywhere in this file.
export const getCallConfigStatus = async () => {
  const res = await api.get('/calls/config-status');
  return res.data;
};

export const dialCall = async ({ leadPhone, agentPhone, leadId, leadName }) => {
  const res = await api.post('/calls/dial', { leadPhone, agentPhone, leadId, leadName });
  return res.data;
};

export const getCallStatus = async (callSid) => {
  const res = await api.get(`/calls/${callSid}/status`);
  return res.data;
};

export const hangupCall = async (callSid) => {
  const res = await api.post(`/calls/${callSid}/hangup`);
  return res.data;
};

export const syncEdesyRecordings = async () => {
  const res = await api.post('/calls/edesy/sync');
  return res.data;
};

// Call Recordings API
export const getRecordings = async (params) => {
  const res = await api.get('/recordings', { params });
  return res.data;
};

// Student's own notes for a live class
export const getMyClassNotes = async (params) => (await api.get('/student-portal/class-notes', { params })).data;
export const saveMyClassNote = async (sessionId, text) => (await api.put(`/student-portal/class-notes/${sessionId}`, { text })).data;
export const deleteMyClassNote = async (sessionId) => (await api.delete(`/student-portal/class-notes/${sessionId}`)).data;

// Automatic full-class recordings (trainer: own · Head / Managers / TLs: all)
export const getClassRecordings = async (params) => (await api.get('/trainer/class-recordings', { params })).data;
export const getClassRecordingUrl = async (sessionId, download = false) => (await api.get(`/trainer/class-recordings/${sessionId}/url`, { params: download ? { download: 1 } : {} })).data;

// Admin → Speed Monitor
export const getPerfStats = async () => (await api.get('/admin/perf-stats')).data;
export const resetPerfStats = async () => (await api.post('/admin/perf-stats/reset', {})).data;

// Transfer enquiries from one HR (e.g. relieved) to another
export const getLeadTransferOptions = async () => (await api.get('/leads/transfer/options')).data;
export const getLeadTransferPreview = async (params) => (await api.get('/leads/transfer/preview', { params })).data;
export const fixStaffNameSpellings = async (name) => {
  const res = await api.post('/leads/transfer/fix-spellings', { name });
  notifyDataUpdate('leads');
  notifyDataUpdate('students');
  return res.data;
};
export const transferLeads = async (payload) => {
  const res = await api.post('/leads/transfer', payload);
  notifyDataUpdate('leads');
  notifyDataUpdate('demos');
  return res.data;
};

// Demo booking: trainers free for a language at a date + time slot(s)
export const getDemoTrainerAvailability = async (payload) => {
  const res = await api.post('/demos/trainer-availability', payload);
  return res.data;
};

// AI call analysis (Gemini): run / re-run one call, read one call's report, HR-wise report
export const analyseRecordingAi = async (id) => {
  const res = await api.post(`/recordings/${id}/analyse`, {}, { timeout: 180000 });
  notifyDataUpdate('recordings');
  return res.data;
};

// Manual call audit (TL / Branch Head / Business Lead → HR)
export const saveCallAudit = async (id, audit) => {
  const res = await api.post(`/recordings/${id}/audit`, audit);
  notifyDataUpdate('recordings');
  return res.data;
};
export const acknowledgeCallAudit = async (id, reply = '') => {
  const res = await api.post(`/recordings/${id}/audit/ack`, { reply });
  notifyDataUpdate('recordings');
  return res.data;
};

// Change a recording's call type (New enquiry / Follow-up / Fees collection …) and
// analyse it again with that type's scorecard
export const setRecordingCategory = async (id, callCategory, reanalyse = true) => {
  const res = await api.patch(`/recordings/${id}/category`, { callCategory, reanalyse }, { timeout: 180000 });
  notifyDataUpdate('recordings');
  return res.data;
};

// Correct the student name / phone number on a recording (links the lead when the number matches)
export const updateRecordingContact = async (id, { leadName, leadPhone }) => {
  const res = await api.patch(`/recordings/${id}/contact`, { leadName, leadPhone });
  notifyDataUpdate('recordings');
  return res.data;
};

export const getRecordingAi = async (id) => {
  const res = await api.get(`/recordings/${id}/ai`);
  return res.data;
};

export const getCallAiReport = async (params) => {
  const res = await api.get('/recordings/ai-report', { params });
  return res.data;
};

// All recording audio lives in AWS S3. The upload components send a storage key
// directly, so this is only a safety net for any caller still passing raw
// base64: it uploads to the bucket and swaps in the key. There is no fallback —
// the API rejects inline audio outright, so a failure here must surface rather
// than turn into a confusing 400 from the server.
const offloadAudioToS3 = async (payload, prefix) => {
  if (!payload.audioBase64) return payload;
  if (!isAmplifyStorageConfigured()) {
    throw new Error('S3 recording storage is not configured, so this recording cannot be saved.');
  }
  const file = base64ToAudioFile(payload.audioBase64, payload.fileName);
  const uploaded = await uploadRecordingFile(file, prefix || 'general');
  const { audioBase64, ...rest } = payload;
  return {
    ...rest,
    fileName: payload.fileName || file.name,
    storageKey: uploaded.storageKey,
    storageUrl: uploaded.storageUrl,
    storageProvider: 'amplify'
  };
};

const base64ToAudioFile = (dataUrl, fileName) => {
  const [header, data] = String(dataUrl).split(',');
  const mime = (String(header).match(/data:([^;]+)/) || [])[1] || 'audio/webm';
  const ext = (fileName && fileName.split('.').pop()) || mime.split('/')[1] || 'webm';
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], fileName || `call_${Date.now()}.${ext}`, { type: mime });
};

export const saveRecording = async (recordingData) => {
  const payload = await offloadAudioToS3(recordingData, recordingData.leadPhone || recordingData.studentId);
  const res = await api.post('/recordings', payload);
  notifyDataUpdate('recordings');
  return res.data;
};

// Test levels (1 Class Practice · 2 Exam 1 · 3 Exam 2): who has / can get a levelled test
export const getLevelAllocation = async (testId) => (await api.get(`/test-series/tests/${encodeURIComponent(testId)}/allocation`)).data;
export const getStudentSeriesReport = async (testId, studentId) => (await api.get(`/test-series/tests/${encodeURIComponent(testId)}/students/${encodeURIComponent(studentId)}/report`)).data;
export const allocateLevelTest = async (testId, studentIds, action = 'allocate') => {
  const res = await api.post(`/test-series/tests/${encodeURIComponent(testId)}/allocate`, { studentIds, action });
  notifyDataUpdate('test_series');
  return res.data;
};

// Recording whose audio file is missing in storage: attach a freshly uploaded file to it
export const reattachRecordingAudio = async (id, data) => {
  const res = await api.post(`/recordings/${id}/reattach`, data);
  notifyDataUpdate('recordings');
  return res.data;
};
// Admin / HR leaders: check recordings' files are in storage (one batch per call)
export const checkRecordingStorage = async (body = {}) => {
  const res = await api.post('/recordings/storage-check', body, { timeout: 120000 });
  return res.data;
};

// Phone-sync: upload one call recording from the counsellor's phone; the server
// matches it to a lead by the number in the file name
export const syncPhoneRecording = async (data) => {
  const payload = await offloadAudioToS3(data, 'phone-sync');
  const res = await api.post('/recordings/phone-sync', payload);
  notifyDataUpdate('recordings');
  return res.data;
};

export const deleteRecording = async (id) => {
  const res = await api.delete(`/recordings/${id}`);
  notifyDataUpdate('recordings');
  return res.data;
};

// Daily End-of-Day Closures API
export const getTodayClosure = async (counselorName, date) => {
  const params = { counselor: counselorName };
  if (date) params.date = date;
  const res = await api.get('/closures/today', { params });
  return res.data;
};

export const saveDailyClosure = async (closureData) => {
  const res = await api.post('/closures', closureData);
  notifyDataUpdate('closures');
  return res.data;
};

// HR Executive EOD: built automatically from the HR's own work that day (read-only)
export const getEodAuto = async (params = {}) => {
  const res = await api.get('/closures/eod-auto', { params: { ...params, _t: Date.now() } });
  return res.data;
};

export const getDailyClosures = async (params) => {
  const res = await api.get('/closures', { params });
  return res.data;
};

// HR Targets API
// Trainer Performance Score & Ranking (demos, certified, mock interviews, assessments, placed)
export const getTrainerPerformanceRanking = async (params = {}) => (await api.get('/trainer/performance-ranking', { params, skipCache: true })).data;
export const saveTrainerPerformancePolicy = async (data) => (await api.put('/trainer/performance-ranking/policy', data)).data;
export const getTrainerHomeSummary = async (params = {}) => (await api.get('/trainer/home-summary', { params, skipCache: true })).data;
export const getTrainerHomeTargets = async () => (await api.get('/trainer/home-targets', { skipCache: true })).data;
export const saveTrainerHomeTargets = async (body) => (await api.put('/trainer/home-targets', body)).data;
export const getTrainerHoursScorecard = async (params) => (await api.get('/trainer/hours-scorecard', { params, skipCache: true })).data;
export const saveTrainerHoursPolicy = async (body) => (await api.put('/trainer/hours-scorecard/policy', body)).data;
export const getHrLeaderboard = async (params) => (await api.get('/hr/leaderboard', { params, skipCache: true })).data;
export const getHrToppers = async () => (await api.get('/hr/toppers', { skipCache: true })).data;
export const congratulateTopper = async (kind) => (await api.post('/hr/toppers/congratulate', { kind })).data;
// photo: small data URL ('' removes); name: another employee (heads / Branch Head only)
export const setStaffPhoto = async (photo, name) => (await api.put('/staff/photo', { photo, ...(name ? { name } : {}) })).data;
// My Profile (navbar): own personal details
export const getMyProfile = async () => (await api.get('/staff/profile', { skipCache: true })).data;
export const saveMyProfile = async (body) => (await api.put('/staff/profile', body)).data;
// Admin: every employee's My Profile details (list without photos; one employee with photo)
export const getEmployeeProfiles = async () => (await api.get('/admin/employee-profiles', { skipCache: true })).data;
export const getEmployeeProfile = async (id) => (await api.get(`/admin/employee-profiles/${encodeURIComponent(id)}`, { skipCache: true })).data;
export const saveEmployeeProfile = async (id, body) => (await api.put(`/admin/employee-profiles/${encodeURIComponent(id)}`, body)).data;

// Role-based daily target: one combined achievement % (server routes/dailyTargets.js)
export const getMyDailyTarget = async (params) => (await api.get('/hr/daily-target/me', { params })).data;
export const getDailyTargetConfig = async () => (await api.get('/hr/daily-target/config')).data;
export const saveRoleDailyTarget = async (role, items) => (await api.put('/hr/daily-target/config/role', { role, items })).data;
export const savePersonDailyTarget = async (person, items) => (await api.put('/hr/daily-target/config/person', { name: person.name, email: person.email, items })).data;

export const getHrTargets = async (params) => {
  const res = await api.get('/hr/targets', { params });
  return res.data;
};

export const createHrTarget = async (targetData) => {
  const res = await api.post('/hr/targets', targetData);
  notifyDataUpdate('targets');
  return res.data;
};

export const updateHrTarget = async (id, targetData) => {
  const res = await api.put(`/hr/targets/${id}`, targetData);
  notifyDataUpdate('targets');
  return res.data;
};

// Monthly tasks: weekly & monthly completion per HR (Branch Head / HR Head / HR)
// Festival challenge standings for every HR desk (names, admission dates, targets only)
export const getFestivalStandings = async (params) => {
  const res = await api.get('/hr/festival-standings', { params });
  return res.data;
};
export const getHrTargetProgress = async (params) => {
  const res = await api.get('/hr/targets/progress', { params });
  return res.data;
};

// HR logs progress on a custom monthly task
export const logHrTargetProgress = async (id, entry) => {
  const res = await api.post(`/hr/targets/${id}/log`, entry);
  notifyDataUpdate('targets');
  return res.data;
};

export const deleteHrTarget = async (id) => {
  const res = await api.delete(`/hr/targets/${id}`);
  notifyDataUpdate('targets');
  return res.data;
};

export const createDemo = async (demoData) => {
  const res = await api.post('/demos', demoData);
  notifyDataUpdate('demos');
  return res.data;
};

export const updateDemo = async (id, demoData) => {
  const res = await api.put(`/demos/${id}`, demoData);
  notifyDataUpdate('demos');
  return res.data;
};

export const createDemoMeeting = async (id) => {
  const res = await api.post(`/demos/${id}/zoom-meeting`);
  notifyDataUpdate('demos');
  return res.data;
};

// A trainer's own Google Meet link for a group demo session — shared with
// every student booked at that same trainer + date + time slot.
export const setDemoMeetingLink = async (id, link) => {
  const res = await api.put(`/demos/${id}/meeting-link`, { link });
  notifyDataUpdate('demos');
  return res.data;
};

export const endDemoMeeting = async (id) => {
  const res = await api.post(`/demos/${id}/zoom-end`);
  return res.data;
};

// Trainer opens / joins the demo's Live Classroom as host
export const getDemoClassroomJoin = async (id) => {
  const res = await api.get(`/demos/${id}/classroom-join`);
  return res.data;
};

// PUBLIC (no login) — candidate join page /join/demo/<code>
export const getPublicDemo = async (code) => {
  const res = await api.get(`/public/demo/${encodeURIComponent(code)}`, { skipCache: true });
  return res.data;
};

export const joinPublicDemo = async (code) => {
  const res = await api.post(`/public/demo/${encodeURIComponent(code)}/join`);
  return res.data;
};

// ============================================
// HEAD OF TRAINER — SCHEDULING (Calendar · Availability · Consultations · 1:1)
// ============================================
export const getSchedulingCalendar = async (params) => (await api.get('/scheduling/calendar', { params, skipCache: true })).data;
// Classes on the Trainer Calendar
export const getScheduleOptions = async (trainerId) => (await api.get('/scheduling/classes/options', { params: { trainerId }, skipCache: true })).data;
export const getScheduleStudents = async (params) => (await api.get('/scheduling/classes/students', { params, skipCache: true })).data;
export const scheduleClass = async (body) => { const r = await api.post('/scheduling/classes', body); notifyDataUpdate('class_schedule'); return r.data; };
export const updateScheduledClass = async (id, body) => { const r = await api.put(`/scheduling/classes/${id}`, body); notifyDataUpdate('class_schedule'); return r.data; };
export const cancelScheduledClass = async (id, body) => { const r = await api.post(`/scheduling/classes/${id}/cancel`, body); notifyDataUpdate('class_schedule'); return r.data; };
export const completeScheduledClass = async (id) => { const r = await api.post(`/scheduling/classes/${id}/complete`); notifyDataUpdate('class_schedule'); return r.data; };
export const getSchedulingTags = async () => (await api.get('/scheduling/tags')).data;
// Student Portal → My Schedule (pinned to the signed-in student on the server)
export const getMySchedule = async (params) => (await api.get('/student-portal/schedule', { params, skipCache: true })).data;
export const findAvailableTrainers = async (body) => (await api.post('/scheduling/availability', body)).data;

export const getBookingLinks = async () => (await api.get('/booking-links', { skipCache: true })).data;
export const createBookingLink = async (body) => (await api.post('/booking-links', body)).data;
export const updateBookingLink = async (id, body) => (await api.put(`/booking-links/${id}`, body)).data;
export const deleteBookingLink = async (id) => (await api.delete(`/booking-links/${id}`)).data;
export const getBookingLinkBookings = async (scope) => (await api.get('/booking-links/bookings', { params: { scope }, skipCache: true })).data;

export const getOneOnOneEnrollments = async () => (await api.get('/one-on-one/enrollments', { skipCache: true })).data;
export const createOneOnOneEnrollment = async (body) => (await api.post('/one-on-one/enrollments', body)).data;
export const updateOneOnOneEnrollment = async (id, body) => (await api.put(`/one-on-one/enrollments/${id}`, body)).data;
export const scheduleOneOnOneSessions = async (id, body) => (await api.post(`/one-on-one/enrollments/${id}/sessions`, body)).data;
export const getOneOnOneSessions = async (params) => (await api.get('/one-on-one/sessions', { params, skipCache: true })).data;
export const updateOneOnOneSession = async (id, body) => (await api.put(`/one-on-one/sessions/${id}`, body)).data;

// Trainer side of 1:1 sessions
export const getMyOneOnOneSessions = async (params) => (await api.get('/trainer/one-on-one', { params, skipCache: true })).data;
export const getOneOnOneJoin = async (id) => (await api.get(`/trainer/one-on-one/${id}/join`, { skipCache: true })).data;
export const endOneOnOneSession = async (id, outcome) => (await api.post(`/trainer/one-on-one/${id}/end`, { outcome })).data;

// PUBLIC (no login): booking page /book/<slug> and 1:1 join page /join/session/<code>
export const getPublicBooking = async (slug) => (await api.get(`/public/booking/${encodeURIComponent(slug)}`, { skipCache: true })).data;
export const getPublicBookingSlots = async (slug, params) => (await api.get(`/public/booking/${encodeURIComponent(slug)}/slots`, { params, skipCache: true })).data;
export const createPublicBooking = async (slug, body) => (await api.post(`/public/booking/${encodeURIComponent(slug)}`, body)).data;
// Staff meetings (personal / team / 1:1) in the ThoughtFlows Live Classroom
// Meetings taken by the signed-in training leader's team: { from, to } (YYYY-MM-DD)
export const getTeamMeetings = async (params) => (await api.get('/meetings/team', { params, skipCache: true })).data;
export const getMyMeetings = async () => (await api.get('/meetings', { skipCache: true })).data;
export const getMeetingColleagues = async () => (await api.get('/meetings/colleagues')).data;
export const createMeeting = async (data) => { const r = await api.post('/meetings', data); notifyDataUpdate('meetings'); return r.data; };
export const updateMeeting = async (id, data) => { const r = await api.put(`/meetings/${encodeURIComponent(id)}`, data); notifyDataUpdate('meetings'); return r.data; };
export const startMeeting = async (id) => { const r = await api.post(`/meetings/${encodeURIComponent(id)}/start`); notifyDataUpdate('meetings'); return r.data; };
export const joinMeeting = async (id) => (await api.get(`/meetings/${encodeURIComponent(id)}/join`, { skipCache: true })).data;
export const getMeeting = async (id) => (await api.get(`/meetings/${encodeURIComponent(id)}`, { skipCache: true })).data;
export const getMeetingPeople = async (id) => (await api.get(`/meetings/${encodeURIComponent(id)}/people`, { skipCache: true })).data;
// action: 'make_host' | 'add_cohost' | 'remove_cohost'; leave=true with make_host = hand over and leave
export const setMeetingHost = async (id, data) => { const r = await api.post(`/meetings/${encodeURIComponent(id)}/hosts`, data); notifyDataUpdate('meetings'); return r.data; };
// Host settings while live: { locked, allow: { mic, video, share, chat }, spotlight, remove }
export const setMeetingRoom = async (id, data) => (await api.post(`/meetings/${encodeURIComponent(id)}/room`, data)).data;
// Host tools inside a live room (lock, waiting room, polls, groups, activity): the LiveKit token says who is asking
export const liveRoom = async (action, token, data = {}) => (await api.post(`/live/room/${action}`, { ...data, token })).data;
export const getClassEngagement = async (sessionId) => (await api.get(`/trainer/live-class/${encodeURIComponent(sessionId)}/engagement`, { skipCache: true })).data;
export const endMeeting = async (id) => { const r = await api.post(`/meetings/${encodeURIComponent(id)}/end`); notifyDataUpdate('meetings'); return r.data; };
export const getPublicMeeting = async (code) => (await api.get(`/public/meeting/${encodeURIComponent(code)}`, { skipCache: true })).data;
export const joinPublicMeeting = async (code, data) => (await api.post(`/public/meeting/${encodeURIComponent(code)}/join`, data)).data;
export const getPublicSession = async (code) => (await api.get(`/public/session/${encodeURIComponent(code)}`, { skipCache: true })).data;
export const joinPublicSession = async (code) => (await api.post(`/public/session/${encodeURIComponent(code)}/join`)).data;

export const sendDemoLinkEmail = async (id) => {
  const res = await api.post(`/demos/${id}/send-link`);
  return res.data;
};

export const getMyDemos = async (email) => {
  const res = await api.get('/demos/mine', { params: { email } });
  return res.data;
};

export const acknowledgeDemo = async (id, data) => {
  const res = await api.put(`/demos/${id}/acknowledge`, data || {});
  notifyDataUpdate('demos');
  return res.data;
};

export const updateDemosBulkOutcome = async (ids, status) => {
  const res = await api.post('/demos/bulk-outcome', { ids, status, updatedBy: 'trainer' });
  notifyDataUpdate('demos');
  return res.data;
};

export const deleteDemo = async (id) => {
  const res = await api.delete(`/demos/${id}`);
  notifyDataUpdate('demos');
  return res.data;
};

// Trainer Notification Settings & Shifts API
export const getTrainerSettings = async () => {
  const res = await api.get('/trainer/settings');
  return res.data;
};

export const updateTrainerSettings = async (id, data) => {
  const res = await api.put(`/trainer/settings/${id}`, data);
  notifyDataUpdate('trainer_settings');
  return res.data;
};

// Head of Trainer: reassign which Manager a Team Lead reports to (zone/state included)
export const updateTrainerRoleAccount = async (id, data) => {
  const res = await api.put(`/trainer/role-accounts/${id}`, data);
  notifyDataUpdate('trainer_settings');
  return res.data;
};

// Fees & Course Rates API
export const getCourseFeeRates = async () => {
  const res = await api.get('/fees/rates');
  return res.data;
};

export const saveCourseFeeRate = async (rateData) => {
  const res = await api.post('/fees/rates', rateData);
  notifyDataUpdate('fee_rates');
  return res.data;
};

// Portal Stats & Health
export const getPortalStats = async () => {
  const res = await api.get('/stats');
  return res.data;
};

// Trainer & Faculty API
export const getTrainerProfile = async ({ trainerId, email, name } = {}) => {
  const res = await api.get('/trainer/me', { params: { trainerId, email, name } });
  return res.data;
};

export const getTrainerDoubts = async (params) => {
  const res = await api.get('/trainer/doubts', { params });
  return res.data;
};

export const createTrainerDoubt = async (doubtData) => {
  const res = await api.post('/trainer/doubts', doubtData);
  notifyDataUpdate('doubts');
  return res.data;
};

export const replyTrainerDoubt = async (id, reply) => {
  const res = await api.put(`/trainer/doubts/${id}/reply`, { reply });
  notifyDataUpdate('doubts');
  return res.data;
};

export const getTrainerAssessments = async (params) => {
  const res = await api.get('/trainer/assessments', { params });
  return res.data;
};

export const createTrainerAssessment = async (assessmentData) => {
  const res = await api.post('/trainer/assessments', assessmentData);
  notifyDataUpdate('assessments');
  return res.data;
};

export const updateAssessmentScores = async (id, scores) => {
  const res = await api.put(`/trainer/assessments/${id}/scores`, { scores });
  notifyDataUpdate('assessments');
  return res.data;
};

export const updateAssessmentRationale = async (id, rationale) => {
  const res = await api.put(`/trainer/assessments/${id}/rationale`, { rationale });
  notifyDataUpdate('assessments');
  return res.data;
};

export const getTrainerAttendance = async (params) => {
  const res = await api.get('/trainer/attendance', { params });
  return res.data;
};

export const recordTrainerAttendance = async (attendanceData) => {
  const res = await api.post('/trainer/attendance', attendanceData);
  notifyDataUpdate('trainer_attendance');
  notifyDataUpdate('students');
  return res.data;
};

// HR → Training handover & Training → HR progress
// Existing batch names (optionally one trainer's) with student counts
export const getBatches = async (params = {}) => {
  const res = await api.get('/batches', { params });
  return res.data;
};

// Timings of the running batches (time, course, mode, branch only) for enquiry / registration forms
export const getBatchTimings = async () => (await api.get('/batch-timings')).data;

// Students of every branch who can be added to this batch
export const getBatchCandidates = async (id) => (await api.get(`/batches/${encodeURIComponent(id)}/candidates`, { skipCache: true })).data;

export const getBatchDetail = async (id) => {
  const res = await api.get(`/batches/${encodeURIComponent(id)}`);
  return res.data;
};

export const createBatch = async (data) => {
  const res = await api.post('/batches', data);
  notifyDataUpdate('batches');
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

// Delete a batch. students: 'pending' or another batch's id = where its students go (needed when it has any)
export const deleteBatch = async (id, students = '') => {
  const res = await api.delete(`/batches/${encodeURIComponent(id)}`, { params: students ? { students } : {} });
  notifyDataUpdate('batches');
  notifyDataUpdate('students');
  return res.data;
};
export const updateBatch = async (id, data) => {
  const res = await api.put(`/batches/${encodeURIComponent(id)}`, data);
  notifyDataUpdate('batches');
  notifyDataUpdate('students');
  return res.data;
};

export const assignStudentsToBatch = async (id, data) => {
  const res = await api.post(`/batches/${encodeURIComponent(id)}/assign-students`, data);
  notifyDataUpdate('batches');
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const removeStudentFromBatch = async (batchId, studentId) => {
  const res = await api.delete(`/batches/${encodeURIComponent(batchId)}/students/${encodeURIComponent(studentId)}`);
  notifyDataUpdate('batches');
  notifyDataUpdate('students');
  return res.data;
};

export const autoGroupBatches = async (data) => {
  const res = await api.post('/batches/auto-group', data);
  notifyDataUpdate('batches');
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const updateStudentBatchProgress = async (studentId, data) => {
  const res = await api.put(`/students/${encodeURIComponent(studentId)}/batch-progress`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('syllabus');
  return res.data;
};

// HR records a fee instalment — returns the updated student (receipt added, balance recomputed)
// Correct the paid amount: { paidAmount, reason } → booked as a correction receipt
export const correctStudentPaid = async (id, data) => {
  const res = await api.post(`/students/${encodeURIComponent(id)}/paid-correction`, data);
  notifyDataUpdate('students');
  return res.data;
};
// Correct the dates payments were made on: dates = [{ i, no, date }]
export const saveReceiptDates = async (id, dates) => {
  const res = await api.post(`/students/${encodeURIComponent(id)}/receipt-dates`, { dates });
  notifyDataUpdate('students');
  return res.data;
};
export const recordStudentPayment = async (id, data) => {
  const res = await api.post(`/students/${encodeURIComponent(id)}/payments`, data);
  notifyDataUpdate('students');
  return res.data;
};

// Several students at once → { done: [ids], skipped: [{ id, name, reason }], target }
export const bulkHandoverStudents = async (data) => {
  const res = await api.post('/students/bulk-handover', data, { timeout: 180000 });
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const handoverStudentToHead = async (id, data) => {
  const res = await api.post(`/students/${id}/handover-to-head`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const allocateTrainerToStudent = async (id, data) => {
  const res = await api.post(`/students/${id}/allocate-trainer`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const getHeadOfTrainers = async () => {
  const res = await api.get('/trainer/heads', { skipCache: true });
  return res.data;
};

export const handoverStudentToTrainer = async (id, data) => {
  const res = await api.post(`/students/${id}/handover`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const markSyllabusComplete = async (id, data) => {
  const res = await api.put(`/students/${id}/syllabus-complete`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const setTrainerRecommendation = async (id, data) => {
  const res = await api.put(`/students/${id}/recommendation`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const updateStudentReadiness = async (id, data) => {
  const res = await api.put(`/students/${id}/readiness`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const updateStudentWeeklyRating = async (id, data) => {
  const res = await api.put(`/students/${id}/weekly-rating`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const updateTrainerApproval = async (id, data) => {
  const res = await api.put(`/students/${id}/trainer-approval`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

export const logRemedialAction = async (id, data) => {
  const res = await api.post(`/students/${id}/remedial`, data);
  notifyDataUpdate('students');
  notifyDataUpdate('notifications');
  return res.data;
};

// Cross-department notifications (HR ⇄ Training)
// Corner popups for every dashboard (identity from the login)
export const getNotificationPopups = async (params = {}) => (await api.get('/notifications/popups', { params, skipCache: true })).data;

// Meeting invites / live-now popups (top-left)
export const getMeetingAlerts = async () => (await api.get('/meetings/alerts', { skipCache: true })).data;

export const getNotifications = async (params) => {
  const res = await api.get('/notifications', { params });
  return res.data;
};

export const markNotificationRead = async (id) => {
  const res = await api.put(`/notifications/${id}/read`);
  notifyDataUpdate('notifications');
  return res.data;
};

export const markNotificationsRead = async (ids) => {
  const res = await api.put('/notifications/read-all', { ids });
  notifyDataUpdate('notifications');
  return res.data;
};

export const getFollowUpsDue = async () => (await api.get('/hr/followups-due', { silentLoader: true })).data;

export const getAvailableHrForCall = async (params = {}) => {
  const res = await api.get('/hr/call-allocate/available', { params, skipCache: true });
  return res.data;
};

export const allocateHrCall = async (payload) => {
  const res = await api.post('/hr/call-allocate', payload);
  notifyDataUpdate('notifications');
  if (res.data?.lead?.leadId) notifyDataUpdate('leads');
  return res.data;
};

// Training library & materials
export const getTrainingMaterials = async (params) => {
  const res = await api.get('/training/materials', { params });
  return res.data;
};

export const uploadTrainingMaterial = async (data) => {
  const res = await api.post('/training/materials', data);
  notifyDataUpdate('materials');
  return res.data;
};

export const trainingMaterialFileUrl = (id, download = false) =>
  withAuthToken(`${API_BASE}/training/materials/${id}/file${download ? '?download=1' : ''}`);

// Direct link to a stored PDF / video / picture, good for 6 hours (long videos)
export const getMaterialViewUrl = async (id) => (await api.get(`/training/materials/${id}/view-url`, { skipCache: true })).data.url;

// Animated HTML5 slideshow of a PowerPoint: { status, path? } — path is under the API
export const getTrainingMaterialHtml5 = async (id) => {
  const res = await api.get(`/training/materials/${id}/html5-url`);
  const data = res.data || {};
  return { ...data, url: data.path ? `${API_BASE}${data.path}` : '' };
};

export const convertTrainingMaterialHtml5 = async (id) => {
  const res = await api.post(`/training/materials/${id}/html5/convert`);
  return res.data;
};

export const convertAllTrainingMaterialsHtml5 = async () => {
  const res = await api.post('/training/materials/html5/convert-all');
  return res.data;
};

export const fetchTrainingMaterialBuffer = async (id) => {
  const res = await api.get(`/training/materials/${id}/file`, {
    params: { stream: 1 },
    responseType: 'arraybuffer'
  });
  return res.data;
};

export const pinTrainingMaterial = async (id, trainerId, pinned) => {
  const res = await api.put(`/training/materials/${id}/pin`, { trainerId, pinned });
  notifyDataUpdate('materials');
  return res.data;
};

export const assignTrainingMaterial = async (id, data) => {
  const res = await api.post(`/training/materials/${id}/assign`, data);
  notifyDataUpdate('materials');
  return res.data;
};

// Trainer Head / Manager: set which trainers can see a material.
// trainers: [{ trainerId, name, email }] — replaces the current allocation.
export const allocateTrainingMaterial = async (id, trainers, by = '') => {
  const res = await api.put(`/training/materials/${id}/allocate`, { trainers, by });
  notifyDataUpdate('materials');
  return res.data;
};

export const deleteTrainingMaterial = async (id) => {
  const res = await api.delete(`/training/materials/${id}`);
  notifyDataUpdate('materials');
  return res.data;
};

export const moveTrainingMaterialFolder = async (id, folder) => {
  const res = await api.put(`/training/materials/${id}/move`, { folder });
  notifyDataUpdate('materials');
  return res.data;
};

// LMS files by course, and requests for files outside it (server: routes/lmsAccess.js)
export const getLmsCourses = async () => (await api.get('/training/lms-access/courses')).data;
export const saveLmsFolderCourses = async (data) => {
  const res = await api.put('/training/lms-access/folder', data);
  notifyDataUpdate('materials');
  return res.data;
};
export const getLmsAccessCatalog = async () => (await api.get('/training/lms-access/catalog', { skipCache: true })).data;
export const getLmsAccessRequests = async () => (await api.get('/training/lms-access/requests', { skipCache: true })).data;
export const sendLmsAccessRequest = async (data) => (await api.post('/training/lms-access/requests', data)).data;
export const withdrawLmsAccessRequest = async (id) => (await api.delete(`/training/lms-access/requests/${id}`)).data;
export const decideLmsAccessRequest = async (id, data) => {
  const res = await api.put(`/training/lms-access/requests/${id}`, data);
  notifyDataUpdate('materials');
  return res.data;
};

// The order set by dragging (first to last). ids: files of that folder · names: full paths of the folders inside parent
export const orderTrainingMaterials = async (folder, ids) => {
  const res = await api.put('/training/materials/order', { folder, ids });
  notifyDataUpdate('materials');
  return res.data;
};
export const orderTrainingFolders = async (parent, names) => {
  const res = await api.put('/training/folders/order', { parent, names });
  notifyDataUpdate('materials');
  return res.data;
};

export const getTrainingFolders = async () => {
  const res = await api.get('/training/folders');
  return res.data;
};

export const createTrainingFolder = async (data) => {
  const res = await api.post('/training/folders', data);
  notifyDataUpdate('materials');
  return res.data;
};

// data: { name } to rename, { parent } to move into another folder ('' = top level)
export const updateTrainingFolder = async (id, data) => {
  const res = await api.put(`/training/folders/${id}`, data);
  notifyDataUpdate('materials');
  return res.data;
};

export const deleteTrainingFolder = async (id) => {
  const res = await api.delete(`/training/folders/${id}`);
  notifyDataUpdate('materials');
  return res.data;
};

// Leadership Hub API
export const getBranches = async () => {
  const res = await api.get('/branches');
  return res.data;
};

export const getAdminUsers = async () => {
  const res = await api.get('/admin/users');
  return res.data;
};

export const getDepartments = async () => {
  const res = await api.get('/departments');
  return res.data;
};

// Founders Hub: business view from HR, Admin, Training, CCCP, Marketing & Student data
// onSaved: called at once with the last counted figures when a newer count is still being made
export const getFoundersHub = async (onSaved) => {
  const { data } = await api.get('/leadership/founders', { timeout: 120000, skipCache: true });
  if (!data?.old) return data;
  onSaved?.(data);
  return (await api.get('/leadership/founders', { params: { fresh: 1 }, timeout: 120000, skipCache: true })).data;
};

// Founders Desk (server: routes/foundersDesk.js). params = the filters. A section is answered with
// its last count at once (old: true) while the server makes a newer one: it is shown through onSaved,
// and asked for again until the new one is ready. wanted() = false stops asking (the page moved on).
const FD = { skipCache: true, timeout: 120000 };
const askUntilNew = async (path, params, onSaved, wanted) => {
  let pause = 700;
  for (let tries = 0; ; tries += 1) {
    const { data } = await api.get(path, { params, ...FD });
    if (!data?.old || !wanted() || (tries >= 30 && !data.preparing) || tries >= 90) return data;
    if (!data.preparing) onSaved?.(data);
    await new Promise((r) => setTimeout(r, pause));
    if (!wanted()) return data;
    pause = Math.min(4000, pause * 1.5);
  }
};
export const getFoundersOptions = (onSaved, wanted = () => true) => askUntilNew('/founders-desk/options', undefined, onSaved, wanted);
export const getFoundersSection = (name, params, onSaved, wanted = () => true) => askUntilNew(`/founders-desk/section/${name}`, params, onSaved, wanted);
export const getFoundersList = async (kind, params) => (await api.get(`/founders-desk/list/${kind}`, { params, ...FD })).data;
export const saveFoundersMou = async (type, id, body) => {
  const { data } = await api.patch(`/founders-desk/mou/${type}/${id}`, body);
  notifyDataUpdate('mou');
  return data;
};
// Excel or PDF of a report (section + table) or of the records behind a figure (list)
const downloadReport = async (path, params, fileName) => {
  try {
    const { data } = await api.get(path, { params, responseType: 'blob', timeout: 180000 });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = `${fileName.replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim()}.${params.format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) {
    const text = e?.response?.data instanceof Blob ? await e.response.data.text() : '';
    let message = '';
    try { message = JSON.parse(text).error; } catch (_) { /* not our own message */ }
    throw new Error(message || 'The file could not be made. Try again.');
  }
};
export const downloadFoundersReport = (params, fileName) => downloadReport('/founders-desk/export', params, fileName);

// Accounts dashboard (server: routes/accounts.js). Changes are announced, so every open page counts again.
export const getAccounts = (path, params, onSaved, wanted = () => true) => askUntilNew(`/accounts/${path}`, params, onSaved, wanted);
export const sendAccounts = async (method, path, body) => {
  try {
    const { data } = await api.request({ method, url: `/accounts/${path}`, data: body, timeout: 60000 });
    notifyDataUpdate(path.startsWith('entries') ? 'accounts' : 'students');
    return data;
  } catch (e) { throw new Error(e?.response?.data?.error || 'Could not reach the server. Check your connection and try again.'); }
};
export const downloadAccountsReport = (params, fileName) => downloadReport('/accounts/export', params, fileName);

export const getLeadershipSummary = async () => {
  const res = await api.get('/leadership/summary');
  return res.data;
};

export const getApprovals = async (params) => {
  const res = await api.get('/leadership/approvals', { params });
  return res.data;
};

export const createApproval = async (approvalData) => {
  const res = await api.post('/leadership/approvals', approvalData);
  notifyDataUpdate('approvals');
  return res.data;
};

export const decideApproval = async (id, action) => {
  const res = await api.patch(`/leadership/approvals/${id}/decision`, { action });
  notifyDataUpdate('approvals');
  // A creative's approval also changes the creative on the Marketing desk
  if (res.data?.refType === 'creative') notifyDataUpdate('creatives');
  return res.data;
};

export const getEscalations = async (params) => {
  const res = await api.get('/leadership/escalations', { params });
  return res.data;
};

export const createEscalation = async (escalationData) => {
  const res = await api.post('/leadership/escalations', escalationData);
  notifyDataUpdate('escalations');
  return res.data;
};

export const updateEscalationStatus = async (id, action, response) => {
  const res = await api.patch(`/leadership/escalations/${id}/status`, { action, ...(response ? { response } : {}) });
  notifyDataUpdate('escalations');
  return res.data;
};

// params ({ name, branch, id }) are only honoured for Admin / Leadership (Admin "View Dashboards")
// Admin viewing an HR Team Lead's desk: every request is limited to that TL's team
export const setAdminViewAsTl = (tl) => {
  if (tl) api.defaults.headers.common['X-View-As-Tl'] = encodeURIComponent(String(tl));
  else delete api.defaults.headers.common['X-View-As-Tl'];
};
// Admin "View Dashboards": while a desk is open, every read is answered by the server
// as that desk's owner (same data, same scope — nothing extra). Pass null to stop.
export const setAdminViewAs = (person) => {
  const cur = api.defaults.headers.common['X-View-As'] || '';
  if (person) {
    const p = {
      id: person._id || person.id || undefined, email: person.email || undefined, name: person.name || undefined,
      role: person.role || undefined, department: person.department || undefined, branch: person.branch || undefined,
      studentId: person.studentId || undefined, trainerRole: person.trainerRole || undefined,
      leaderId: person.leaderId || undefined, isBranchManager: person.isBranchManager || undefined
    };
    const next = encodeURIComponent(JSON.stringify(p));
    if (next !== cur) api.defaults.headers.common['X-View-As'] = next;
  } else if (cur) {
    delete api.defaults.headers.common['X-View-As'];
    getResponseCache.clear(); // back to Admin's own view — nothing from the viewed desk is reused
  }
};

// Admin viewing a Branch Head / Business Lead desk: every request is answered exactly
// as that branch's Branch Head would see it (their branch only)
export const setAdminViewAsBranch = (branch) => {
  if (branch) api.defaults.headers.common['X-View-As-Branch'] = encodeURIComponent(String(branch));
  else delete api.defaults.headers.common['X-View-As-Branch'];
};

// Franchise partner's own details and branch totals
export const getFranchiseHome = async () => (await api.get('/franchise/home', { skipCache: true })).data;
// Branch totals in three separate requests; onPart gets each one as soon as it arrives
export const getFranchiseTotals = (onPart) => loadParts(['students', 'leads', 'classes'].map((p) => `/franchise/totals/${p}`), onPart, { skipCache: true });

export const getHrMyTeam = async (params) => {
  const res = await api.get('/hr/my-team', params ? { params } : undefined);
  return res.data;
};

export const getHrHubSummary = async () => {
  const res = await api.get('/hr/hub-summary');
  return res.data;
};

export const getHrStaffAttendance = async (params = {}) => {
  const res = await api.get('/hr/staff-attendance', { params });
  return res.data;
};

export const updateHrStaffLeave = async (payload) => {
  const res = await api.post('/hr/staff-leave', payload);
  notifyDataUpdate('attendance');
  notifyDataUpdate('approvals');
  notifyDataUpdate('team');
  return res.data;
};

export const getTeam = async (params) => {
  const res = await api.get('/leadership/team', { params });
  return res.data;
};

// Light roster list: names, roles, branches, shifts and schedules only — no
// lead/student workload metrics. Use this for roster & schedule screens.
export const getTeamRoster = async (params) => {
  const res = await api.get('/leadership/team', { params: { ...(params || {}), lite: 1 } });
  return res.data;
};

// Admin: the month roster of every department → { month, days, people }
export const getAllRosters = async (month) => (await api.get('/admin/rosters', { params: { month }, skipCache: true })).data;

// `update` is a shift name, or { shift, weeklySchedule, available, name }
export const setTeamMemberShift = async (id, update) => {
  const body = update && typeof update === 'object' ? update : { shift: update };
  const res = await api.patch(`/leadership/team/${id}/shift`, body);
  notifyDataUpdate('team');
  return res.data;
};

// Long break on the roster: { action: 'set' | 'remove', from, to, replace?, reason? }
export const saveLongBreak = async (id, body) => {
  const res = await api.post(`/leadership/team/${id}/long-break`, body);
  notifyDataUpdate('team');
  notifyDataUpdate('attendance');
  notifyDataUpdate('approvals');
  return res.data;
};

export const getBranchAttendance = async (branchName) => {
  const res = await api.get(`/leadership/attendance/branch/${encodeURIComponent(branchName)}`);
  return res.data;
};

export const getOrgAttendanceSummary = async () => {
  const res = await api.get('/leadership/attendance/org-summary');
  return res.data;
};

export const getAttendanceByBranch = async () => {
  const res = await api.get('/leadership/attendance/by-branch');
  return res.data;
};

export const clockIn = async (branchName, employeeName) => {
  const res = await api.post('/leadership/attendance/clock-in', { branchName, employeeName });
  notifyDataUpdate('attendance');
  return res.data;
};

export const clockOut = async (branchName, employeeName) => {
  const res = await api.post('/leadership/attendance/clock-out', { branchName, employeeName });
  notifyDataUpdate('attendance');
  return res.data;
};

export const setAttendanceBreak = async (branchName, employeeName, onBreak) => {
  const res = await api.post('/leadership/attendance/break', { branchName, employeeName, onBreak });
  notifyDataUpdate('attendance');
  return res.data;
};

// Admin Slabs & Audit Logs API
export const getAdminSlabs = async () => {
  const res = await api.get('/admin/slabs');
  return res.data;
};

export const updateAdminSlabs = async (slabs) => {
  const res = await api.put('/admin/slabs', slabs);
  notifyDataUpdate('slabs');
  return res.data;
};

export const getAuditLogs = async () => {
  const res = await api.get('/admin/audit-logs');
  return res.data;
};

export const createAuditLog = async (data) => {
  const res = await api.post('/admin/audit-logs', data);
  notifyDataUpdate('audit_logs');
  return res.data;
};

// Totals that come in several small requests. onPart(values) runs as each one arrives. When the
// server answers with its last count (old: true), that part is asked once more for the new count.
const loadParts = async (paths, onPart, config = {}) => {
  const all = {};
  const take = (data) => {
    const { old, ...values } = data || {};
    Object.assign(all, values);
    onPart?.(values);
    return old;
  };
  const done = await Promise.allSettled(paths.map(async (path) => {
    const old = take((await api.get(path, config)).data);
    if (old) await api.get(path, { ...config, params: { fresh: 1 }, silentLoader: true }).then((r) => take(r.data)).catch(() => {});
  }));
  const failed = done.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  return all;
};
// Academy totals; fees are only asked for by someone signed in
export const getStats = (onPart) => loadParts(['students', 'leads', 'today', ...(getAuthToken() ? ['fees'] : [])].map((p) => `/stats/${p}`), onPart);

// ==========================================
// CCCP API (Colleges, Companies, Placements, Billing, Follow-ups)
// ==========================================
export const getColleges = async () => {
  const res = await api.get('/cccp/colleges');
  return res.data;
};

export const createCollege = async (data) => {
  const res = await api.post('/cccp/colleges', data);
  notifyDataUpdate('cccp_colleges');
  return res.data;
};

export const updateCollege = async (id, data) => {
  const res = await api.put(`/cccp/colleges/${id}`, data);
  notifyDataUpdate('cccp_colleges');
  return res.data;
};

export const deleteCollege = async (id) => {
  const res = await api.delete(`/cccp/colleges/${id}`);
  notifyDataUpdate('cccp_colleges');
  return res.data;
};

// Campus student list → HR lead pool (duplicates by phone are skipped server-side)
export const handoverCollegeStudents = async (id, data) => {
  const res = await api.post(`/cccp/colleges/${id}/handover`, data);
  notifyDataUpdate('cccp_colleges');
  notifyDataUpdate('leads');
  return res.data;
};

export const getCompanies = async () => {
  const res = await api.get('/cccp/companies');
  return res.data;
};

export const createCompany = async (data) => {
  const res = await api.post('/cccp/companies', data);
  notifyDataUpdate('cccp_companies');
  return res.data;
};

export const updateCompany = async (id, data) => {
  const res = await api.put(`/cccp/companies/${id}`, data);
  notifyDataUpdate('cccp_companies');
  return res.data;
};

export const deleteCompany = async (id) => {
  const res = await api.delete(`/cccp/companies/${id}`);
  notifyDataUpdate('cccp_companies');
  return res.data;
};

// ---- CCCP student pages: totals counted by the server, tables one page at a time ----
// Everything Master Home shows, in one reply
export const getCccpHome = async (params) => (await api.get('/cccp/home', { params, skipCache: true })).data;
export const getCccpExamStudents = async (params) => (await api.get('/cccp/students/certification', { params, skipCache: true })).data;
export const getCccpFromTraining = async (params) => (await api.get('/cccp/students/from-training', { params, skipCache: true })).data;
export const getCccpReadyStudents = async (params) => (await api.get('/cccp/students/ready', { params, skipCache: true })).data;
export const lookupCccpStudents = async (ids) => (await api.post('/cccp/students/lookup', { ids })).data;

// ---- CCCP Placement Tracker (openings, schedules, placed, certs) ----
const trackerChanged = (data) => { notifyDataUpdate('cccp-tracker'); return data; };
export const getTrackerOverview = async (params) => (await api.get('/cccp/tracker/overview', { params, skipCache: true })).data;
export const getTrackerOptions = async () => (await api.get('/cccp/tracker/options', { skipCache: true })).data;
export const getTrackerList = async (kind, params) => (await api.get(`/cccp/tracker/${kind}`, { params, skipCache: true })).data;
export const searchTrackerStudents = async (q) => (await api.get('/cccp/tracker/students', { params: { q }, skipCache: true })).data;
export const saveTrackerRow = async (kind, id, row) => trackerChanged((id ? await api.put(`/cccp/tracker/${kind}/${id}`, row) : await api.post(`/cccp/tracker/${kind}`, row)).data);
export const deleteTrackerRow = async (kind, id) => trackerChanged((await api.delete(`/cccp/tracker/${kind}/${id}`)).data);
export const bulkTrackerSchedules = async (body) => trackerChanged((await api.post('/cccp/tracker/schedules/bulk', body)).data);
// The importer refreshes the screens once, after the last batch
export const importTrackerRows = async (kind, rows) => (await api.post('/cccp/tracker/import', { kind, rows }, { timeout: 120000 })).data;
// Match Students: link sheet rows to student records, then mark those records placed / certified
export const getTrackerMatch = async (params) => (await api.get('/cccp/tracker/match', { params, skipCache: true })).data;
export const getTrackerUnmatched = async (params) => (await api.get('/cccp/tracker/match/unmatched', { params, skipCache: true })).data;
export const runTrackerMatch = async () => trackerChanged((await api.post('/cccp/tracker/match/run', {}, { timeout: 120000 })).data);
export const linkTrackerRow = async (body) => trackerChanged((await api.post('/cccp/tracker/match/link', body)).data);
const studentsChanged = (data) => { notifyDataUpdate('students'); return trackerChanged(data); };
export const applyTrackerMatch = async (body) => studentsChanged((await api.post('/cccp/tracker/match/apply', body, { timeout: 180000 })).data);
export const undoTrackerMatch = async () => studentsChanged((await api.post('/cccp/tracker/match/undo', {}, { timeout: 180000 })).data);

export const getPlacements = async () => {
  const res = await api.get('/cccp/placements');
  return res.data;
};

export const createPlacement = async (data) => {
  const res = await api.post('/cccp/placements', data);
  notifyDataUpdate('cccp_placements');
  notifyDataUpdate('students');
  return res.data;
};

export const updatePlacement = async (id, data) => {
  const res = await api.put(`/cccp/placements/${id}`, data);
  notifyDataUpdate('cccp_placements');
  notifyDataUpdate('students');
  return res.data;
};

export const deletePlacement = async (id) => {
  const res = await api.delete(`/cccp/placements/${id}`);
  notifyDataUpdate('cccp_placements');
  return res.data;
};

export const getBillingDeals = async () => {
  const res = await api.get('/cccp/billing');
  return res.data;
};

export const createBillingDeal = async (data) => {
  const res = await api.post('/cccp/billing', data);
  notifyDataUpdate('cccp_billing');
  return res.data;
};

export const updateBillingDeal = async (id, data) => {
  const res = await api.put(`/cccp/billing/${id}`, data);
  notifyDataUpdate('cccp_billing');
  return res.data;
};

export const deleteBillingDeal = async (id) => {
  const res = await api.delete(`/cccp/billing/${id}`);
  notifyDataUpdate('cccp_billing');
  return res.data;
};

export const getCccpFollowUps = async () => {
  const res = await api.get('/cccp/followups');
  return res.data;
};

export const createCccpFollowUp = async (data) => {
  const res = await api.post('/cccp/followups', data);
  notifyDataUpdate('cccp_followups');
  return res.data;
};

export const updateCccpFollowUp = async (id, data) => {
  const res = await api.put(`/cccp/followups/${id}`, data);
  notifyDataUpdate('cccp_followups');
  return res.data;
};

export const deleteCccpFollowUp = async (id) => {
  const res = await api.delete(`/cccp/followups/${id}`);
  notifyDataUpdate('cccp_followups');
  return res.data;
};

// ==========================================
// Marketing API (Campaigns, Creatives, Sources)
// ==========================================
export const getCampaigns = async () => {
  const res = await api.get('/marketing/campaigns');
  return res.data;
};

export const createCampaign = async (data) => {
  const res = await api.post('/marketing/campaigns', data);
  notifyDataUpdate('campaigns');
  return res.data;
};

export const updateCampaign = async (id, data) => {
  const res = await api.put(`/marketing/campaigns/${id}`, data);
  notifyDataUpdate('campaigns');
  return res.data;
};

export const deleteCampaign = async (id) => {
  const res = await api.delete(`/marketing/campaigns/${id}`);
  notifyDataUpdate('campaigns');
  return res.data;
};

export const getCreatives = async () => {
  const res = await api.get('/marketing/creatives');
  return res.data;
};

export const createCreative = async (data) => {
  const res = await api.post('/marketing/creatives', data);
  notifyDataUpdate('creatives');
  notifyDataUpdate('approvals');
  return res.data;
};

export const updateCreative = async (id, data) => {
  const res = await api.put(`/marketing/creatives/${id}`, data);
  notifyDataUpdate('creatives');
  notifyDataUpdate('approvals');
  return res.data;
};

export const deleteCreative = async (id) => {
  const res = await api.delete(`/marketing/creatives/${id}`);
  notifyDataUpdate('creatives');
  return res.data;
};

export const getMarketingSources = async () => {
  const res = await api.get('/marketing/sources');
  return res.data;
};

// Content calendar
export const getContentPieces = async () => {
  const res = await api.get('/marketing/content');
  return res.data;
};

export const createContentPiece = async (data) => {
  const res = await api.post('/marketing/content', data);
  notifyDataUpdate('content');
  return res.data;
};

export const updateContentPiece = async (id, data) => {
  const res = await api.put(`/marketing/content/${id}`, data);
  notifyDataUpdate('content');
  return res.data;
};

export const deleteContentPiece = async (id) => {
  const res = await api.delete(`/marketing/content/${id}`);
  notifyDataUpdate('content');
  return res.data;
};

// Branch lead demand (branches ask Marketing for leads)
export const getLeadDemands = async () => {
  const res = await api.get('/marketing/demands');
  return res.data;
};

export const createLeadDemand = async (data) => {
  const res = await api.post('/marketing/demands', data);
  notifyDataUpdate('demands');
  return res.data;
};

export const updateLeadDemand = async (id, data) => {
  const res = await api.put(`/marketing/demands/${id}`, data);
  notifyDataUpdate('demands');
  return res.data;
};

export const deleteLeadDemand = async (id) => {
  const res = await api.delete(`/marketing/demands/${id}`);
  notifyDataUpdate('demands');
  return res.data;
};

// ==========================================
// Org master data, shared settings & SOPs
// ==========================================
export const createBranch = async (data) => {
  const res = await api.post('/branches', data);
  notifyDataUpdate('branches');
  return res.data;
};

export const updateBranch = async (id, data) => {
  const res = await api.put(`/branches/${id}`, data);
  notifyDataUpdate('branches');
  return res.data;
};

export const deleteBranch = async (id) => {
  const res = await api.delete(`/branches/${id}`);
  notifyDataUpdate('branches');
  return res.data;
};

export const getPipeline = async () => {
  const res = await api.get('/leads/pipeline');
  return res.data;
};

export const getTeamTasks = async (params) => {
  const res = await api.get('/leadership/tasks', { params });
  return res.data;
};

export const createTeamTask = async (data) => {
  const res = await api.post('/leadership/tasks', data);
  notifyDataUpdate('tasks');
  return res.data;
};

export const updateTeamTaskStatus = async (id, status) => {
  const res = await api.patch(`/leadership/tasks/${id}`, { status });
  notifyDataUpdate('tasks');
  return res.data;
};

export const reviewDailyClosure = async (id) => {
  const res = await api.patch(`/closures/${id}/review`);
  notifyDataUpdate('closures');
  return res.data;
};

export const sendStaffReminder = async ({ name, departmentCode, message }) => {
  const res = await api.post('/notifications/remind', { name, departmentCode, message });
  return res.data;
};

export const getSetting = async (key) => {
  const res = await api.get(`/settings/${key}`);
  return res.data;
};

export const getGoogleSheetRows = async (url) => {
  const res = await api.get('/hr/google-sheet/rows', { params: { url }, skipCache: true });
  return res.data;
};

export const saveSetting = async (key, value) => {
  const res = await api.put(`/settings/${key}`, { value });
  notifyDataUpdate('settings');
  return res.data;
};

export const getSops = async (params) => {
  const res = await api.get('/sops', { params });
  return res.data;
};

export const createSop = async (data) => {
  const res = await api.post('/sops', data);
  notifyDataUpdate('sops');
  return res.data;
};

export const updateSop = async (id, data) => {
  const res = await api.put(`/sops/${id}`, data);
  notifyDataUpdate('sops');
  return res.data;
};

export const deleteSop = async (id) => {
  const res = await api.delete(`/sops/${id}`);
  notifyDataUpdate('sops');
  return res.data;
};

export const assignSop = async (id) => {
  const res = await api.post(`/sops/${id}/assign`);
  return res.data;
};

export default api;


// ==========================================
// Student Portal ⇄ Trainer data flow
// ==========================================
export const getStudentPortal = async ({ studentId, email } = {}) => {
  const res = await api.get('/student-portal/me', { params: { studentId, email } });
  return res.data;
};

export const updateStudentPortalProfile = async (studentId, data) => {
  const res = await api.put(`/student-portal/${encodeURIComponent(studentId)}/profile`, data);
  notifyDataUpdate('students');
  return res.data;
};

export const createStudentReferral = async (studentId, data) => {
  const res = await api.post(`/student-portal/${encodeURIComponent(studentId)}/referrals`, data);
  notifyDataUpdate('leads');
  return res.data;
};

// ---- Student documents (Student Portal → My Documents; HR verifies) ----
export const getStudentDocuments = async (studentId) => {
  const res = await api.get(`/student-portal/${encodeURIComponent(studentId)}/documents`);
  return res.data;
};
export const getStudentDocumentUploadUrl = async (studentId, data) => {
  const res = await api.post(`/student-portal/${encodeURIComponent(studentId)}/documents/upload-url`, data);
  return res.data;
};
export const addStudentDocument = async (studentId, data) => {
  const res = await api.post(`/student-portal/${encodeURIComponent(studentId)}/documents`, data);
  notifyDataUpdate('students');
  return res.data;
};
export const deleteStudentDocument = async (studentId, docId) => {
  const res = await api.delete(`/student-portal/${encodeURIComponent(studentId)}/documents/${encodeURIComponent(docId)}`);
  notifyDataUpdate('students');
  return res.data;
};
export const reviewStudentDocument = async (studentId, docId, data) => {
  const res = await api.put(`/students/${encodeURIComponent(studentId)}/documents/${encodeURIComponent(docId)}/review`, data);
  notifyDataUpdate('students');
  return res.data;
};
export const studentDocumentFileUrl = (studentId, docId, download = false) =>
  `${API_BASE}/student-portal/${encodeURIComponent(studentId)}/documents/${encodeURIComponent(docId)}/file${download ? '?download=1' : ''}`;

export const createStudentSubmission = async (studentId, data) => {
  const res = await api.post(`/student-portal/${encodeURIComponent(studentId)}/submissions`, data);
  notifyDataUpdate('student_submissions');
  return res.data;
};

export const getStudentSubmissions = async (params) => {
  const res = await api.get('/student-portal/submissions', { params });
  return res.data;
};

export const studentSubmissionFileUrl = (id, download = false) =>
  withAuthToken(`${API_BASE}/student-portal/submissions/${id}/file${download ? '?download=1' : ''}`);

export const reviewStudentSubmission = async (id, data) => {
  const res = await api.put(`/student-portal/submissions/${id}/review`, data);
  notifyDataUpdate('student_submissions');
  return res.data;
};

export const createStudentRequest = async (studentId, data) => {
  const res = await api.post(`/student-portal/${encodeURIComponent(studentId)}/requests`, data);
  notifyDataUpdate('student_requests');
  return res.data;
};

export const getStudentRequests = async (params) => {
  const res = await api.get('/student-portal/requests', { params });
  return res.data;
};

export const respondStudentRequest = async (id, data) => {
  const res = await api.put(`/student-portal/requests/${id}`, data);
  notifyDataUpdate('student_requests');
  return res.data;
};

export const studentRequestDocumentUrl = (id) => withAuthToken(`${API_BASE}/student-portal/requests/${id}/document`);

// ---- Student Portal Explore: course store, rankings, community, convocation, Grow with TF ----
export const getStudentExplore = async (params) => {
  const res = await api.get('/student-portal/explore', { params });
  return res.data;
};
export const updateStudentPortalPrefs = async (studentId, data) => {
  const res = await api.put(`/student-portal/${encodeURIComponent(studentId)}/prefs`, data);
  return res.data;
};
export const toggleCommunityRsvp = async (postId) => {
  const res = await api.post(`/student-portal/community/${encodeURIComponent(postId)}/rsvp`);
  return res.data;
};
// Staff (HR / CCCP / Training) publish events, convocation dates and Grow with TF openings
export const getCommunityPosts = async (params) => {
  const res = await api.get('/community-posts', { params });
  return res.data;
};
export const createCommunityPost = async (data) => {
  const res = await api.post('/community-posts', data);
  return res.data;
};
export const updateCommunityPost = async (id, data) => {
  const res = await api.put(`/community-posts/${encodeURIComponent(id)}`, data);
  return res.data;
};
// Event poster (data URL) and the upcoming-events feed every dashboard shows (popup + events boards)
export const uploadCommunityPoster = async (id, dataUrlOrList) => {
  const body = Array.isArray(dataUrlOrList) ? { dataUrls: dataUrlOrList } : { dataUrl: dataUrlOrList };
  return (await api.post(`/community-posts/${encodeURIComponent(id)}/poster`, body)).data;
};
export const getEventsFeed = async () => (await api.get('/events/feed')).data; // asked by the pop-up and by the events board: one request for both;
// ---- Student ⇄ student private messages ----
export const getDmContacts = async () => (await api.get('/student-portal/dm/contacts')).data;
export const getDmThreads = async () => (await api.get('/student-portal/dm/threads')).data;
export const getDmUnread = async () => (await api.get('/student-portal/dm/unread')).data;
export const getDmMessages = async (peerId) => (await api.get(`/student-portal/dm/with/${encodeURIComponent(peerId)}`)).data;
export const sendDm = async (peerId, text) => (await api.post(`/student-portal/dm/with/${encodeURIComponent(peerId)}`, { text })).data;
export const toggleDmBlock = async (peerId) => (await api.post(`/student-portal/dm/with/${encodeURIComponent(peerId)}/block`)).data;
export const reportDm = async (messageId, note, reason = '') => (await api.post(`/student-portal/dm/messages/${encodeURIComponent(messageId)}/report`, { note, reason })).data;
export const reportDmStudent = async (peerId, reason, note = '') => (await api.post(`/student-portal/dm/with/${encodeURIComponent(peerId)}/report`, { reason, note })).data;
export const searchDmStudents = async (q) => (await api.get('/student-portal/dm/search', { params: { q }, skipCache: true })).data;
export const getDmStatus = async () => (await api.get('/student-portal/dm/status', { skipCache: true })).data;
// ---- Founder ⇄ employee chat (Founders Hub → Team Chat · Messages button on staff dashboards) ----
export const getStaffChatMe = async () => (await api.get('/staff-chat/me', { skipCache: true })).data;
export const getStaffChatDirectory = async (q = '') => (await api.get('/staff-chat/directory', { params: { q }, skipCache: true })).data;
export const getStaffChatThreads = async () => (await api.get('/staff-chat/threads', { skipCache: true })).data;
export const getStaffChatUnread = async () => (await api.get('/staff-chat/unread', { skipCache: true })).data;
export const getStaffChat = async (userId) => (await api.get(`/staff-chat/with/${encodeURIComponent(userId)}`, { skipCache: true })).data;
export const sendStaffChat = async (userId, text, about = '') => (await api.post(`/staff-chat/with/${encodeURIComponent(userId)}`, { text, ...(about ? { about } : {}) })).data;
// ---- TF Connect social network (follow requests, followers / following, profile photo) ----
const socialId = (id) => encodeURIComponent(id);
export const getSocialMe = async () => (await api.get('/student-portal/social/me', { skipCache: true })).data;
export const searchSocialStudents = async (q = '') => (await api.get('/student-portal/social/search', { params: { q }, skipCache: true })).data;
export const getSocialProfile = async (id) => (await api.get(`/student-portal/social/profile/${socialId(id)}`, { skipCache: true })).data;
export const followStudent = async (id) => { const r = (await api.post(`/student-portal/social/follow/${socialId(id)}`)).data; notifyDataUpdate('social'); return r; };
export const unfollowStudent = async (id) => { const r = (await api.delete(`/student-portal/social/follow/${socialId(id)}`)).data; notifyDataUpdate('social'); return r; };
export const getSocialRequests = async () => (await api.get('/student-portal/social/requests', { skipCache: true })).data;
export const respondFollowRequest = async (id, action) => { const r = (await api.post(`/student-portal/social/requests/${socialId(id)}/${action}`)).data; notifyDataUpdate('social'); return r; };
export const removeFollower = async (id) => { const r = (await api.delete(`/student-portal/social/followers/${socialId(id)}`)).data; notifyDataUpdate('social'); return r; };
export const getSocialList = async (id, kind) => (await api.get(`/student-portal/social/${socialId(id)}/${kind}`, { skipCache: true })).data;
export const updateSocialProfile = async (data) => { const r = (await api.put('/student-portal/social/profile', data)).data; notifyDataUpdate('social'); return r; };
export const removeSocialPhoto = async () => { const r = (await api.delete('/student-portal/social/photo')).data; notifyDataUpdate('social'); return r; };
export const uploadSocialPhoto = async (dataUrl) => { const r = (await api.post('/student-portal/social/photo', { dataUrl })).data; notifyDataUpdate('social'); return r; };
// Management → student chat reports
export const getChatReports = async (status = 'open') => (await api.get('/admin/chat-reports', { params: { status }, skipCache: true })).data;
export const chatReportAction = async (id, body) => (await api.post(`/admin/chat-reports/${encodeURIComponent(id)}/action`, body)).data;

export const deleteCommunityPost = async (id) => {
  const res = await api.delete(`/community-posts/${encodeURIComponent(id)}`);
  return res.data;
};

// Every student of these batches, by batch name
export const getBatchRosters = async (names) => (await api.get('/trainer/live-class/rosters', { params: { batches: names.join('\n') } })).data.rosters || {};
export const getLiveClasses = async (params) => {
  const res = await api.get('/trainer/live-class', { params });
  return res.data;
};

// Starts the class: server opens the live classroom room
export const getLiveClassWindow = async (batch) => {
  const res = await api.get('/trainer/live-class/window', { params: { batch } });
  return res.data;
};

export const startLiveClass = async (data) => {
  const res = await api.post('/trainer/live-class/start', data);
  notifyDataUpdate('live_class');
  return res.data;
};

// Host join details (signature + ZAK) for the trainer's own session
// Meeting recording (host: Record / Stop · everyone invited: watch only)
export const getMeetingRecordState = async (id) => (await api.get(`/meetings/${id}/record`, { skipCache: true })).data;
export const setMeetingRecording = async (id, action) => (await api.post(`/meetings/${id}/record`, { action })).data;
export const getMeetingRecordingUrl = async (id) => (await api.get(`/meetings/${id}/recording-url`, { skipCache: true })).data;

// Manual class recording (Record / Stop)
export const getClassRecordState = async (sessionId) => (await api.get(`/trainer/live-class/${sessionId}/record`, { skipCache: true })).data;
export const setClassRecording = async (sessionId, action) => (await api.post(`/trainer/live-class/${sessionId}/record`, { action })).data;

export const getTrainerClassJoin = async (sessionId, { noHost } = {}) => {
  const q = noHost ? '?noHost=1' : '';
  const res = await api.get(`/trainer/live-class/${sessionId}/join${q}`);
  return res.data;
};

export const addLiveClassNote = async (sessionId, text) => {
  const res = await api.post(`/trainer/live-class/${sessionId}/notes`, { text });
  return res.data;
};

// ============================================
// ATTENDANCE & LEAVE DESK (all employees)
// ============================================
export const getStaffDeskMe = async () => (await api.get('/staff-desk/me', { skipCache: true })).data;
export const getStaffDay = async (date) => (await api.get('/staff-desk/day', { params: { date }, skipCache: true })).data;
export const getStaffLog = async (params) => (await api.get('/staff-desk/log', { params, skipCache: true })).data;
export const getStaffRegister = async (month) => (await api.get('/staff-desk/register', { params: { month }, skipCache: true })).data;
export const getAttendanceEdit = async (email, date) => (await api.get('/staff-desk/attendance-edit', { params: { email, date }, skipCache: true })).data;
export const saveAttendanceEdit = async (body) => (await api.put('/staff-desk/attendance-edit', body)).data;
// One employee's whole month (Admin): load every day, save the changed days together
export const getAttendanceMonthEdit = async (email, month) => (await api.get('/staff-desk/attendance-edit/month', { params: { email, month }, skipCache: true })).data;
export const saveAttendanceMonthEdit = async (body) => (await api.put('/staff-desk/attendance-edit/month', body)).data;
export const getStaffBalances = async (params) => (await api.get('/staff-desk/balances', { params, skipCache: true })).data;
export const getStaffLeaves = async (params) => (await api.get('/staff-desk/leaves', { params, skipCache: true })).data;
export const applyStaffLeave = async (body) => (await api.post('/staff-desk/leaves', body)).data;
export const decideStaffLeave = async (id, action, note) => (await api.post(`/staff-desk/leaves/${id}/decision`, { action, note })).data;
export const cancelStaffLeave = async (id, note) => (await api.post(`/staff-desk/leaves/${id}/cancel`, { note })).data;

// HR Portal: IJP (internal job promotion), Grievance, Increments
export const getHrPortalMe = async () => (await api.get('/hr-portal/me', { skipCache: true })).data;
export const getIjpPostings = async () => (await api.get('/hr-portal/postings', { skipCache: true })).data;
export const getIjpEligibility = async (params) => (await api.get('/hr-portal/ijp/eligibility', { params, skipCache: true })).data;
export const getIjpPolicy = async () => (await api.get('/hr-portal/ijp/policy', { skipCache: true })).data;
export const getIncrementEligibility = async (params) => (await api.get('/hr-portal/increment/eligibility', { params, skipCache: true })).data;
export const saveIjpPolicy = async (policy) => (await api.put('/hr-portal/ijp/policy', { policy })).data;
export const createIjpPosting = async (body) => (await api.post('/hr-portal/postings', body)).data;
export const updateIjpPosting = async (id, body) => (await api.put(`/hr-portal/postings/${id}`, body)).data;
export const getHrPortalRequests = async (params) => (await api.get('/hr-portal/requests', { params, skipCache: true })).data;
export const createHrPortalRequest = async (body) => (await api.post('/hr-portal/requests', body)).data;
export const decideHrPortalRequest = async (id, body) => (await api.post(`/hr-portal/requests/${id}/decision`, body)).data;
export const cancelHrPortalRequest = async (id, note) => (await api.post(`/hr-portal/requests/${id}/cancel`, { note })).data;
export const saveLeavePolicy = async (body) => (await api.put('/staff-desk/policy', body)).data;

// ============================================
// PAYROLL (Branch Head / Business Lead / Department Head; My Payslips for all)
// ============================================
export const getPayrollMe = async () => (await api.get('/payroll/me', { skipCache: true })).data;
export const savePayrollSettings = async (body) => (await api.put('/payroll/settings', body)).data;
export const getSalaryStructures = async (params) => (await api.get('/payroll/structures', { params, skipCache: true })).data;
export const saveSalaryStructure = async (email, body) => (await api.put(`/payroll/structures/${encodeURIComponent(email)}`, body)).data;
export const getPayrollRun = async (params) => (await api.get('/payroll/run', { params, skipCache: true })).data;
export const generatePayroll = async (body) => (await api.post('/payroll/run/generate', body)).data;
export const savePayslipAdjustments = async (id, body) => (await api.put(`/payroll/payslips/${id}/adjustments`, body)).data;
export const payslipAction = async (id, body) => (await api.post(`/payroll/payslips/${id}/action`, body)).data;
export const payrollBulkAction = async (body) => (await api.post('/payroll/run/bulk-action', body)).data;
export const deletePayslip = async (id) => (await api.delete(`/payroll/payslips/${id}`)).data;
export const getMyPayslips = async () => (await api.get('/payroll/my-payslips', { skipCache: true })).data;
// Payslip downloads: employee requests, Head of Department approves
export const requestPayslipDownload = async (id, body) => (await api.post(`/payroll/my-payslips/${id}/download-request`, body)).data;
export const downloadMyPayslip = async (id) => (await api.post(`/payroll/my-payslips/${id}/download`)).data;
export const getDownloadRequests = async (params) => (await api.get('/payroll/download-requests', { params, skipCache: true })).data;
export const decideDownloadRequest = async (id, body) => (await api.post(`/payroll/download-requests/${id}/decision`, body)).data;
// Monthly attendance sheet (LOGIN / LOGOUT / EOD) for payroll
export const previewAttendanceSheet = async (body) => (await api.post('/payroll/attendance-sheet/preview', body)).data;
export const saveAttendanceSheet = async (body) => (await api.post('/payroll/attendance-sheet', body)).data;
export const getAttendanceSheet = async (params) => (await api.get('/payroll/attendance-sheet', { params, skipCache: true })).data;
export const deleteAttendanceSheet = async (params) => (await api.delete('/payroll/attendance-sheet', { params })).data;

// Head / Manager / TL: watch another trainer's live class, or nudge a late trainer
export const observeLiveClass = async (sessionId) => (await api.get(`/trainer/live-class/${sessionId}/observe`, { skipCache: true })).data;
export const remindTrainerToStart = async (data) => (await api.post('/trainer/live-class/remind', data)).data;

export const endLiveClass = async (data) => {
  const res = await api.post('/trainer/live-class/end', data);
  notifyDataUpdate('live_class');
  return res.data;
};

export const markLiveClassAttendanceSaved = async (sessionId) => {
  const res = await api.put(`/trainer/live-class/${sessionId}/attendance-saved`);
  return res.data;
};

// Student's own attendance while their class is running → { now } (null = no class running)
export const getMyClassAttendance = async () => (await api.get('/student-portal/class-attendance', { skipCache: true })).data;
export const markMyClassAttendance = async (sessionId) => {
  const r = await api.post('/student-portal/class-attendance', { sessionId });
  notifyDataUpdate('trainer_attendance');
  return r.data;
};
// Student joins the live class of their batch (logged for attendance)
// Course Calendar: every batch of the student's course + requests to join another batch's class
export const getCourseCalendar = async (params = {}) => (await api.get('/student-portal/course-calendar', { params, skipCache: true })).data;
export const requestToJoinClass = async (data) => { const r = await api.post('/student-portal/class-requests', data); notifyDataUpdate('class_requests'); return r.data; };
export const cancelClassRequest = async (id) => { const r = await api.delete(`/student-portal/class-requests/${encodeURIComponent(id)}`); notifyDataUpdate('class_requests'); return r.data; };
export const getTrainerClassRequests = async (params = {}) => (await api.get('/trainer/class-requests', { params, skipCache: true })).data;
export const decideClassRequest = async (id, data) => { const r = await api.put(`/trainer/class-requests/${encodeURIComponent(id)}`, data); notifyDataUpdate('class_requests'); return r.data; };
// Cross-trainer mock interviews (simulation interviews)
export const getMockInterviews = async (params = {}) => (await api.get('/mock-interviews', { params, skipCache: true })).data;
export const allocateMockInterview = async (data) => { const r = await api.post('/mock-interviews', data); notifyDataUpdate('mock_interviews'); return r.data; };
export const updateMockInterview = async (id, data) => { const r = await api.put(`/mock-interviews/${encodeURIComponent(id)}`, data); notifyDataUpdate('mock_interviews'); return r.data; };
export const startMockInterview = async (id) => { const r = await api.post(`/mock-interviews/${encodeURIComponent(id)}/start`); notifyDataUpdate('mock_interviews'); return r.data; };
export const joinMockInterviewStaff = async (id) => (await api.get(`/mock-interviews/${encodeURIComponent(id)}/join`, { skipCache: true })).data;
export const evaluateMockInterview = async (id, data) => { const r = await api.post(`/mock-interviews/${encodeURIComponent(id)}/evaluate`, data); notifyDataUpdate('mock_interviews'); notifyDataUpdate('students'); return r.data; };
export const getMyMockInterviews = async () => (await api.get('/student-portal/mock-interviews', { skipCache: true })).data;
export const joinMyMockInterview = async (id) => (await api.post(`/student-portal/mock-interviews/${encodeURIComponent(id)}/join`)).data;
export const joinStudentLiveClass = async (data = {}) => {
  const payload = typeof data === 'object' && data !== null ? data : {};
  const res = await api.post('/student-portal/live-class/join', payload);
  return res.data;
};

// Periodic heartbeat while in live class (tracks online duration for 1 hr 45 min Present rule)
export const sendLiveClassHeartbeat = async (data = {}) => {
  const payload = typeof data === 'object' && data !== null ? data : {};
  const res = await api.post('/student-portal/live-class/heartbeat', payload);
  return res.data;
};

// ============================================
// CROSS-DASHBOARD CONNECTIONS (HR ⇄ Trainer ⇄ Student ⇄ CCCP)
// ============================================

// Student support tickets (Escalation rows raised from the Student Portal)
export const getStudentTickets = async (params = {}) => {
  const res = await api.get('/leadership/escalations', { params: { studentsOnly: 1, ...params } });
  return res.data;
};

export const respondStudentTicket = async (id, { action, response }) => {
  const res = await api.patch(`/leadership/escalations/${id}/status`, { action, response });
  notifyDataUpdate('escalations');
  return res.data;
};

// Trainer leave / unavailable days
export const addTrainerLeave = async (trainerId, data) => {
  const res = await api.post(`/trainer/settings/${encodeURIComponent(trainerId)}/leaves`, data);
  notifyDataUpdate('trainers');
  return res.data;
};

// Leave approvals by the trainer's TL / Manager / Department Head
export const getTrainerLeaveRequests = async () => {
  const res = await api.get('/trainer/leave-requests');
  return res.data;
};

// HR: batch, trainer and class attendance of their admitted students ({ studentId: status })
export const getStudentsClassStatus = async (studentIds = []) => {
  if (!studentIds.length) return {};
  const res = await api.post('/hr/students/class-status', { studentIds });
  return res.data || {};
};

// Trainer attendance & leave — same desk as HR attendance (Head / Manager / TL / trainers' team view)
export const getTrainerTeamAttendance = async (params = {}) => {
  const res = await api.get('/trainer/team-attendance', { params });
  return res.data;
};
// One month per trainer from real logins → { month, isCurrent, rows: [{ present, absent, leave, weekOff, attendancePct, … }] }
export const getTrainerAttendanceSummary = async (month) => (await api.get('/trainer/attendance-summary', { params: { month }, skipCache: true })).data;
export const updateTrainerStaffLeave = async (payload) => {
  const res = await api.post('/trainer/staff-leave', payload);
  notifyDataUpdate('attendance');
  notifyDataUpdate('team');
  return res.data;
};

export const decideTrainerLeave = async (trainerId, leaveId, action, note = '') => {
  const res = await api.patch(`/trainer/settings/${encodeURIComponent(trainerId)}/leaves/${leaveId}/decision`, { action, note });
  notifyDataUpdate('trainers');
  return res.data;
};

// Trainer Manager / Team Lead leave — decided by the Department Head of Training
export const getLeaderLeaves = async (params = {}) => {
  const res = await api.get('/trainer/leader-leaves', { params });
  return res.data;
};

export const applyLeaderLeave = async (data) => {
  const res = await api.post('/trainer/leader-leaves', data);
  notifyDataUpdate('leader_leaves');
  return res.data;
};

export const decideLeaderLeave = async (id, action, note = '') => {
  const res = await api.patch(`/trainer/leader-leaves/${id}/decision`, { action, note });
  notifyDataUpdate('leader_leaves');
  return res.data;
};

export const deleteTrainerLeave = async (trainerId, leaveId) => {
  const res = await api.delete(`/trainer/settings/${encodeURIComponent(trainerId)}/leaves/${leaveId}`);
  notifyDataUpdate('trainers');
  return res.data;
};

// Student feedback on classes / trainer
export const submitStudentFeedback = async (studentId, data) => {
  const res = await api.post(`/student-portal/${encodeURIComponent(studentId)}/feedback`, data);
  notifyDataUpdate('feedback');
  return res.data;
};

export const getFeedbackSummary = async (params) => {
  const res = await api.get('/feedback/summary', { params });
  return res.data;
};

// One timeline per student (HR profile)
export const getStudentTimeline = async (id) => {
  const res = await api.get(`/students/${encodeURIComponent(id)}/timeline`);
  return res.data;
};

// Training staff (Trainer, TL, Manager, Head): logout closes today's attendance.
// Reads the token *now* (before the caller clears the session) and uses a
// keepalive request so it still goes out while the page is changing.
export const recordTrainingLogout = () => {
  try {
    const raw = sessionStorage.getItem('thoughtflows_user') || localStorage.getItem('thoughtflows_user');
    const u = JSON.parse(raw || 'null');
    const token = u?.token || '';
    if (!token || !(u?.department === 'training' || u?.trainerRole || u?.trainerId)) return Promise.resolve(null);
    return fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}'
    })
      .then((r) => r.json().catch(() => null))
      .catch(() => null)
      .finally(() => notifyDataUpdate('attendance'));
  } catch (_) {
    return Promise.resolve(null);
  }
};

// Login / logout attendance of training staff (scoped by role on the server)
export const getStaffAttendance = async (params = {}) => {
  const res = await api.get('/trainer/staff-attendance', { params });
  return res.data;
};

// Self attendance (clock-in / break / end of day) for staff dashboards
export const getMyAttendance = async (branchName) => {
  const res = await api.get('/attendance/me', { params: branchName ? { branchName } : {} });
  return res.data;
};

export const setMyAttendance = async (action, branchName, location) => {
  const res = await api.post('/attendance/me', { 
    action, 
    ...(branchName ? { branchName } : {}),
    ...(location ? { location, address: location.address } : {})
  });
  notifyDataUpdate('attendance');
  return res.data;
};

// Breaks: action 'break' { breakType, plannedMins } · 'resume' · 'break_backdate' { from, breakType }
export const myBreakAction = async (action, branchName, extra = {}) => {
  const res = await api.post('/attendance/me', { action, ...(branchName ? { branchName } : {}), ...extra }, { attendanceOnly: true });
  notifyDataUpdate('attendance', { keepCache: true });
  return res.data;
};

export const startMyWork = async (branchName, location) => {
  const res = await api.post('/attendance/me', { 
    action: 'start_work', 
    ...(branchName ? { branchName } : {}),
    ...(location ? { location, address: location.address } : {})
  });
  notifyDataUpdate('attendance');
  return res.data;
};

export const closeMyWork = async (branchName, location) => {
  const res = await api.post('/attendance/me', { 
    action: 'close_work', 
    ...(branchName ? { branchName } : {}),
    ...(location ? { location, address: location.address } : {})
  });
  notifyDataUpdate('attendance');
  return res.data;
};

export const updateMyAttendanceLocation = async (location) => {
  const res = await api.post('/attendance/me', { 
    action: 'update_location', 
    location, 
    address: location?.address 
  });
  notifyDataUpdate('attendance');
  return res.data;
};

// HR LMS (lesson progress, graded assessments, certification)
export const getLmsProgress = async (params) => {
  const res = await api.get('/hr/lms/progress', { params });
  return res.data;
};
export const markLmsItem = async (moduleKey, itemId, done = true) => {
  const res = await api.put('/hr/lms/progress/item', { moduleKey, itemId, done });
  return res.data;
};
export const getLmsAssessment = async (moduleKey) => {
  const res = await api.get(`/hr/lms/assessment/${encodeURIComponent(moduleKey)}`);
  return res.data;
};
export const submitLmsAssessment = async (moduleKey, answers) => {
  const res = await api.post(`/hr/lms/assessment/${encodeURIComponent(moduleKey)}`, { answers });
  notifyDataUpdate('lms');
  return res.data;
};
export const getLmsCertifications = async () => {
  const res = await api.get('/hr/lms/certifications');
  return res.data;
};

// Counsellor call log (server-side daily call count)
export const logCall = async (data) => {
  const res = await api.post('/calls/log', data);
  notifyDataUpdate('calls');
  return res.data;
};
export const getTodayCallLog = async (params) => {
  const res = await api.get('/calls/log', { params });
  return res.data;
};

// ---- Learning features: syllabus, announcements, online tests, recordings, doubt follow-ups ----
// Course syllabus (the master module list) is Head-of-Trainer-managed only — see
// getCourseSyllabus/saveCourseSyllabus below. getBatchSyllabus/saveBatchSyllabus
// only read/write a batch's progress (done/undone) against that master list.
export const getBatchSyllabus = async (batch, course) => {
  const res = await api.get('/training/syllabus', { params: { batch, course } });
  return res.data;
};
// Module handover: hand remaining modules of a batch to another trainer (any branch)
export const assignSyllabusModules = async (data) => {
  const res = await api.post('/training/syllabus/assign', data);
  notifyDataUpdate('syllabus');
  return res.data;
};
// Batch stages: Anatomy trainer → CPT trainer (the whole batch moves to the next trainer)
export const getBatchStages = async (batch) => (await api.get('/training/batch-stages', { params: { batch } })).data;
export const getMyBatchStages = async () => (await api.get('/training/batch-stages/mine')).data;
const batchStageWrite = async (method, path, data) => {
  const res = await api[method](path, data);
  ['batches', 'students', 'syllabus', 'notifications'].forEach((t) => notifyDataUpdate(t));
  return res.data;
};
export const saveBatchStages = (id, stages) => batchStageWrite('put', `/batches/${encodeURIComponent(id)}/stages`, { stages });
export const handOverBatchStage = (id, data) => batchStageWrite('post', `/batches/${encodeURIComponent(id)}/stages/handover`, data);
export const undoBatchStage = (id, data) => batchStageWrite('post', `/batches/${encodeURIComponent(id)}/stages/undo`, data);
export const getSyllabusHandoverOverview = async () => (await api.get('/training/syllabus/handover-overview')).data;
export const getMyModuleAssignments = async () => (await api.get('/training/module-assignments/mine')).data;
export const saveBatchSyllabus = async (data) => {
  const res = await api.put('/training/syllabus', data);
  notifyDataUpdate('syllabus');
  return res.data;
};
export const completeBatchTopics = async (data) => {
  const res = await api.post('/training/syllabus/complete-topics', data);
  notifyDataUpdate('syllabus');
  return res.data;
};
export const getCourseSyllabus = async (course) => {
  const res = await api.get('/training/course-syllabus', { params: { course } });
  return res.data;
};
export const getAllCourseSyllabi = async (params = {}) => {
  const res = await api.get('/training/course-syllabus/all', { params });
  return res.data;
};
export const saveCourseSyllabus = async (data) => {
  const res = await api.put('/training/course-syllabus', data);
  notifyDataUpdate('syllabus');
  return res.data;
};
// Which trainers may see a course syllabus (Head of Training / Trainer Managers)
export const getSyllabusAllocation = async (course) => (await api.get('/training/course-syllabus/allocation', { params: { course }, skipCache: true })).data;
export const saveSyllabusAllocation = async (data) => { const r = await api.put('/training/course-syllabus/allocation', data); notifyDataUpdate('syllabus'); return r.data; };
export const allocateCurrentSyllabi = async () => { const r = await api.post('/training/course-syllabus/allocate-current', {}, { timeout: 120000 }); notifyDataUpdate('syllabus'); return r.data; };
// Publish the course syllabus draft → applied to every batch & student of the course
export const publishCourseSyllabus = async (data) => {
  const res = await api.post('/training/course-syllabus/publish', data);
  notifyDataUpdate('syllabus');
  return res.data;
};
// Course Master: one session list for several courses, sent to their syllabus drafts
export const getSyllabusMasters = async () => (await api.get('/training/syllabus-master', { skipCache: true })).data;
export const saveSyllabusMaster = async (data) => (await api.put('/training/syllabus-master', data)).data;
export const sendSyllabusMaster = async (id) => { const r = await api.post(`/training/syllabus-master/${id}/send`, {}); notifyDataUpdate('syllabus'); return r.data; };
export const deleteSyllabusMaster = async (id) => (await api.delete(`/training/syllabus-master/${id}`)).data;
export const getBatchAnnouncements = async (params) => {
  const res = await api.get('/training/announcements', { params });
  return res.data;
};
export const createBatchAnnouncement = async (data) => {
  const res = await api.post('/training/announcements', data);
  notifyDataUpdate('announcements');
  return res.data;
};
export const deleteBatchAnnouncement = async (id) => {
  const res = await api.delete(`/training/announcements/${id}`);
  notifyDataUpdate('announcements');
  return res.data;
};
export const saveTestQuestions = async (id, data) => {
  const res = await api.put(`/trainer/assessments/${id}/questions`, data);
  notifyDataUpdate('assessments');
  return res.data;
};
export const getTestAttempts = async (id) => {
  const res = await api.get(`/trainer/assessments/${id}/attempts`);
  return res.data;
};
export const getLiveClassHistory = async (params) => {
  const res = await api.get('/trainer/live-class/history', { params });
  return res.data;
};
export const saveLiveClassRemarks = async (id, data) => {
  const res = await api.put(`/trainer/live-class/${id}/remarks`, data);
  notifyDataUpdate('live_class');
  return res.data;
};
export const saveLiveClassRecording = async (id, url) => {
  const res = await api.post(`/trainer/live-class/${id}/recording`, { url });
  notifyDataUpdate('live_class');
  return res.data;
};
export const getStudentTest = async (id) => {
  const res = await api.get(`/student-portal/tests/${id}`);
  return res.data;
};
export const startStudentTest = async (id) => {
  const res = await api.post(`/student-portal/tests/${id}/start`);
  return res.data;
};
export const saveStudentTestAnswers = async (id, answers) => {
  const res = await api.post(`/student-portal/tests/${id}/save`, { answers });
  return res.data;
};
export const submitStudentTest = async (id, answers) => {
  const res = await api.post(`/student-portal/tests/${id}/submit`, { answers });
  notifyDataUpdate('assessments');
  return res.data;
};
// ---- Test Series (Head of Trainer manages; students take from the portal) ----
export const getTestSeriesList = async () => (await api.get('/test-series')).data;
// Test Packages: tests bundled together; students get tests only through a package they are enrolled in
export const getTestPackages = async () => (await api.get('/test-packages')).data;
// HR registration form: AI reads a payment screenshot (data URL) → { fields, proofKey, duplicate }
export const readPaymentProofImage = async (image) => (await api.post('/hr/payment-proof/read', { image }, { timeout: 90000 })).data;
export const createTestPackage = async (body) => { const r = await api.post('/test-packages', body); notifyDataUpdate('test_series'); return r.data; };
export const updateTestPackage = async (id, body) => { const r = await api.put(`/test-packages/${encodeURIComponent(id)}`, body); notifyDataUpdate('test_series'); return r.data; };
export const deleteTestPackage = async (id) => { const r = await api.delete(`/test-packages/${encodeURIComponent(id)}`); notifyDataUpdate('test_series'); return r.data; };
export const getTestPackageStudents = async (id) => (await api.get(`/test-packages/${encodeURIComponent(id)}/students`)).data;
export const assignTestPackage = async (id, studentIds, action = 'assign') => { const r = await api.post(`/test-packages/${encodeURIComponent(id)}/assign`, { studentIds, action }); notifyDataUpdate('test_series'); return r.data; };
export const createTestSeries = async (data) => (await api.post('/test-series', data)).data;
export const updateTestSeries = async (id, data) => (await api.put(`/test-series/${encodeURIComponent(id)}`, data)).data;
export const deleteTestSeries = async (id) => (await api.delete(`/test-series/${encodeURIComponent(id)}`)).data;
export const addTestToSeries = async (id, data) => (await api.post(`/test-series/${encodeURIComponent(id)}/tests`, data)).data;
export const removeTestFromSeries = async (id, testId) => (await api.delete(`/test-series/${encodeURIComponent(id)}/tests/${encodeURIComponent(testId)}`)).data;
export const getMyTestSeries = async () => (await api.get('/student-portal/test-series')).data;
export const updateSeriesTest = async (id, testId, data) => (await api.put(`/test-series/${encodeURIComponent(id)}/tests/${encodeURIComponent(testId)}`, data)).data;
export const notifySeriesTest = async (id, testId) => (await api.post(`/test-series/${encodeURIComponent(id)}/tests/${encodeURIComponent(testId)}/notify`)).data;
export const getQuestionBankMeta = async () => (await api.get('/question-bank/meta')).data;
export const getQuestionBank = async (params) => (await api.get('/question-bank', { params })).data;
export const addBankQuestion = async (body) => (await api.post('/question-bank', body)).data; // { question, testId? }
export const bulkUploadQuestions = async (body) => (await api.post('/question-bank/bulk', body, { timeout: 120000 })).data; // { questions, testId?, importBatch }
export const getQuestionImports = async () => (await api.get('/question-bank/imports')).data;
export const undoQuestionImport = async (batch) => (await api.delete(`/question-bank/imports/${encodeURIComponent(batch)}`)).data;
export const updateBankQuestion = async (id, body) => (await api.put(`/question-bank/${encodeURIComponent(id)}`, body)).data; // { question, testId? }
export const deleteBankQuestion = async (id) => (await api.delete(`/question-bank/${encodeURIComponent(id)}`)).data;
export const bankBulkAction = async (body) => (await api.post('/question-bank/bulk-action', body)).data; // { ids, action, testId? }
export const setBankMarking = async (testId, body) => (await api.post(`/question-bank/test/${encodeURIComponent(testId)}/marking`, body)).data;
export const resolveBankQuestion = async (id) => (await api.post(`/question-bank/${encodeURIComponent(id)}/resolve`)).data;
export const getQuestionShareStudents = async (params) => (await api.get('/question-bank/share/students', { params, skipCache: true })).data;
export const shareQuestionBankToStudents = async (body) => {
  const res = await api.post('/question-bank/share', body);
  notifyDataUpdate('notifications');
  return res.data;
};
export const getStudentSharedQuestions = async () => (await api.get('/student/shared-questions', { skipCache: true })).data;
export const reportTestQuestion = async (testId, index, reason) => (await api.post(`/student-portal/tests/${encodeURIComponent(testId)}/report`, { index, reason })).data;

export const getTestLeaderboard = async (id, params) => {
  const res = await api.get(`/student-portal/tests/${id}/leaderboard`, { params });
  return res.data;
};
export const reallocateTestAttempt = async (id, data) => {
  const res = await api.post(`/trainer/assessments/${id}/reallocate`, data);
  notifyDataUpdate('assessments');
  return res.data;
};
export const reallocateStudentTest = async (id, data) => {
  const res = await api.post(`/student-portal/tests/${id}/reallocate`, data);
  notifyDataUpdate('assessments');
  return res.data;
};
export const followUpDoubt = async (id, text) => {
  const res = await api.post(`/student-portal/doubts/${id}/followup`, { text });
  notifyDataUpdate('doubts');
  return res.data;
};
export const resolveDoubt = async (id) => {
  const res = await api.post(`/student-portal/doubts/${id}/resolve`);
  notifyDataUpdate('doubts');
  return res.data;
};

// ==========================================
// UTILIZATION DASHBOARD & HOURLY WORK TRACKER
// ==========================================
export const getTrainerUtilization = async (params = {}) => {
  const res = await api.get('/trainer/utilization', { params });
  return res.data;
};

export const saveTrainerHourlyPlan = async (data) => {
  const res = await api.post('/trainer/utilization/plan', data);
  notifyDataUpdate('trainer_utilization');
  return res.data;
};

export const updateTrainerSlotActual = async (data) => {
  const res = await api.put('/trainer/utilization/actual', data);
  notifyDataUpdate('trainer_utilization');
  return res.data;
};

// TL / Manager / Head: update actual progress for many team members & slots in one call
export const bulkUpdateTrainerSlotActuals = async (data) => {
  const res = await api.put('/trainer/utilization/bulk-actual', data);
  notifyDataUpdate('trainer_utilization');
  return res.data;
};

export const bulkSaveTrainerHourlyPlans = async (data) => {
  const res = await api.post('/trainer/utilization/bulk-plan', data);
  notifyDataUpdate('trainer_utilization');
  return res.data;
};

export const setTrainerLeave = async (data) => {
  const res = await api.post('/trainer/utilization/leave', data);
  notifyDataUpdate('trainer_utilization');
  return res.data;
};

export const getTrainerUtilizationReport = async (params = {}) => {
  const res = await api.get('/trainer/utilization/report', { params });
  return res.data;
};

// ==========================================
// WISEAPP ACADEMY PORTAL (LMS, TESTS, SCHEDULES, ALLOCATIONS)
// ==========================================
export const getWiseAppOverview = async () => (await api.get('/wiseapp/overview')).data;
export const getWiseAppStudents = async (params = {}) => (await api.get('/wiseapp/students', { params })).data;
export const updateWiseAppStudentOnboarding = async (id, data) => {
  const res = await api.put(`/wiseapp/students/${id}/onboarding`, data);
  notifyDataUpdate('students');
  return res.data;
};
export const getWiseAppTeachers = async () => (await api.get('/wiseapp/teachers')).data;
export const getWiseAppSchedules = async (params = {}) => (await api.get('/wiseapp/schedules', { params })).data;
export const createWiseAppSchedule = async (data) => (await api.post('/wiseapp/schedules', data)).data;
export const updateWiseAppSchedule = async (id, data) => (await api.put(`/wiseapp/schedules/${id}`, data)).data;
export const followUpWiseAppSchedule = async (id, data) => (await api.patch(`/wiseapp/schedules/${id}/followup`, data)).data;
export const deleteWiseAppSchedule = async (id) => (await api.delete(`/wiseapp/schedules/${id}`)).data;
export const getWiseAppAllocations = async () => (await api.get('/wiseapp/allocations')).data;
export const assignWiseAppAllocation = async (data) => {
  const res = await api.post('/wiseapp/allocations/assign', data);
  notifyDataUpdate('students');
  return res.data;
};
export const getWiseAppQuestions = async (params = {}) => (await api.get('/wiseapp/questions', { params })).data;
export const createWiseAppQuestion = async (data) => (await api.post('/wiseapp/questions', data)).data;
export const bulkCreateWiseAppQuestions = async (questions) => (await api.post('/wiseapp/questions/bulk', { questions })).data;
export const updateWiseAppQuestion = async (id, data) => (await api.put(`/wiseapp/questions/${id}`, data)).data;
export const deleteWiseAppQuestion = async (id) => (await api.delete(`/wiseapp/questions/${id}`)).data;
export const reportWiseAppQuestion = async (id, data) => (await api.post(`/wiseapp/questions/${id}/report`, data)).data;
export const resolveWiseAppQuestionReport = async (id, data) => (await api.patch(`/wiseapp/questions/${id}/resolve-report`, data)).data;
export const getWiseAppTests = async () => (await api.get('/wiseapp/tests')).data;
export const createWiseAppTest = async (data) => {
  const res = await api.post('/wiseapp/tests', data);
  notifyDataUpdate('assessments');
  return res.data;
};
export const updateWiseAppTest = async (id, data) => {
  const res = await api.put(`/wiseapp/tests/${id}`, data);
  notifyDataUpdate('assessments');
  return res.data;
};
export const deleteWiseAppTest = async (id) => (await api.delete(`/wiseapp/tests/${id}`)).data;
export const getWiseAppVideos = async (params = {}) => (await api.get('/wiseapp/videos', { params })).data;
export const createWiseAppVideo = async (data) => (await api.post('/wiseapp/videos', data)).data;
export const updateWiseAppVideo = async (id, data) => (await api.put(`/wiseapp/videos/${id}`, data)).data;
export const deleteWiseAppVideo = async (id) => (await api.delete(`/wiseapp/videos/${id}`)).data;
export const getWiseAppPackages = async (params = {}) => (await api.get('/wiseapp/packages', { params })).data;
export const createWiseAppPackage = async (data) => (await api.post('/wiseapp/packages', data)).data;
export const updateWiseAppPackage = async (id, data) => (await api.put(`/wiseapp/packages/${id}`, data)).data;
export const deleteWiseAppPackage = async (id) => (await api.delete(`/wiseapp/packages/${id}`)).data;
export const getWiseAppFeedback = async () => (await api.get('/wiseapp/feedback')).data;
export const submitWiseAppFeedback = async (data) => (await api.post('/wiseapp/feedback', data)).data;
export const getWiseAppResources = async () => (await api.get('/wiseapp/resources')).data;
export const getWiseAppAttendance = async () => (await api.get('/wiseapp/attendance')).data;
export const getWiseAppReports = async () => (await api.get('/wiseapp/reports')).data;
export const getWiseAppCatalog = async (params = {}) => (await api.get('/wiseapp/catalog', { params })).data;
export const createWiseAppCatalogItem = async (data) => (await api.post('/wiseapp/catalog', data)).data;
export const updateWiseAppCatalogItem = async (id, data) => (await api.put(`/wiseapp/catalog/${id}`, data)).data;
export const deleteWiseAppCatalogItem = async (id) => (await api.delete(`/wiseapp/catalog/${id}`)).data;
export const getWiseAppCenters = async () => (await api.get('/wiseapp/centers')).data;

// ---------------------------------------------------------------------------
// Trainer 360 — Student Syllabus Map, TF Connect, Revision & Recovery,
// Trainer EOD, My Learning, PPT approval queue
// ---------------------------------------------------------------------------
const t360 = async (method, url, data, entity) => {
  const r = method === 'get'
    ? await api.get(url, { params: data, skipCache: true })
    : method === 'delete' ? await api.delete(url) : await api[method](url, data);
  if (entity) notifyDataUpdate(entity);
  return r.data;
};
const enc = encodeURIComponent;
// Syllabus map
export const getSyllabusMapBatches = (params = {}) => t360('get', '/trainer360/syllabus-map/batches', params);
export const getSyllabusMap = (params = {}) => t360('get', '/trainer360/syllabus-map', params);
export const markSyllabusMap = (data) => t360('post', '/trainer360/syllabus-map/mark', data, 'syllabus_map');
export const getMySyllabusMap = () => t360('get', '/student-portal/syllabus-map');
// TF Connect
export const getConnectGroups = (asStudent = false) => t360('get', asStudent ? '/student-portal/connect/groups' : '/trainer360/connect/groups');
export const getConnectMessages = (group, asStudent = false) => t360('get', asStudent ? '/student-portal/connect/messages' : '/trainer360/connect/messages', { group });
export const postConnectMessage = (data, asStudent = false) => t360('post', asStudent ? '/student-portal/connect/messages' : '/trainer360/connect/messages', data);
export const escalateConnectMessage = (id, note = '', asStudent = false) => t360('put', `${asStudent ? '/student-portal' : '/trainer360'}/connect/messages/${enc(id)}/escalate`, { note });
export const verifyConnectMessage = (id, verified = true) => t360('put', `/trainer360/connect/messages/${enc(id)}/verify`, { verified });
export const deleteConnectMessage = (id) => t360('delete', `/trainer360/connect/messages/${enc(id)}`);
export const createConnectGroup = (data, asStudent) => t360('post', asStudent ? '/student-portal/connect/groups' : '/trainer360/connect/groups', data, 'connect');
export const updateConnectGroup = (id, data) => t360('put', `/trainer360/connect/groups/${enc(id)}`, data, 'connect');
export const getConnectEscalations = () => t360('get', '/trainer360/connect/escalations');
export const reportConnectMessage = (id, reason = '', asStudent = false) => t360('post', `${asStudent ? '/student-portal' : '/trainer360'}/connect/messages/${enc(id)}/report`, { reason });
// Upload a file / voice note to a TF Connect group → attachment for postConnectMessage
export const uploadConnectFile = async (group, file, asStudent = false) => {
  const mimeType = (file.type || 'application/octet-stream').split(';')[0];
  const { uploadUrl, storageKey } = await t360('post', asStudent ? '/student-portal/connect/upload-url' : '/trainer360/connect/upload-url', { group, fileName: file.name || 'file', mimeType, fileSize: file.size });
  const put = await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': mimeType } });
  if (!put.ok) throw new Error('Upload failed — please try again.');
  return { key: storageKey, name: file.name || 'file', mime: mimeType, size: file.size };
};
// Student Portal hub (missing items of the 8 student sections)
export const getStudentToday = () => t360('get', '/student-portal/hub/today', {});
export const getStudentAttendanceHub = (params = {}) => t360('get', '/student-portal/hub/attendance', params);
export const getStudentProgressHub = () => t360('get', '/student-portal/hub/progress', {});
export const getStudentExamsHub = () => t360('get', '/student-portal/hub/exams', {});
export const toggleQuestionBookmark = (assessmentId, qIndex) => t360('post', '/student-portal/hub/bookmarks', { assessmentId, qIndex });
export const getStudentExtraTrainers = () => t360('get', '/student-portal/hub/trainers', {});
export const getRevisionProgrammes = () => t360('get', '/student-portal/hub/revision-programmes', {});
export const registerRevisionProgramme = (id) => t360('post', `/student-portal/hub/revision-programmes/${enc(id)}/register`, {}, 'revision');
export const getStudentCareerHub = () => t360('get', '/student-portal/hub/career', {});
// Student sections 25–27: agreements & policies, notification settings, connected departments
export const getStudentPolicies = () => t360('get', '/student-portal/hub/policies', {});
export const acceptStudentAgreement = (version) => t360('post', '/student-portal/agreements/accept', { version }, 'student-agreement');
export const getAcceptedAgreement = (version) => t360('get', `/student-portal/agreements/${enc(version)}`, {});
export const getStudentNotifyPrefs = () => t360('get', '/student-portal/hub/notify-prefs', {});
export const saveStudentNotifyPrefs = (prefs) => t360('put', '/student-portal/hub/notify-prefs', prefs);
export const getStudentConnected = () => t360('get', '/student-portal/hub/connected', {});
export const getAdminStudentPolicies = () => t360('get', '/admin/student-policies', {});
export const saveAdminStudentPolicies = (policies) => t360('put', '/admin/student-policies', { policies }, 'student-policies');
export const saveAdminStudentAgreement = (agreement) => t360('put', '/admin/student-portal', { agreement }, 'student-policies');
// Revision & Recovery
export const getRevisionSessions = (params = {}) => t360('get', '/trainer360/revision', params);
export const createRevisionSession = (data) => t360('post', '/trainer360/revision', data, 'revision');
export const updateRevisionSession = (id, data) => t360('put', `/trainer360/revision/${enc(id)}`, data, 'revision');
export const getRevisionSuggestions = (params = {}) => t360('get', '/trainer360/revision/suggestions', params);
export const getRecoveryPlans = (params = {}) => t360('get', '/trainer360/recovery', params);
export const createRecoveryPlan = (data) => t360('post', '/trainer360/recovery', data, 'revision');
export const updateRecoveryPlan = (id, data) => t360('put', `/trainer360/recovery/${enc(id)}`, data, 'revision');
export const getMyRevision = () => t360('get', '/student-portal/revision');
// Trainer EOD
export const getTrainerEod = (params = {}) => t360('get', '/trainer360/eod', params);
export const saveTrainerEod = (data) => t360('put', '/trainer360/eod', data, 'trainer_eod');
export const getTrainerEodHistory = (params = {}) => t360('get', '/trainer360/eod/history', params);
export const getTrainerEodTeam = (params = {}) => t360('get', '/trainer360/eod/team', params);
// Operational Waste (Lean Six Sigma) — live detection of the 7 wastes
export const getOperationalWaste = (params = {}) => t360('get', '/trainer/operational-waste', params);
// Six Sigma DMAIC — Define · Measure · Analyse · Improve · Control
export const getDmaic = (params = {}) => t360('get', '/trainer/dmaic', params);
export const saveDmaicObjectives = (data) => t360('put', '/trainer/dmaic/objectives', data, 'dmaic');
// Topic-based allocation — combined classes (one trainer, several batches)
export const getTopicPlanner = (params = {}) => t360('get', '/trainer/topic-allocation/planner', params);
export const createTopicClassPlan = (data) => t360('post', '/trainer/topic-allocation/plans', data, 'topic_class');
export const getMyTopicClasses = (params = {}) => t360('get', '/trainer/topic-classes', params);
export const getTopicClass = (id) => t360('get', `/trainer/topic-classes/${id}`, {});
export const startTopicClass = (id) => t360('post', `/trainer/topic-classes/${id}/start`, {}, 'topic_class');
export const endTopicClass = (id) => t360('post', `/trainer/topic-classes/${id}/end`, {}, 'topic_class');
export const cancelTopicClass = (id, reason = '') => t360('post', `/trainer/topic-classes/${id}/cancel`, { reason }, 'topic_class');
// Training Department — 12 essential modules
export const getTrainingModulesSummary = (params = {}) => t360('get', '/training/modules/summary', params);
export const getTrainerMaster = (params = {}) => t360('get', '/training/trainer-master', params);
export const getStudentMaster = (params = {}) => t360('get', '/training/student-master', params);
export const getBatchAttendance = (params = {}) => t360('get', '/training/batch-attendance', params); // { month, batch? }
export const getStudentParticipation = (params = {}) => t360('get', '/training/student-attendance', params);
export const getMasteryLab = (params = {}) => t360('get', '/training/mastery-lab', params);
export const getAcademicAnalytics = (params = {}) => t360('get', '/training/academic-analytics', params);
export const getDemoRegions = (params = {}) => t360('get', '/training/demo-regions', params);
// National Academic Calendar
// Automatic alerts & decision rules
export const getTrainingAlerts = (params = {}) => t360('get', '/training/alerts', params);
export const getLearningSchedule = (studentId) => t360('get', `/training/alerts/learning-schedule/${encodeURIComponent(studentId)}`, {});
export const sendLearningSchedule = (studentId) => t360('post', `/training/alerts/learning-schedule/${encodeURIComponent(studentId)}`, {}, 'training_alerts');
export const getNationalCalendar = (params = {}) => t360('get', '/training/national-calendar', params);
export const getNationalCoverOptions = (params = {}) => t360('get', '/training/national-calendar/cover-options', params);
export const allocateNationalCover = (data) => t360('post', '/training/national-calendar/allocate', data, 'national_calendar');
export const markTopicAttendanceDone = (id, batch) => t360('put', `/trainer/topic-classes/${id}/attendance-done`, { batch }, 'topic_class');
// My Learning
export const getTrainerLearning = (params = {}) => t360('get', '/trainer360/learning', params);
export const trainerLearningCall = (method, path, data = {}, trainerId = '') =>
  t360(method, `/trainer360/learning${path}${trainerId && method === 'delete' ? `?trainerId=${enc(trainerId)}` : ''}`, trainerId ? { ...data, trainerId } : data, 'learning');
export const getTrainerLearningTeam = () => t360('get', '/trainer360/learning/team');
// PPT approval queue
export const getMaterialApprovals = () => t360('get', '/training/materials-approval');
export const decideMaterialApproval = (id, decision, note = '') => t360('put', `/training/materials/${enc(id)}/approval`, { decision, note }, 'materials');
export const withdrawMaterialSubmission = (id) => t360('delete', `/training/materials/${enc(id)}/submission`, null, 'materials');

// ---------------------------------------------------------------------------
// Trainer 360 (part 2) — requests desk, trainer team, incentive payouts,
// announcements, question approval, subject pods, expert network, policy, documents
// ---------------------------------------------------------------------------
const t360b = async (method, url, data, entity) => {
  const r = method === 'get' ? await api.get(url, { params: data, skipCache: true })
    : method === 'delete' ? await api.delete(url) : await api[method](url, data);
  if (entity) notifyDataUpdate(entity);
  return r.data;
};
const e360 = encodeURIComponent;
export const getTrainerRequests = (params = {}) => t360b('get', '/trainer360/requests', params);
export const createTrainerRequest = (data) => t360b('post', '/trainer360/requests', data, 'trainer_requests');
export const decideTrainerRequest = (id, decision, note = '') => t360b('put', `/trainer360/requests/${e360(id)}`, { decision, note }, 'trainer_requests');
export const getTrainerTeam = (params = {}) => t360b('get', '/trainer360/trainer-team', params);
export const setTrainerTeam = (data) => t360b('put', '/trainer360/trainer-team', data, 'students');
export const getIncentivePayouts = (params = {}) => t360b('get', '/trainer360/incentives', params);
export const generateIncentivePayouts = (data) => t360b('post', '/trainer360/incentives/generate', data, 'incentives');
export const updateIncentivePayout = (id, data) => t360b('put', `/trainer360/incentives/${e360(id)}`, data, 'incentives');
export const getStaffAnnouncements = (params = {}) => t360b('get', '/trainer360/announcements', params);
export const createStaffAnnouncement = (data) => t360b('post', '/trainer360/announcements', data, 'announcements');
export const readStaffAnnouncement = (id) => t360b('put', `/trainer360/announcements/${e360(id)}/read`, {});
export const pinStaffAnnouncement = (id, pinned) => t360b('put', `/trainer360/announcements/${e360(id)}`, { pinned }, 'announcements');
export const deleteStaffAnnouncement = (id) => t360b('delete', `/trainer360/announcements/${e360(id)}`, null, 'announcements');
export const getQuestionSubmissions = (params = {}) => t360b('get', '/trainer360/question-submissions', params);
export const submitQuestion = (data) => t360b('post', '/trainer360/question-submissions', data, 'question_submissions');
export const decideQuestionSubmission = (id, data) => t360b('put', `/trainer360/question-submissions/${e360(id)}`, data, 'question_submissions');
export const getSubjectPods = () => t360b('get', '/trainer360/pods');
export const saveSubjectPod = (id, data) => (id ? t360b('put', `/trainer360/pods/${e360(id)}`, data, 'pods') : t360b('post', '/trainer360/pods', data, 'pods'));
export const getExperts = (params = {}) => t360b('get', '/trainer360/experts', params);
export const createExpert = (data) => t360b('post', '/trainer360/experts', data, 'experts');
export const updateExpert = (id, data) => t360b('put', `/trainer360/experts/${e360(id)}`, data, 'experts');
export const getTrainer360Policy = () => t360b('get', '/trainer360/policy');
export const saveAcademicPolicy = (data) => t360b('put', '/trainer360/policy/academic', data, 'policy');
export const getTrainerDocuments = (params = {}) => t360b('get', '/trainer360/documents', params);
export const reviewTrainerDocument = (id, status, remark = '') => t360b('put', `/trainer360/documents/${e360(id)}/review`, { status, remark }, 'trainer_documents');
export const deleteTrainerDocument = (id) => t360b('delete', `/trainer360/documents/${e360(id)}`, null, 'trainer_documents');
export const trainerDocumentFileUrl = (id) => withAuthToken(`${API_BASE}/trainer360/documents/${e360(id)}/file`);
// Browser → S3 directly (presigned PUT), then the record is saved
export const uploadTrainerDocument = async (file, { docType, title }) => {
  const { uploadUrl, storageKey } = await t360b('post', '/trainer360/documents/upload-url', { docType, mimeType: file.type, fileSize: file.size, fileName: file.name });
  const put = await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
  if (!put.ok) throw new Error(`Upload failed (${put.status})`);
  return t360b('post', '/trainer360/documents', { docType, title, storageKey, fileName: file.name, mimeType: file.type, fileSize: file.size }, 'trainer_documents');
};

// Share with BrandForge — CPC cleared / placed students with photos (server: routes/brandforgeShare.js)
export const getBrandforgeStatus = async (check = false) => (await api.get('/brandforge/status', { params: check ? { check: 1 } : {}, skipCache: true })).data;
export const searchBrandforgeStudents = async (q) => (await api.get('/brandforge/students', { params: { q }, skipCache: true })).data;
export const getBrandforgeShares = async (params = {}) => (await api.get('/brandforge/shares', { params, skipCache: true })).data;
export const createBrandforgeShare = async (body) => (await api.post('/brandforge/shares', body)).data;
export const updateBrandforgeShare = async (id, body) => (await api.put(`/brandforge/shares/${encodeURIComponent(id)}`, body)).data;
export const resendBrandforgeShare = async (id) => (await api.post(`/brandforge/shares/${encodeURIComponent(id)}/resend`)).data;
export const deleteBrandforgeShare = async (id) => (await api.delete(`/brandforge/shares/${encodeURIComponent(id)}`)).data;

// ---- Class cover: trainer on approved leave → their classes go to free trainers ----
export const getLeaveCovers = async (params) => (await api.get('/scheduling/leave-covers', { params })).data; // { classes: [{ date, batch, time, cover, available[] }] }
export const saveLeaveCover = async (body) => (await api.post('/scheduling/leave-covers', body)).data;
export const deleteLeaveCover = async (id) => (await api.delete(`/scheduling/leave-covers/${encodeURIComponent(id)}`)).data;
export const getMyCovers = async () => (await api.get('/trainer/my-covers')).data;

// ---------------------------------------------------------------------------
// Trainer academics — lifecycle & deadlines, training completion, class requests,
// repeated classes, study materials, mock / practice exams, certification,
// session audit, lifetime achievement (server/src/routes/trainerAcademics.js)
// ---------------------------------------------------------------------------
export const getTrainerLifecycle = (params = {}) => t360('get', '/trainer/academics/lifecycle', params);
export const escalateTrainerStudent = (studentId, data = {}) => t360('post', `/trainer/academics/lifecycle/${enc(studentId)}/escalate`, data, 'revision');
export const getTrainingCompletion = (params = {}) => t360('get', '/trainer/academics/completion', params);
export const verifyTrainingCompletion = (studentId, data = {}) => t360('post', `/trainer/academics/completion/${enc(studentId)}/verify`, data, 'students');
export const getAcademicClassRequests = (params = {}) => t360('get', '/trainer/academics/class-requests', params);
export const getRepeatClasses = (params = {}) => t360('get', '/trainer/academics/repeat-classes', params);
export const createRepeatClass = (data) => t360('post', '/trainer/academics/repeat-classes', data, 'revision');
export const updateRepeatClass = (id, data) => t360('put', `/trainer/academics/repeat-classes/${enc(id)}`, data, 'revision');
export const getStudyMaterialsCoverage = (params = {}) => t360('get', '/trainer/academics/study-materials', params);
export const getTrainerExams = (params = {}) => t360('get', '/trainer/academics/exams', params);
export const getCertificationExcellence = (params = {}) => t360('get', '/trainer/academics/certification', params);
export const getSessionAudit = (params = {}) => t360('get', '/trainer/academics/session-audit', params);
export const getLifetimeAchievement = (params = {}) => t360('get', '/trainer/academics/lifetime', params);
export const getAcademicStudents = (params = {}) => t360('get', '/trainer/academics/my-students', params);

// Live room host controls — mute a participant's mic / camera (identity '*' = everyone else)
export const moderateLiveParticipant = async ({ token, identity, what }) => (await api.post('/live/moderate', { token, identity, what })).data;

// Many students, or whole batches, to one trainer. dryRun: only what would happen
export const handoverToTrainer = async (data) => {
  const res = await api.post('/training/bulk-handover', data, { timeout: 180000 });
  if (!data.dryRun) ['students', 'batches', 'notifications'].forEach((t) => notifyDataUpdate(t));
  return res.data;
};

// Bulk trainer allocation upload (Head / Manager / TL) — match sheet rows to HR-admitted students + trainers, then allocate
export const previewBulkTrainerAllocation = async (rows) => {
  const res = await api.post('/training/bulk-allocation/preview', { rows });
  return res.data;
};
// { date, dryRun: true } lists what an upload did; { date, actor, dryRun: false, expected } undoes it
export const undoBulkTrainerAllocation = async (data) => {
  const res = await api.post('/training/bulk-allocation/undo', data);
  if (data.dryRun === false) ['students', 'batches', 'notifications'].forEach((t) => notifyDataUpdate(t));
  return res.data;
};
export const commitBulkTrainerAllocation = async (rows) => {
  const res = await api.post('/training/bulk-allocation/commit', { rows });
  notifyDataUpdate('students');
  notifyDataUpdate('batches');
  notifyDataUpdate('notifications');
  return res.data;
};

// Solution of a question explained aloud → { status: 'ready' | 'working' | 'failed', url, text, error }
export const getSolutionVoice = async (body) => (await api.post('/voice/solution', body)).data;

// ---- Course Builder: Package → Course → Subject → Topic → PDFs, videos, test. A subject is a "module" in the API ----
const cb = async (method, path, data, config = {}) => (await api.request({ method, url: `/course-builder${path}`, data, timeout: 120000, ...(method === 'get' ? { skipCache: true } : {}), ...config })).data;
export const getBuilderCourses = () => cb('get', '/courses');
export const createBuilderCourse = (body) => cb('post', '/courses', body);
export const createCoursesFromPortal = (packageId, codes) => cb('post', '/courses/from-portal', { packageId, codes });
export const saveCoursePackage = (id, body) => (id ? cb('put', `/packages/${id}`, body) : cb('post', '/packages', body));
export const deleteCoursePackage = (id) => cb('delete', `/packages/${id}`);
export const moveCoursesToPackage = (id, ids) => cb('put', `/packages/${id}/courses`, { ids });
export const getBuilderCourse = (id) => cb('get', `/courses/${id}`);
export const importTrainingSyllabus = (id) => cb('post', `/courses/${id}/import`);
export const addBuilderModules = (courseId, name) => cb('post', `/courses/${courseId}/modules`, { name });
export const addBuilderTopics = (moduleId, name) => cb('post', `/modules/${moduleId}/topics`, { name });
// kind: 'courses' | 'modules' | 'topics' | 'tests'
export const updateBuilderItem = (kind, id, body) => cb('put', `/${kind}/${id}`, body);
// A copy with everything inside. to = package (course) · course (subject) · subject (topic)
export const duplicateBuilderItem = (kind, id, body) => cb('post', `/${kind}/${id}/duplicate`, body, { timeout: 300000 });
export const deleteBuilderItem = (kind, id, confirm = false) => cb('delete', `/${kind}/${id}`, undefined, confirm ? { params: { confirm: 1 } } : {});
export const orderBuilderItems = (kind, parentId, ids) => cb('put', `/${kind}/${parentId}/order`, { ids });
export const getBuilderTest = (id) => cb('get', `/tests/${id}`);
export const addBuilderQuestion = (testId, q) => cb('post', `/tests/${testId}/questions`, q);
export const updateBuilderQuestion = (id, q) => cb('put', `/questions/${id}`, q);
export const deleteBuilderQuestions = (testId, ids) => cb('post', `/tests/${testId}/questions/delete`, { ids });
export const bulkAddBuilderQuestions = (testId, questions) => cb('post', `/tests/${testId}/questions/bulk`, { questions });
export const getCourseBankCounts = (courseId) => cb('get', `/courses/${courseId}/bank`);
export const getBuilderBankTopics = () => cb('get', '/bank-topics');
export const copyBankQuestions = (testId, from) => cb('post', `/tests/${testId}/questions/from-bank`, from); // { topic, count } | { ids } | { importBatch }
export const getBuilderStudents = (courseId, params) => cb('get', `/courses/${courseId}/students`, undefined, { params });
export const setBuilderStudents = (courseId, body) => cb('post', `/courses/${courseId}/students`, body);
// PDFs and videos of a topic. kind: 'pdf' | 'video'
export const getTopicContents = (topicId) => cb('get', `/topics/${topicId}/contents`);
export const topicUploadLink = (topicId, body) => cb('post', `/topics/${topicId}/contents/upload`, body);
export const addTopicContent = (topicId, body) => cb('post', `/topics/${topicId}/contents`, body);
export const orderTopicContents = (topicId, kind, ids) => cb('put', `/topics/${topicId}/contents/order`, { kind, ids });
export const updateTopicContent = (id, body) => cb('put', `/contents/${id}`, body);
export const deleteTopicContent = (id) => cb('delete', `/contents/${id}`);
export const openTopicContent = (id) => cb('get', `/contents/${id}/open`);
export const getContentLibrary = (kind, q) => cb('get', '/library', undefined, { params: { kind, q } });
export const getCourseReports = (params) => cb('get', '/reports', undefined, { params });
export const getCourseTopicReport = (courseId, params) => cb('get', `/courses/${courseId}/topic-report`, undefined, { params });
export const getCourseStudent = (courseId, studentId) => cb('get', `/courses/${courseId}/students/${encodeURIComponent(studentId)}`);
export const getStaffAttempt = (id) => cb('get', `/attempts/${id}`);
// ---- My Courses (Student Portal) ----
export const getMyCourses = async () => (await api.get('/student-portal/my-courses', { skipCache: true })).data;
export const getMyCourse = async (id) => (await api.get(`/student-portal/my-courses/${id}`, { skipCache: true })).data;
export const openMyContent = async (id) => (await api.get(`/student-portal/topic-contents/${id}`, { skipCache: true })).data;
export const saveContentProgress = async (id, body) => (await api.post(`/student-portal/topic-contents/${id}/progress`, body)).data;
export const startTopicTest = async (testId) => (await api.post(`/student-portal/topic-tests/${testId}/start`)).data;
export const getTopicAttempt = async (id) => (await api.get(`/student-portal/topic-attempts/${id}`, { skipCache: true })).data;
export const saveTopicAnswers = async (id, answers) => (await api.post(`/student-portal/topic-attempts/${id}/save`, { answers })).data;
export const submitTopicTest = async (id, answers) => (await api.post(`/student-portal/topic-attempts/${id}/submit`, { answers })).data;
