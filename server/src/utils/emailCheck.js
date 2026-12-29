// Is this address worth sending to? Checked before every email (utils/mailer.js):
//   1. common typing mistakes in the domain (gmial.com, gmail.con …), also when an address is typed in
//   2. Amazon SES Email Validation: spelling, the domain's mail records, whether the mailbox exists.
//      About $0.01 per new address; the result is kept for 6 months. Needs ses:GetEmailAddressInsights.
import { GetEmailAddressInsightsCommand } from '@aws-sdk/client-sesv2';
import EmailCheck from '../models/EmailCheck.js';
import { sesClient } from './sesClient.js';

const clean = (v) => String(v || '').trim().toLowerCase();
const TYPOS = {
  'gmail.com': ['gmial.com', 'gmai.com', 'gmal.com', 'gmil.com', 'gamil.com', 'gnail.com', 'gmaill.com', 'gmaul.com', 'gmsil.com', 'gmaik.com', 'gmali.com', 'ggmail.com', 'gmail.con', 'gmail.co', 'gmail.cm', 'gmail.om', 'gmail.cim', 'gmail.comm', 'gmail.vom', 'gmail.xom'],
  'yahoo.com': ['yaho.com', 'yahooo.com', 'yhaoo.com', 'yahoo.con', 'yahoo.comm'],
  'hotmail.com': ['hotmial.com', 'hotmai.com', 'hotmal.com', 'hotmail.con'],
  'outlook.com': ['outlok.com', 'outloo.com', 'outlook.con'],
  'rediffmail.com': ['redifmail.com', 'rediffmial.com', 'rediffmail.con']
};
const RIGHT = new Map(Object.entries(TYPOS).flatMap(([right, wrong]) => wrong.map((w) => [w, right])));

// '' or "Did you mean …?"
export function emailTypo(email) {
  const [user, domain] = clean(email).split('@');
  const right = RIGHT.get(domain);
  return user && right ? `The email address looks mistyped. Did you mean ${user}@${right}?` : '';
}

const low = (v) => v?.ConfidenceVerdict === 'LOW';
function reasonOf(e = {}) {
  if (low(e.HasValidSyntax)) return 'The email address is not written correctly';
  if (low(e.HasValidDnsRecords)) return 'The part after @ cannot receive email. Check the spelling with the student';
  if (low(e.MailboxExists)) return 'This mailbox does not exist. Check the address with the student';
  return 'This address is not likely to receive email. Check it with the student';
}

// → { ok, reason } or { ok: false, unchecked: true, reason } when the check itself could not be made
export async function checkEmail(address) {
  const email = clean(address);
  const typo = emailTypo(email);
  if (typo) return { ok: false, reason: typo };
  const known = await EmailCheck.findOne({ email }).lean();
  if (known) return { ok: known.ok, reason: known.reason };
  let result;
  try {
    result = (await sesClient().send(new GetEmailAddressInsightsCommand({ EmailAddress: email }), { abortSignal: AbortSignal.timeout(20000) })).MailboxValidation;
  } catch (e) {
    console.warn('[mail] address check:', e?.name, e?.message);
    const denied = /AccessDenied|NotAuthorized/i.test(e?.name || '') || /not authorized/i.test(e?.message || '');
    return { ok: false, unchecked: true, reason: denied ? "The server's AWS key may not check email addresses. Add the permission ses:GetEmailAddressInsights to it in AWS IAM" : 'Amazon SES could not check the email address. Try again in a few minutes' };
  }
  const verdict = result?.IsValid?.ConfidenceVerdict || '';
  if (!verdict) return { ok: false, unchecked: true, reason: 'Amazon SES could not check the email address. Try again in a few minutes' };
  const ok = verdict !== 'LOW';
  const reason = ok ? '' : reasonOf(result.Evaluations);
  await EmailCheck.updateOne({ email }, { $set: { ok, reason, verdict, checkedAt: new Date() } }, { upsert: true });
  return { ok, reason };
}

// Map of address → why, for addresses that already failed the check (or are plainly mistyped)
export async function failedChecks(emails) {
  const rows = await EmailCheck.find({ ok: false, ...(emails ? { email: { $in: emails.map(clean) } } : {}) }).select('email reason').lean();
  return new Map(rows.map((r) => [r.email, r.reason]));
}
