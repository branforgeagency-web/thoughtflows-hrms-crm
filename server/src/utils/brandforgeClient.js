// Server-to-server client for the BrandForge HRMS (marketing agency): CPC cleared and placed
// students, with photos, that trainers / CCCP share from their dashboards.
// Env: BRANDFORGE_API_URL  e.g. https://<brandforge-backend>/api/v1
//      BRANDFORGE_API_KEY  same value as TF_INTEGRATION_API_KEY on the BrandForge backend
// Stories are keyed by the BrandforgeShare _id here (externalId on BrandForge).

export const brandforgeConfigured = () => Boolean(process.env.BRANDFORGE_API_URL && process.env.BRANDFORGE_API_KEY);

export class BrandforgeError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

async function call(method, path, body) {
  if (!brandforgeConfigured()) throw new BrandforgeError('BrandForge is not connected yet (BRANDFORGE_API_URL / BRANDFORGE_API_KEY).', 503);
  const base = String(process.env.BRANDFORGE_API_URL).replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000); // the BrandForge server may need a cold start
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.BRANDFORGE_API_KEY },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(data.details) && data.details.length ? ` (${data.details.map((d) => d.message).join('; ')})` : '';
      // No JSON message = the address is not the BrandForge backend (e.g. the BrandForge website)
      const fallback = res.status === 404
        ? `BrandForge backend not found at ${base} (404) — BRANDFORGE_API_URL must be the BrandForge backend address ending in /api/v1`
        : `BrandForge error (${res.status})`;
      throw new BrandforgeError(`${data.message || data.error || fallback}${detail}`, res.status >= 500 ? 502 : res.status);
    }
    return data;
  } catch (e) {
    if (e instanceof BrandforgeError) throw e;
    throw new BrandforgeError(e.name === 'AbortError' ? 'BrandForge did not respond in time.' : 'Could not reach BrandForge.');
  } finally {
    clearTimeout(timer);
  }
}

const TEXT_FIELDS = ['kind', 'name', 'studentCode', 'course', 'branch', 'trainerName', 'credential', 'clearedOn', 'score', 'company', 'jobRole', 'package', 'placedOn', 'location', 'note'];

// Create / update the story on BrandForge. photo / thumb: data URLs (left out = keep BrandForge's copy).
export function pushStory(share, { photo = '', thumb = '' } = {}) {
  const body = {};
  TEXT_FIELDS.forEach((k) => { body[k] = String(share[k] ?? '').slice(0, k === 'note' ? 1000 : 120); });
  body.score = body.score.slice(0, 20);
  body.sharedByName = String(share.sharedBy?.name || '').slice(0, 120);
  body.sharedByTeam = String(share.sharedBy?.team || '').slice(0, 40);
  body.sharedAt = new Date(share.createdAt || Date.now()).toISOString();
  if (photo) { body.photo = photo; body.thumb = thumb || photo; }
  return call('PUT', `/integrations/thoughtflows/stories/${encodeURIComponent(String(share._id))}`, body);
}

export const withdrawStory = (id) => call('DELETE', `/integrations/thoughtflows/stories/${encodeURIComponent(String(id))}`);
export const pingBrandforge = () => call('GET', '/integrations/thoughtflows/ping');

// Enquiries & admissions by source, counts only (utils/sourceStats.js)
export const getSourceStatsState = () => call('GET', '/integrations/thoughtflows/source-stats');
export const pushSourceStatsMonth = (month, body) => call('PUT', `/integrations/thoughtflows/source-stats/${month}`, body);
export const finishSourceStats = (months) => call('POST', '/integrations/thoughtflows/source-stats/done', { months });
