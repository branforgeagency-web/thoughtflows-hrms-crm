// Bounced and complaining addresses. Amazon SES puts them on the account's suppression list by
// itself; this copies that list into the database (EmailBlock) so that every email the server
// sends is checked against it (utils/mailer.js) and HR can see which addresses are wrong.
// Needs the permission ses:ListSuppressedDestinations.
// An address removed from the list in the SES console can be emailed again after the next copy.
import { ListSuppressedDestinationsCommand } from '@aws-sdk/client-sesv2';
import mongoose from 'mongoose';
import EmailBlock from '../models/EmailBlock.js';
import { sesClient, sesRegion } from './sesClient.js';

const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const clean = (v) => String(v || '').trim().toLowerCase();

let last = { at: 0, ok: false, reason: '' };
let running = null;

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
  if (!running) running = copyList().finally(() => { running = null; });
  return running;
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
  setInterval(run, 30 * 60 * 1000);
}
