// One place that sends every email: student logins, demo links, fee reminders.
//
//   Amazon SES  SES_SENDER_EMAIL (an address of a domain verified in SES), SES_SENDER_NAME,
//            SES_REPLY_TO. Uses the server's AWS keys (AWS_ACCESS_KEY_ID, …) or its ECS role,
//            which needs the permission ses:SendEmail. SES_REGION if it is not AWS_REGION.
// There is no other service to fall back to: a missing setting is reported, never hidden by
// sending from an old account.
// An address that bounced, or whose owner marked us as spam, is never emailed again (utils/emailBlocks.js).
// Every address is checked before it is mailed (utils/emailCheck.js).
import { SendEmailCommand } from '@aws-sdk/client-sesv2';
import { sesClient, sesRegion } from './sesClient.js';
import { syncEmailBlocks, emailBlockReason } from './emailBlocks.js';
import { checkEmail } from './emailCheck.js';
import EmailSend from '../models/EmailSend.js';

const val = (k) => String(process.env[k] || '').trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// → { provider, configured, sender, setup }. setup = what is still missing, in words.
export function mailInfo() {
  if (val('SES_SENDER_EMAIL')) {
    const keys = Boolean((val('AWS_ACCESS_KEY_ID') && val('AWS_SECRET_ACCESS_KEY')) || val('AWS_CONTAINER_CREDENTIALS_RELATIVE_URI') || val('AWS_CONTAINER_CREDENTIALS_FULL_URI'));
    return { provider: 'Amazon SES', configured: keys, sender: val('SES_SENDER_EMAIL'), setup: keys ? '' : 'Add AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY to the server settings.' };
  }
  return { provider: '', configured: false, sender: '', setup: 'Add SES_SENDER_EMAIL to the server settings (Amazon SES).' };
}

// ---- Amazon SES ----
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
  if (/Suspended|SendingPaused/i.test(name) || /sending paused/i.test(msg)) return { stop: true, reason: 'Amazon has paused email sending on this AWS account' };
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

// → { sent: true } or { sent: false, reason, stop }. Never throws. stop = the email
// account itself has a problem, so sending more now would fail too.
export async function sendMail({ to, subject, text, html = '' }) {
  const info = mailInfo();
  if (!info.configured) return { sent: false, reason: `email is not set up on the server. ${info.setup}`, stop: true };
  try {
    await syncEmailBlocks();
    const blocked = await emailBlockReason(to);
    if (blocked) return { sent: false, reason: blocked, stop: false };
    const check = await checkEmail(to);
    if (!check.ok) return { sent: false, reason: check.reason, stop: Boolean(check.unchecked) };
    const out = await viaSes({ to, subject, text, html });
    if (!out.sent) console.warn(`[mail] ${info.provider}: ${out.reason}`);
    else await EmailSend.create({ email: to, subject: String(subject || '').slice(0, 200), messageId: out.messageId || '', at: new Date() }).catch((e) => console.warn('[mail] log:', e.message));
    return out;
  } catch (e) {
    console.warn('[mail]', e.message);
    return { sent: false, reason: 'email service did not respond' };
  }
}
