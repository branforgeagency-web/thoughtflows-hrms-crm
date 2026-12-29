// Student Portal login email, sent right after registration / admission:
// dashboard link + email (login ID) + password. Sent by utils/mailer.js, like the
// demo link and fee reminder emails.
// Never throws: a mail problem must not undo a saved registration.
import { sendMail } from './mailer.js';

const DEFAULT_PORTAL_URL = 'https://main.d16vhnu5amcbsu.amplifyapp.com';

// Only from the server's own settings. The registration form is public, so the
// request's Origin header must never decide the link in a password email.
export function studentPortalUrl(env = process.env) {
  const urls = [env.STUDENT_PORTAL_URL, env.PUBLIC_APP_URL, ...String(env.CLIENT_URL || '').split(',')]
    .map((u) => String(u || '').trim().replace(/\/+$/, ''));
  return urls.find((u) => /^https:\/\//i.test(u) && !/localhost|127\.0\.0\.1/i.test(u)) || DEFAULT_PORTAL_URL;
}

// The email opens the student sign-in window directly
export const studentLoginUrl = (base = studentPortalUrl()) => `${base}/?login=student`;

// The logo at the top of the email (client/public/thoughtflows-logo.png on the live site).
// Mail apps load it from there, so it must be a public https link.
export const emailLogoUrl = (base = studentPortalUrl()) => `${base}/thoughtflows-logo.png`;

// A real address that mail can be sent to (not the made-up student.<number>@thoughtflows.in)
export const isRealStudentEmail = (v) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(v || '')) && !/^student\.\d+@thoughtflows\.in$/i.test(String(v));

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The name / course are typed on a public form: plain words only, no links
const plain = (v, max) => String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/https?:\/\/\S*|www\.\S*/gi, '').trim().slice(0, max);

export function buildStudentLoginEmail({ name, email, password = '', studentId = '', course = '', admitted = false, portalUrl = studentLoginUrl() }) {
  const who = plain(name, 60) || 'Student';
  const what = plain(course, 100);
  const row = (k, v) => `<tr><td style="padding:6px 12px 6px 0;color:#475569">${k}</td><td style="padding:6px 0;font-weight:bold">${v}</td></tr>`;
  const intro = admitted
    ? { text: `Welcome to ThoughtFlows Medical Coding Academy! We are happy to have you${what ? ` in our ${what} course` : ' with us'}.`, html: `Welcome to ThoughtFlows Medical Coding Academy! We are happy to have you${what ? ` in our <b>${esc(what)}</b> course` : ' with us'}.` }
    : { text: `Your registration${what ? ` for ${what}` : ''} is received.`, html: `Your registration${what ? ` for <b>${esc(what)}</b>` : ''} is received.` };
  const use = 'In your dashboard you can join live classes, open study materials, write tests, and see your attendance and fees.';
  const passText = password || 'Your existing Student Portal password';
  return {
    subject: admitted ? 'Welcome to ThoughtFlows: your Student Dashboard login' : 'Your ThoughtFlows Student Portal login',
    textContent: [
      `Hi ${who},`, '',
      intro.text, use, '',
      'Your Student Dashboard login:', `Dashboard: ${portalUrl}`, ...(studentId ? [`Student ID: ${studentId}`] : []), `Email: ${email}`, `Password: ${passText}`, '',
      'How to sign in:', '1. Open the dashboard link.', '2. Choose Student Dashboard, if asked.', '3. Type the email and password above and press Sign In.', '',
      'Do not share your password with anyone. If you cannot sign in, contact your ThoughtFlows counsellor.',
      'If you did not register with ThoughtFlows, please ignore this email.', '', 'ThoughtFlows Medical Coding Academy'
    ].join('\n'),
    htmlContent: `<div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;color:#0f172a;font-size:15px;line-height:1.5">
<p style="margin:0 0 20px"><img src="${esc(emailLogoUrl())}" alt="ThoughtFlows Medical Coding Academy" width="220" height="60" style="display:block;width:220px;height:60px;border:0;background:#ffffff;padding:6px 0;color:#00695c;font-weight:bold"></p>
<h2 style="color:#00695c;font-size:20px">Welcome to ThoughtFlows</h2>
<p>Hi ${esc(who)},</p>
<p>${intro.html}</p>
<p>${use}</p>
<p style="margin-bottom:4px"><b>Your Student Dashboard login</b></p>
<table style="border-collapse:collapse;font-size:15px">${studentId ? row('Student ID', esc(studentId)) : ''}${row('Email', esc(email))}${row('Password', password ? `<span style="font-family:monospace;font-size:17px">${esc(password)}</span>` : esc(passText))}</table>
<p style="margin:22px 0"><a href="${esc(portalUrl)}" style="background:#00897b;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Open Student Dashboard</a></p>
<p style="font-size:13px;color:#475569">Or copy this link: ${esc(portalUrl)}</p>
<p style="margin-bottom:4px"><b>How to sign in</b></p>
<ol style="margin-top:0;padding-left:20px"><li>Press the button above.</li><li>Choose Student Dashboard, if asked.</li><li>Type the email and password above and press Sign In.</li></ol>
<p style="font-size:13px;color:#475569">Do not share your password with anyone. If you cannot sign in, contact your ThoughtFlows counsellor.</p>
<p style="font-size:13px;color:#475569">If you did not register with ThoughtFlows, please ignore this email.</p>
</div>`
  };
}

// → { sent: true } or { sent: false, reason, stop } (utils/mailer.js)
export async function sendStudentLoginEmail(login) {
  const email = String(login.email || '').trim().toLowerCase();
  if (!isRealStudentEmail(email)) return { sent: false, reason: 'no real email address' };
  const { subject, textContent, htmlContent } = buildStudentLoginEmail({ ...login, email });
  return sendMail({ to: email, name: plain(login.name, 60) || 'Student', subject, text: textContent, html: htmlContent });
}
