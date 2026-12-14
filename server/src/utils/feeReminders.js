import mongoose from 'mongoose';
import Student from '../models/Student.js';
import Notification from '../models/Notification.js';

// ============================================================================
// FEE REMINDERS
// Students with a pending balance and a next due date get a reminder
// 7, 3 and 1 day before the due date, on the due date, and 3 and 7 days after
// it (then weekly while it stays unpaid). Each reminder goes out once per due
// date, on the channels the student kept on in Payments → Fee reminders:
//   app       in-app notification (always available)
//   email     Brevo transactional email   (BREVO_API_KEY + BREVO_SENDER_EMAIL)
//   whatsapp  WhatsApp Cloud API template (WHATSAPP_CLOUD_TOKEN + WHATSAPP_PHONE_NUMBER_ID
//             + WHATSAPP_FEE_TEMPLATE — an approved template with 3 body
//             parameters: student name, pending amount, due date)
// Channels without credentials are skipped. A reminder stops as soon as HR
// records the payment (balance 0) and restarts if HR sets a new due date.
// The student's HR is alerted once the fee is 3 days overdue.
// ============================================================================

const IST_MIN = 330;
const SEND_FROM_HOUR = 9; // IST
const SEND_TO_HOUR = 20; // IST
const TICK_MS = 30 * 60 * 1000;
const BEFORE = [7, 3, 1, 0];

const istNow = () => new Date(Date.now() + IST_MIN * 60000);
const ymd = (d) => d.toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);
const shiftDays = (base, n) => ymd(new Date(Date.parse(`${base}T00:00:00Z`) + n * 864e5));
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const prettyDate = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const balanceOf = (st) => (typeof st.pendingBalance === 'number' && st.pendingBalance > 0
  ? st.pendingBalance
  : Math.max(0, Number(st.courseFee || 0) - Number(st.paidAmount || 0)));

export const reminderChannels = () => ({
  app: true,
  email: Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL),
  whatsapp: Boolean(process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_FEE_TEMPLATE)
});
export const DEFAULT_FEE_REMINDERS = { app: true, email: true, whatsapp: true };

// Which reminder stage today is for a due date (null = nothing due yet).
// Catches up after downtime without sending a burst: one reminder per stage.
export function reminderStage(daysUntil) {
  if (daysUntil > 7) return null;
  if (daysUntil >= 0) return Math.min(...BEFORE.filter((o) => o >= daysUntil));
  if (daysUntil > -3) return 0; // due-date reminder already covers days 1–2 overdue
  if (daysUntil > -7) return -3;
  return -7 * Math.floor(-daysUntil / 7); // -7, -14, -21 … weekly while unpaid
}

const messageFor = (st, stage, due, balance) => {
  const first = String(st.name || 'there').split(/\s+/)[0];
  const when = prettyDate(due);
  if (stage > 0) return { title: `Fee due in ${stage} day${stage === 1 ? '' : 's'}`, text: `Hi ${first}, your ThoughtFlows fee instalment is due on ${when}. Pending balance: ${inr(balance)}. Pay by UPI or cash and share the transaction ID with your HR${st.hrName ? ` (${st.hrName})` : ''}.` };
  if (stage === 0) return { title: 'Fee due today', text: `Hi ${first}, your ThoughtFlows fee instalment is due today (${when}). Pending balance: ${inr(balance)}. Please pay and share the transaction ID with your HR${st.hrName ? ` (${st.hrName})` : ''}.` };
  return { title: `Fee overdue by ${-stage} days`, text: `Hi ${first}, your ThoughtFlows fee instalment was due on ${when} and is still pending (${inr(balance)}). Please pay, or raise a fee query in the Student Portal if you need more time.` };
};

async function sendEmail(st, msg) {
  if (!st.email) return 'no email';
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: process.env.BREVO_SENDER_EMAIL, name: process.env.BREVO_SENDER_NAME || 'ThoughtFlows Academy' },
      to: [{ email: st.email, name: st.name || '' }],
      subject: `ThoughtFlows: ${msg.title}`,
      textContent: `${msg.text}\n\nYou can see your fee ledger and receipts in the Student Portal → Payments. To stop email reminders, switch them off there.`
    })
  });
  return r.ok ? 'sent' : `failed ${r.status}`;
}

