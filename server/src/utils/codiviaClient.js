// Server-to-server client for the Codivia API (live chart coding practice).
// Env: CODIVIA_API_URL  e.g. https://<codivia-backend>.onrender.com/api/v1
//      CODIVIA_API_KEY  same value as INTEGRATION_API_KEY on the Codivia backend
// Students are linked by their ThoughtFlows Student _id (externalId on Codivia).

export const CODIVIA_GATE = { charts: 50, accuracy: 90 }; // live client charts unlock rule

export const codiviaConfigured = () => Boolean(process.env.CODIVIA_API_URL && process.env.CODIVIA_API_KEY);

export class CodiviaError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

async function call(method, path, body) {
  if (!codiviaConfigured()) throw new CodiviaError('Codivia is not connected yet (CODIVIA_API_URL / CODIVIA_API_KEY).', 503);
  const base = String(process.env.CODIVIA_API_URL).replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000); // Render may need a cold start
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.CODIVIA_API_KEY },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new CodiviaError(data.message || `Codivia error (${res.status})`, res.status === 404 ? 404 : res.status === 400 ? 400 : 502);
    return data;
  } catch (e) {
    if (e instanceof CodiviaError) throw e;
    throw new CodiviaError(e.name === 'AbortError' ? 'Codivia did not respond in time. Please retry.' : 'Could not reach Codivia. Please retry.');
  } finally {
    clearTimeout(timer);
  }
}

export const externalIdOf = (st) => String(st._id);

const linkCache = new Map(); // externalId → time linked (skip re-linking on every click)
export async function linkStudent(st, { loginEmail = '', force = false } = {}) {
  const externalId = externalIdOf(st);
  const at = linkCache.get(externalId);
  if (!force && at && Date.now() - at < 6 * 3600 * 1000) return { externalId };
  const emailOf = (v) => (/^\S+@\S+\.\S+$/.test(String(v || '').trim()) ? String(v).trim() : '');
  const out = await call('POST', '/integration/students/link', {
    externalId,
    name: String(st.name || '').slice(0, 100),
    email: emailOf(loginEmail) || emailOf(st.email), // the email the student signs in to the portal with
    phone: String(st.phone || '').replace(/[^\d+]/g, '').slice(0, 20)
  });
  linkCache.set(externalId, Date.now());
  return out;
}

// Codivia website opened inside the Student Portal (iframe). CODIVIA_APP_URL overrides it.
export const codiviaAppUrl = () => String(process.env.CODIVIA_APP_URL || 'https://rebuild.d1xc3mg7u5szci.amplifyapp.com').replace(/\/+$/, '');

// Portal login = Codivia login. Called after a successful student portal sign-in; never throws.
export async function syncStudentLogin(st, loginEmail, password) {
  if (!codiviaConfigured() || !st || !password) return;
  try {
    const { externalId } = await linkStudent(st, { loginEmail, force: true });
    await call('POST', `/integration/students/${encodeURIComponent(externalId)}/sync-password`, { password: String(password) });
  } catch (e) {
    console.warn('Codivia login sync failed:', e.message);
  }
}

export const setStudentPassword = (externalId, password) => call('PUT', `/integration/students/${encodeURIComponent(externalId)}/password`, { password });

export const createSsoTicket = (externalId) => call('POST', `/integration/students/${encodeURIComponent(externalId)}/sso-ticket`);
export const getStudentProgress = (externalId) => call('GET', `/integration/students/${encodeURIComponent(externalId)}/progress`);
export const getBatchProgress = (ids) => call('POST', '/integration/students/progress', { ids });
export const getAllocations = (externalId) => call('GET', `/integration/students/${encodeURIComponent(externalId)}/allocations`);
export const setAllocations = (externalId, depts) => call('PUT', `/integration/students/${encodeURIComponent(externalId)}/allocations`, { depts });

// 50 charts completed at an average of 90% or more (plus certification + NDA, checked by the caller).
export function gateOf(summary) {
  const worked = Number(summary?.totalWorked) || 0;
  const avg = Number(summary?.overallAvg) || 0;
  return { charts: CODIVIA_GATE.charts, accuracy: CODIVIA_GATE.accuracy, worked, avg, chartsOk: worked >= CODIVIA_GATE.charts, accuracyOk: worked > 0 && avg >= CODIVIA_GATE.accuracy };
}
