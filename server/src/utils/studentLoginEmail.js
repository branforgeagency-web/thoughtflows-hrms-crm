// Student Portal login email, sent right after registration / admission:
// dashboard link + email (login ID) + one-time link to set a password. Sent by utils/mailer.js, like the
// demo link and fee reminder emails.
// Never throws: a mail problem must not undo a saved registration.
import { sendMail } from './mailer.js';

const DEFAULT_PORTAL_URL = 'https://www.thoughtflowsportal.com';
// The hosting address of the same site. It works, but looks like a fake link in an email
export const isHostingUrl = (u) => /^https?:\/\/[^/]*\.amplifyapp\.com(\/|$)/i.test(String(u || ''));

// Only from the server's own settings. The registration form is public, so the
// request's Origin header must never decide the link in a login email.
export function studentPortalUrl(env = process.env) {
  const urls = [env.STUDENT_PORTAL_URL, env.PUBLIC_APP_URL, ...String(env.CLIENT_URL || '').split(',')]
    .map((u) => String(u || '').trim().replace(/\/+$/, ''));
  return urls.find((u) => /^https:\/\//i.test(u) && !/localhost|127\.0\.0\.1/i.test(u) && !isHostingUrl(u)) || DEFAULT_PORTAL_URL;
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

// setPasswordUrl: one-time link (utils/studentPasswordLink.js). Empty for a login that already has a
// password. The email never carries a password. welcome: false for students who joined earlier.
export function buildStudentLoginEmail({ name, email, setPasswordUrl = '', studentId = '', course = '', admitted = false, welcome = true, portalUrl = studentLoginUrl() }) {
  const who = plain(name, 60) || 'Student';
  const what = plain(course, 100);
  const row = (k, v) => `<tr><td style="padding:6px 12px 6px 0;color:#475569">${k}</td><td style="padding:6px 0;font-weight:bold">${v}</td></tr>`;
  const introOf = (c) => (!admitted ? `Your registration${c ? ` for ${c}` : ''} is received.`
    : welcome ? `Welcome to ThoughtFlows Medical Coding Academy! We are happy to have you${c ? ` in our ${c} course` : ' with us'}.`
      : `You are a student of ThoughtFlows Medical Coding Academy${c ? `, in our ${c} course` : ''}. Your Student Dashboard is ready to use.`);
  const use = 'In your dashboard you can join live classes, open study materials, write tests, and see your attendance and fees.';
  const link = setPasswordUrl || portalUrl;
  const button = setPasswordUrl ? 'Set my password' : 'Open Student Dashboard';
  const steps = setPasswordUrl
    ? ['Open the link and choose your own password. The link works once, for 7 days.', 'Sign in with your email and that password.']
    : ['Open the link.', 'Sign in with your email and your existing Student Portal password.'];
  const help = `If you cannot sign in, contact your ThoughtFlows counsellor. Next time, open ${portalUrl}`;
  const ignore = 'If you did not register with ThoughtFlows, please ignore this email.';
  return {
    subject: admitted ? (welcome ? 'Welcome to ThoughtFlows: your Student Dashboard' : 'Your ThoughtFlows Student Dashboard') : 'Your ThoughtFlows Student Portal',
    textContent: [
      `Hi ${who},`, '',
      introOf(what), use, '',
      ...(studentId ? [`Student ID: ${studentId}`] : []), `Login email: ${email}`, '',
      `${button}: ${link}`, '',
      ...steps.map((t, i) => `${i + 1}. ${t}`), '',
      help, ignore, '', 'ThoughtFlows Medical Coding Academy'
    ].join('\n'),
    htmlContent: `<div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;color:#0f172a;font-size:15px;line-height:1.5">
<p style="margin:0 0 20px"><img src="${esc(emailLogoUrl())}" alt="ThoughtFlows Medical Coding Academy" width="220" height="60" style="display:block;width:220px;height:60px;border:0;background:#ffffff;padding:6px 0;color:#00695c;font-weight:bold"></p>
<p>Hi ${esc(who)},</p>
<p>${introOf(what ? `<b>${esc(what)}</b>` : '')}</p>
<p>${use}</p>
<table style="border-collapse:collapse;font-size:15px">${studentId ? row('Student ID', esc(studentId)) : ''}${row('Login email', esc(email))}</table>
<p style="margin:22px 0"><a href="${esc(link)}" style="background:#00897b;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">${button}</a></p>
<p style="font-size:13px;color:#475569;word-break:break-all">Or copy this link: ${esc(link)}</p>
<ol style="margin-top:0;padding-left:20px">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>
<p style="font-size:13px;color:#475569">${esc(help)}</p>
<p style="font-size:13px;color:#475569">${ignore}</p>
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
