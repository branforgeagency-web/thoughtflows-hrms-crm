// One place that sends every email: student logins, demo links, fee reminders.
//
//   EmailJS  EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY
//            Sent from here, never from the browser: the emails hold student passwords.
//            Mail leaves from the account connected in EmailJS → Email Services.
//            One template serves all mails: {{to_email}} {{to_name}} {{subject}} {{{html}}}
//   Brevo    BREVO_API_KEY, BREVO_SENDER_EMAIL — used only when no EMAILJS_ setting is filled in
const EMAILJS_KEYS = ['EMAILJS_SERVICE_ID', 'EMAILJS_TEMPLATE_ID', 'EMAILJS_PUBLIC_KEY', 'EMAILJS_PRIVATE_KEY'];
const TIMEOUT_MS = 10000;
const EMAILJS_GAP_MS = 1100; // EmailJS takes one request a second

const val = (k) => String(process.env[k] || '').trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// → { provider, configured, sender, setup }. setup = what is still missing, in words.
export function mailInfo() {
  const missing = EMAILJS_KEYS.filter((k) => !val(k));
  // Half-filled EmailJS settings must not quietly send from the old Brevo address
  if (missing.length < EMAILJS_KEYS.length) {
    return { provider: 'EmailJS', configured: !missing.length, sender: '', setup: missing.length ? `Add ${missing.join(', ')} to the server settings.` : '' };
  }
  const brevo = Boolean(val('BREVO_API_KEY') && val('BREVO_SENDER_EMAIL'));
  return { provider: brevo ? 'Brevo' : '', configured: brevo, sender: val('BREVO_SENDER_EMAIL'), setup: brevo ? '' : `Add ${EMAILJS_KEYS.join(', ')} to the server settings.` };
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// EmailJS calls go one after another, a little over a second apart
let nextAt = 0;
async function emailJsTurn() {
  const at = Math.max(Date.now(), nextAt);
  nextAt = at + EMAILJS_GAP_MS;
  if (at > Date.now()) await wait(at - Date.now());
}

async function viaEmailJs({ to, name, subject, text, html }, retry = true) {
  await emailJsTurn();
  const r = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      service_id: val('EMAILJS_SERVICE_ID'), template_id: val('EMAILJS_TEMPLATE_ID'),
      user_id: val('EMAILJS_PUBLIC_KEY'), accessToken: val('EMAILJS_PRIVATE_KEY'),
      template_params: { to_email: to, to_name: name, subject, text, html: html || `<p>${esc(text).replace(/\n/g, '<br>')}</p>` }
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (r.ok) return { sent: true };
  if (r.status === 429 && retry) { await wait(1500); return viaEmailJs({ to, name, subject, text, html }, false); }
  const reason = (await r.text().catch(() => '')).trim().slice(0, 200) || `EmailJS error ${r.status}`;
  // 422 = this one address is wrong, 5xx = passing trouble. Anything else (keys, template,
  // monthly limit, disconnected mailbox) would fail for every student. An empty recipient
  // means "To Email" in the template is not {{to_email}}.
  return { sent: false, reason, stop: (r.status !== 422 && r.status < 500) || /empty/i.test(reason) };
}

async function viaBrevo({ to, name, subject, text, html }) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': val('BREVO_API_KEY'), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: val('BREVO_SENDER_EMAIL'), name: val('BREVO_SENDER_NAME') || 'ThoughtFlows Academy' },
      to: [{ email: to, ...(name ? { name } : {}) }], subject, textContent: text, ...(html ? { htmlContent: html } : {})
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok) return { sent: true, messageId: d.messageId };
  return { sent: false, reason: d.message || `email service error ${r.status}`, stop: [401, 402, 403, 429].includes(r.status) || /credit|quota|limit|sender/i.test(`${d.code || ''} ${d.message || ''}`) };
}

// → { sent: true } or { sent: false, reason, stop }. Never throws. stop = the email
// account itself has a problem, so sending more now would fail too.
export async function sendMail({ to, name = '', subject, text, html = '' }) {
  const info = mailInfo();
  if (!info.configured) return { sent: false, reason: `email is not set up on the server. ${info.setup}`, stop: true };
  try {
    const out = await (info.provider === 'EmailJS' ? viaEmailJs : viaBrevo)({ to, name, subject, text, html });
    if (!out.sent) console.warn(`[mail] ${info.provider}: ${out.reason}`);
    return out;
  } catch (e) {
    console.warn('[mail]', e.message);
    return { sent: false, reason: 'email service did not respond' };
  }
}