async function sendWhatsapp(st, stageDue, balance) {
  const digits = String(st.whatsappNumber || st.phone || '').replace(/\D/g, '');
  if (digits.length < 10) return 'no number';
  const to = digits.length === 10 ? `91${digits}` : digits;
  const r = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: process.env.WHATSAPP_FEE_TEMPLATE,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' },
        components: [{
          type: 'body',
          parameters: [
            { type: 'text', text: String(st.name || 'Student').split(/\s+/)[0] },
            { type: 'text', text: inr(balance) },
            { type: 'text', text: prettyDate(stageDue) }
          ]
        }]
      }
    })
  });
  return r.ok ? 'sent' : `failed ${r.status}`;
}

let running = false;
export async function runFeeReminders({ force = false } = {}) {
  if (running || mongoose.connection.readyState !== 1) return { skipped: true };
  const now = istNow();
  const hour = now.getUTCHours();
  if (!force && (hour < SEND_FROM_HOUR || hour >= SEND_TO_HOUR)) return { skipped: true };
  running = true;
  const today = ymd(now);
  const channels = reminderChannels();
  let sent = 0;
  try {
    const students = await Student.find({
      nextDueDate: { $gte: shiftDays(today, -120), $lte: shiftDays(today, 7) }
    }).select('studentId name email phone whatsappNumber hrName nextDueDate pendingBalance courseFee paidAmount portalPrefs statusGroup feeReminderLog').lean();

    for (const st of students) {
      const due = String(st.nextDueDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
      const balance = balanceOf(st);
      if (balance <= 0) continue;
      const stage = reminderStage(dayDiff(due, today));
      if (stage === null) continue;
      const key = `${due}|${stage}`;
      // Claim this reminder atomically so two server instances never both send it
      const claim = await Student.updateOne(
        { _id: st._id, 'feeReminderLog.key': { $ne: key } },
        { $push: { feeReminderLog: { $each: [{ key, due, stage, balance, at: new Date(), channels: [] }], $slice: -40 } } }
      );
      if (!claim.modifiedCount) continue;

      const prefs = { ...DEFAULT_FEE_REMINDERS, ...((st.portalPrefs || {}).feeReminders || {}) };
      const msg = messageFor(st, stage, due, balance);
      const result = [];
      if (prefs.app) {
        await Notification.create({ audience: 'student', type: 'payment', title: msg.title, message: msg.text, recipientId: st.studentId, studentId: st.studentId, createdBy: 'Fee reminders' }).catch(() => {});
        result.push('app');
      }
      if (prefs.email && channels.email) {
        const r = await sendEmail(st, msg).catch((e) => `failed ${e.message}`);
        result.push(r === 'sent' ? 'email' : `email: ${r}`);
      }
      if (prefs.whatsapp && channels.whatsapp) {
        const r = await sendWhatsapp(st, due, balance).catch((e) => `failed ${e.message}`);
        result.push(r === 'sent' ? 'whatsapp' : `whatsapp: ${r}`);
      }
      await Student.updateOne({ _id: st._id, 'feeReminderLog.key': key }, { $set: { 'feeReminderLog.$.channels': result } }).catch(() => {});
      sent += 1;

      // HR is told once, the first time the due date is missed
      if (stage === -3 && st.hrName) {
        await Notification.create({
          audience: 'hr', type: 'payment', recipientName: st.hrName,
          title: `Fee overdue: ${st.name}`,
          message: `${st.studentId} · ${inr(balance)} pending since ${prettyDate(due)}. The student has been reminded.`,
          studentId: st.studentId, createdBy: 'Fee reminders'
        }).catch(() => {});
      }
    }
  } catch (e) {
    console.warn('Fee reminders:', e.message);
  } finally {
    running = false;
  }
  return { sent };
}

export function startFeeReminderWorker() {
  const ch = reminderChannels();
  console.log(`💸 Fee reminders: in-app ✓ · email ${ch.email ? '✓' : '✗ (set BREVO_API_KEY, BREVO_SENDER_EMAIL)'} · WhatsApp ${ch.whatsapp ? '✓' : '✗ (set WHATSAPP_CLOUD_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_FEE_TEMPLATE)'}`);
  setTimeout(() => runFeeReminders(), 60 * 1000);
  setInterval(() => runFeeReminders(), TICK_MS);
}
