// One place that sends every email: student logins, demo links, fee reminders.
// The first one that is set is used:
//
//   Amazon SES  SES_SENDER_EMAIL (an address of a domain verified in SES), SES_SENDER_NAME,
//            SES_REPLY_TO. Uses the server's AWS keys (AWS_ACCESS_KEY_ID, …) or its ECS role,
//            which needs the permission ses:SendEmail. SES_REGION if it is not AWS_REGION.
//   Brevo    BREVO_API_KEY, BREVO_SENDER_EMAIL — used only when SES_SENDER_EMAIL is empty
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const TIMEOUT_MS = 10000;

const val = (k) => String(process.env[k] || '').trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// → { provider, configured, sender, setup }. setup = what is still missing, in words.
export function mailInfo() {
  if (val('SES_SENDER_EMAIL')) {
    const keys = Boolean((val('AWS_ACCESS_KEY_ID') && val('AWS_SECRET_ACCESS_KEY')) || val('AWS_CONTAINER_CREDENTIALS_RELATIVE_URI') || val('AWS_CONTAINER_CREDENTIALS_FULL_URI'));
    return { provider: 'Amazon SES', configured: keys, sender: val('SES_SENDER_EMAIL'), setup: keys ? '' : 'Add AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY to the server settings.' };
  }
  const brevo = Boolean(val('BREVO_API_KEY') && val('BREVO_SENDER_EMAIL'));
  return { provider: brevo ? 'Brevo' : '', configured: brevo, sender: val('BREVO_SENDER_EMAIL'), setup: brevo ? '' : 'Add SES_SENDER_EMAIL to the server settings (Amazon SES).' };
}

// ---- Amazon SES ----
const sesRegion = () => val('SES_REGION') || val('AWS_REGION') || val('AWS_DEFAULT_REGION') || 'ap-south-1';
let ses = null; // { region, client }
function sesClient() {
  const region = sesRegion();
  if (ses?.region !== region) ses = { region, client: new SESv2Client({ region, maxAttempts: 5 }) }; // retries when told to slow down
  return ses.client;
}
const SES_GAP_MS = 100; // at most 10 a second (a new SES account may send 14)
let sesNextAt = 0;
async function sesTurn() {
  const at = Math.max(Date.now(), sesNextAt);
  sesNextAt = at + SES_GAP_MS;
  if (at > Date.now()) await wait(at - Date.now());
}
// SES errors in words. stop = every other email would be refused too.
function sesProblem(e) {
  const name = e?.name || '';
  const msg = String(e?.message || '');
  if (/not verified/i.test(msg)) {
    const from = val('SES_SENDER_EMAIL').toLowerCase();
    return msg.toLowerCase().includes(from) || msg.toLowerCase().includes(from.split('@')[1])
      ? { stop: true, reason: `The sender ${from} is not verified in Amazon SES (${sesRegion()}). Verify its domain there first` }
      : { stop: true, reason: 'Your Amazon SES account is still in the sandbox, so it can email only verified addresses. Request production access in the SES console' };
  }
  if (/AccessDenied|NotAuthorized/i.test(name) || /not authorized/i.test(msg)) return { stop: true, reason: "The server's AWS key may not send email. Add the permission ses:SendEmail to it in AWS IAM" };
  if (/UnrecognizedClient|InvalidClientTokenId|InvalidSignature|SignatureDoesNotMatch|CredentialsProvider|ExpiredToken/i.test(name)) return { stop: true, reason: 'The AWS key on the server is wrong or has expired' };
  if (/LimitExceeded|TooManyRequests|Throttling/i.test(name) || /quota|sending rate/i.test(msg)) return { stop: true, reason: 'The Amazon SES sending limit is reached' };
  if (/Suspended|SendingPaused/i.test(name)) return { stop: true, reason: 'Amazon has paused email sending on this AWS account' };
  if (/BadRequest|InvalidParameter/i.test(name)) return { stop: false, reason: msg || 'The email address is not valid' };
  if (e?.$metadata?.httpStatusCode >= 400 && e.$metadata.httpStatusCode < 500) return { stop: true, reason: msg || name };
  return { stop: false, reason: 'Amazon SES did not respond' };
}
async function viaSes({ to, subject, text, html }) {
  await sesTurn();
  const utf = (Data) => ({ Data, Charset: 'UTF-8' });
  const name = (val('SES_SENDER_NAME') || 'ThoughtFlows Academy').replace(/["\\<>\r\n]/g, '');
  try {
    const r = await sesClient().send(new SendEmailCommand({
      FromEmailAddress: `"${name}" <${val('SES_SENDER_EMAIL')}>`,
      Destination: { ToAddresses: [to] },
      ...(val('SES_REPLY_TO') ? { ReplyToAddresses: [val('SES_REPLY_TO')] } : {}),
      Content: { Simple: { Subject: utf(subject), Body: { Text: utf(text), ...(html ? { Html: utf(html) } : {}) } } }
    }), { abortSignal: AbortSignal.timeout(20000) });
    return { sent: true, messageId: r.MessageId };
  } catch (e) {
    console.warn('[mail] SES:', e?.name, e?.message);
    return { sent: false, ...sesProblem(e) };
  }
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
    const out = await (info.provider === 'Amazon SES' ? viaSes : viaBrevo)({ to, name, subject, text, html });
    if (!out.sent) console.warn(`[mail] ${info.provider}: ${out.reason}`);
    return out;
  } catch (e) {
    console.warn('[mail]', e.message);
    return { sent: false, reason: 'email service did not respond' };
  }
}
