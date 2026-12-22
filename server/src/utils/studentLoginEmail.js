// Student Portal login email, sent right after registration / admission:
// dashboard link + email (login ID) + password. Uses Brevo (BREVO_API_KEY,
// BREVO_SENDER_EMAIL), like the demo link and fee reminder emails.
// Never throws: a mail problem must not undo a saved registration.
const DEFAULT_PORTAL_URL = 'https://main.d16vhnu5amcbsu.amplifyapp.com';
const TIMEOUT_MS = 8000;

// Only from the server's own settings. The registration form is public, so the
// request's Origin header must never decide the link in a password email.
export function studentPortalUrl(env = process.env) {
  const urls = [env.STUDENT_PORTAL_URL, env.PUBLIC_APP_URL, ...String(env.CLIENT_URL || '').split(',')]
    .map((u) => String(u || '').trim().replace(/\/+$/, ''));
  return urls.find((u) => /^https:\/\//i.test(u) && !/localhost|127\.0\.0\.1/i.test(u)) || DEFAULT_PORTAL_URL;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The name / course are typed on a public form: plain words only, no links
const plain = (v, max) => String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/https?:\/\/\S*|www\.\S*/gi, '').trim().slice(0, max);

export function buildStudentLoginEmail({ name, email, password = '', studentId = '', course = '', portalUrl = studentPortalUrl() }) {
  const who = plain(name, 60) || 'Student';
  const what = plain(course, 100);
  const row = (k, v) => `<tr><td style="padding:6px 12px 6px 0;color:#475569">${k}</td><td style="padding:6px 0;font-weight:bold">${v}</td></tr>`;
  const passText = password || 'Your existing Student Portal password';
  return {
    subject: 'Your ThoughtFlows Student Portal login',
    textContent: [
      `Hi ${who},`, '',
      `Your registration${what ? ` for ${what}` : ''} is received.${studentId ? ` Student ID: ${studentId}` : ''}`, '',
      'Your Student Portal login:', `Dashboard: ${portalUrl}`, `Email: ${email}`, `Password: ${passText}`, '',
      'Open the link, choose the student login and sign in with these details. Do not share your password with anyone.',
      'If you did not register with ThoughtFlows, please ignore this email.', '', 'ThoughtFlows Medical Coding Academy'
    ].join('\n'),
    htmlContent: `<div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;color:#0f172a;font-size:15px;line-height:1.5">
<h2 style="color:#00695c;font-size:20px">Welcome to ThoughtFlows</h2>
<p>Hi ${esc(who)},</p>
<p>Your registration${what ? ` for <b>${esc(what)}</b>` : ''} is received. Here is your Student Portal login.</p>
<table style="border-collapse:collapse;font-size:15px">${studentId ? row('Student ID', esc(studentId)) : ''}${row('Email', esc(email))}${row('Password', password ? `<span style="font-family:monospace;font-size:17px">${esc(password)}</span>` : esc(passText))}</table>
<p style="margin:22px 0"><a href="${esc(portalUrl)}" style="background:#00897b;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Open Student Dashboard</a></p>
<p style="font-size:13px;color:#475569">Or copy this link: ${esc(portalUrl)}<br>Choose the student login and sign in with these details. Do not share your password with anyone.</p>
<p style="font-size:13px;color:#475569">If you did not register with ThoughtFlows, please ignore this email.</p>
</div>`
  };
}

// → { sent: true } or { sent: false, reason }
export async function sendStudentLoginEmail(login) {
  const { BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME } = process.env;
  const email = String(login.email || '').trim().toLowerCase();
  if (/^student\.\d+@thoughtflows\.in$/.test(email)) return { sent: false, reason: 'no real email address' };
  if (!BREVO_API_KEY || !BREVO_SENDER_EMAIL) return { sent: false, reason: 'email is not set up on the server' };
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: BREVO_SENDER_EMAIL, name: BREVO_SENDER_NAME || 'ThoughtFlows Academy' },
        to: [{ email, name: plain(login.name, 60) || 'Student' }],
        ...buildStudentLoginEmail({ ...login, email })
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (r.ok) return { sent: true };
    const d = await r.json().catch(() => ({}));
    console.warn(`[student login email] ${r.status} ${d.message || ''}`);
    return { sent: false, reason: d.message || `email service error ${r.status}` };
  } catch (e) {
    console.warn('[student login email]', e.message);
    return { sent: false, reason: 'email service did not respond' };
  }
}
