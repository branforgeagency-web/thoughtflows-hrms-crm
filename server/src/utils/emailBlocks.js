// Bounce and complaint handling. Amazon SES puts them on the account's suppression list by
// itself; this copies that list into the database (EmailBlock) so that every email the server
// sends is checked against it (utils/mailer.js) and HR can see which addresses are wrong.
// Needs the permission ses:ListSuppressedDestinations.
// Each new bounce / complaint is also matched to the email that caused it (EmailSend) and to the
// student: the student's HR is told to call and correct the address, and the bounce rate is worked
// out. When it is too high, "Email Logins" stops by itself (bounceStats).
// An address removed from the list in the SES console can be emailed again after the next copy.
import { ListSuppressedDestinationsCommand } from '@aws-sdk/client-sesv2';
import mongoose from 'mongoose';
import EmailBlock from '../models/EmailBlock.js';
import EmailSend from '../models/EmailSend.js';
import Notification from '../models/Notification.js';
import Student from '../models/Student.js';
import { sesClient, sesRegion } from './sesClient.js';
import { outsideFranchise } from './franchiseScope.js';

const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const clean = (v) => String(v || '').trim().toLowerCase();

let last = { at: 0, ok: false, reason: '' };
let running = null;

// Bounce rate of our own emails over the last 3 days. stop = too high for sending in bulk.
// Amazon wants it under 5% and may pause the account at 10%; we stop at 3% (from 3 bounces on).
const DAYS = 3;
const MAX_BOUNCE = 0.03;
const HARD_STOP = 0.05; // from here on nothing goes out from Email Logins, not even resends
const PROVEN_MS = 12 * 60 * 60 * 1000; // a wrong address bounces well within this time
const MAX_COMPLAINT = 0.001;
export async function bounceStats() {
  const rows = await EmailSend.aggregate([{ $match: { at: { $gte: new Date(Date.now() - DAYS * 864e5) } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const n = Object.fromEntries(rows.map((r) => [r._id, r.n]));
  const bounced = n.bounced || 0;
  const complained = n.complained || 0;
  const sent = (n.sent || 0) + bounced + complained;
  const pct = (x) => (sent ? Math.round((x / sent) * 1000) / 10 : 0);
  let stop = '';
  let resendOk = false; // stopped for new addresses only: one that already took an email cannot raise the bounce rate
  if (bounced >= 3 && bounced / sent >= MAX_BOUNCE) {
    resendOk = bounced / sent < HARD_STOP;
    // With fewer than 3 bounces left in the last days it opens by itself, whatever the rate
    const third = await EmailSend.find({ status: 'bounced', at: { $gte: new Date(Date.now() - DAYS * 864e5) } }).sort({ at: -1 }).skip(2).limit(1).select('at').lean();
    const opens = third[0] ? new Date(new Date(third[0].at).getTime() + DAYS * 864e5).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
    stop = `Too many emails bounced: ${bounced} of ${sent} in the last ${DAYS} days (${pct(bounced)}%). ${opens ? `It opens again by ${opens} if no more emails bounce` : 'It opens again when the rate is lower'}`;
  }
  else if (complained >= 2 && complained / sent >= MAX_COMPLAINT) stop = `${complained} people marked our emails as spam in the last ${DAYS} days. Sending opens again when the rate is lower`;
  return { days: DAYS, sent, bounced, complained, bouncePct: pct(bounced), stop, resendOk };
}

// Which of these addresses (all when none are given) already took an email from us without bouncing
export async function provenEmails(emails) {
  const rows = await EmailSend.aggregate([
    { $match: { ...(emails ? { email: { $in: emails.map(clean) } } : {}), at: { $gte: new Date(Date.now() - 90 * 864e5) } } },
    { $group: { _id: '$email', bad: { $max: { $cond: [{ $eq: ['$status', 'sent'] }, 0, 1] } }, first: { $min: '$at' } } },
    { $match: { bad: 0, first: { $lte: new Date(Date.now() - PROVEN_MS) } } }
  ]);
  return new Set(rows.map((r) => r._id));
}

// New bounces / complaints → the email that caused them, and a message to the student's HR
async function handleNewBounces() {
  const open = await EmailSend.find({ status: 'sent', at: { $gte: new Date(Date.now() - 14 * 864e5) } }).select('email at').lean();
  if (!open.length) return;
  const blocks = await EmailBlock.find({ email: { $in: [...new Set(open.map((s) => s.email))] } }).lean();
  for (const b of blocks) {
    const last = open.filter((s) => s.email === b.email && (!b.at || s.at <= b.at)).sort((x, y) => y.at - x.at)[0];
    if (!last) continue;
    const complaint = b.reason === 'COMPLAINT';
    // Claimed in one step, so two servers never both send the message
    const claim = await EmailSend.updateOne({ _id: last._id, status: 'sent' }, { $set: { status: complaint ? 'complained' : 'bounced' } });
    if (!claim.modifiedCount) continue;
    console.warn(`[mail] ${complaint ? 'complaint' : 'bounce'} recorded for one address`);
    const st = await Student.findOne({ email: b.email }).sort({ createdAt: -1 }).select('name studentId hrName').lean();
    if (!st?.hrName) continue;
    await Notification.create({
      audience: 'hr', recipientName: st.hrName, type: 'email_bounce', studentId: st.studentId || '', createdBy: 'System',
      title: `${complaint ? 'Email marked as spam' : 'Email bounced'}: ${st.name}`.slice(0, 180),
      message: complaint ? `${b.email} marked our email as spam. Do not email this student again; use phone or WhatsApp.` : `${b.email} does not work. Please call the student and correct the email address.`
    }).catch((e) => console.warn('[mail] bounce message:', e.message));
  }
}

async function copyList() {
  const started = new Date();
  try {
    let NextToken;
    do {
      const page = await sesClient().send(
        new ListSuppressedDestinationsCommand({ PageSize: 1000, ...(NextToken ? { NextToken } : {}) }),
        { abortSignal: AbortSignal.timeout(20000) }
      );
      const ops = (page.SuppressedDestinationSummaries || []).filter((x) => clean(x.EmailAddress)).map((x) => ({
        updateOne: {
          filter: { email: clean(x.EmailAddress) },
          update: { $set: { reason: x.Reason || 'BOUNCE', at: x.LastUpdateTime || null, seenAt: started } },
          upsert: true
        }
      }));
      if (ops.length) await EmailBlock.bulkWrite(ops, { ordered: false });
      NextToken = page.NextToken;
    } while (NextToken);
    // Only after a complete copy: addresses taken off the SES list are free again
    await EmailBlock.deleteMany({ seenAt: { $lt: started } });
    await handleNewBounces();
    last = { at: Date.now(), ok: true, reason: '' };
  } catch (e) {
    const denied = /AccessDenied|NotAuthorized/i.test(e?.name || '') || /not authorized/i.test(e?.message || '');
    console.warn('[mail] SES suppression list:', e?.name, e?.message);
    last = {
      at: Date.now(), ok: false,
      reason: denied ? "The server's AWS key may not read the bounced addresses. Add the permission ses:ListSuppressedDestinations to it in AWS IAM"
        : `The bounced addresses could not be read from Amazon SES (${sesRegion()})`
    };
  }
  return last;
}

// → { ok, reason }. Never throws. A good copy is used for 10 minutes; a failed one is tried again after 1.
export async function syncEmailBlocks() {
  if (last.at && Date.now() - last.at < (last.ok ? FRESH_MS : RETRY_MS)) return last;
  if (!running) running = outsideFranchise(() => copyList()).finally(() => { running = null; });
  return running;
}

// The same without waiting for Amazon: the last known state, and a new copy in the background when due.
// For showing a page; sending always waits for syncEmailBlocks.
export function emailBlockState() {
  syncEmailBlocks().catch(() => {});
  return last.at ? last : { ok: true, reason: '' };
}

const words = (b) => (b.reason === 'COMPLAINT'
  ? 'This person marked our email as spam. Do not email them again'
  : 'Email bounced: this address does not work. Call the student and correct it');

// '' = may be emailed
export async function emailBlockReason(email) {
  const hit = await EmailBlock.findOne({ email: clean(email) }).select('reason').lean();
  return hit ? words(hit) : '';
}

// Map of address → why, for a list of addresses (all when none are given)
export async function emailBlocks(emails) {
  const rows = await EmailBlock.find(emails ? { email: { $in: emails.map(clean) } } : {}).select('email reason').lean();
  return new Map(rows.map((b) => [b.email, words(b)]));
}

export function startEmailBlockWorker() {
  const run = () => { if (process.env.SES_SENDER_EMAIL && mongoose.connection.readyState === 1) syncEmailBlocks(); };
  setTimeout(run, 30 * 1000);
  setInterval(run, FRESH_MS + 1000);
}
