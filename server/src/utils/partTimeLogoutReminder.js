import Attendance from '../models/Attendance.js';
import Notification from '../models/Notification.js';
import { loadRosterSchedules, rosterNameKey } from './rosterDays.js';
import { zonedParts } from './trainerAvailability.js';
import { partTimePlan, hoursLabel } from './partTime.js';

// Part-time trainers: "don't forget to log out" 10 minutes before their hours for the day
// are over, again when they are over, then 30 and 60 minutes later if still logged in.
export const REMINDER_OFFSETS = [-10, 0, 30, 60];
export const LOGOUT_REMINDER = 'logout_reminder';

// Minutes worked so far today, breaks taken out (a running break stops the clock)
export function workedMinutes(rec, now = Date.now()) {
  if (!rec?.workStartTime) return 0;
  const running = rec.breakStartedAt ? now - new Date(rec.breakStartedAt).getTime() : 0;
  return Math.max(0, Math.floor((now - new Date(rec.workStartTime).getTime() - running) / 60000) - (rec.breakMinutes || 0));
}
// How many of the reminders are due by now
export const stageOf = (worked, planned) => REMINDER_OFFSETS.filter((o) => worked >= planned + o).length;

export function reminderText(worked, planned, now = Date.now()) {
  const left = planned - worked;
  if (left > 0) {
    const at = new Date(now + left * 60000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    return { title: `${left} min${left === 1 ? '' : 's'} left — don't forget to log out`, message: `Your ${hoursLabel(planned)} for today end at ${at}. Log out when your class is over so your hours are counted for salary.` };
  }
  return { title: 'Your class time is over — please log out', message: `Your ${hoursLabel(planned)} for today are complete but you are still logged in. Log out now so your hours are counted for salary.` };
}

export async function runLogoutReminders() {
  const { date } = zonedParts();
  const open = await Attendance.find({ date, staffRole: 'part_time', status: 'in', workStartTime: { $ne: null }, workEndTime: null })
    .select('employeeName trainerId workStartTime breakStartedAt breakMinutes logoutReminderStage').lean();
  if (!open.length) return 0;
  const rosters = await loadRosterSchedules(rosterNameKey, date);
  let sent = 0;
  for (const rec of open) {
    const { minutes: planned } = partTimePlan(rosters.get(rosterNameKey(rec.employeeName)), date);
    if (!planned) continue;
    const worked = workedMinutes(rec);
    const stage = stageOf(worked, planned);
    if (stage <= (rec.logoutReminderStage || 0)) continue;
    // Claimed in the database first, so two servers never send the same reminder
    const claim = await Attendance.updateOne(
      { _id: rec._id, workEndTime: null, $or: [{ logoutReminderStage: { $lt: stage } }, { logoutReminderStage: null }] },
      { $set: { logoutReminderStage: stage } }
    );
    if (!claim.modifiedCount) continue;
    await Notification.create({
      audience: 'trainer', type: LOGOUT_REMINDER, ...reminderText(worked, planned),
      ...(rec.trainerId ? { recipientId: rec.trainerId } : { recipientName: rec.employeeName })
    });
    sent += 1;
  }
  return sent;
}

// Logged out → old reminders must not pop up at the next login
export const clearLogoutReminders = (rec) => Notification.updateMany(
  { audience: 'trainer', type: LOGOUT_REMINDER, read: false, ...(rec.trainerId ? { recipientId: rec.trainerId } : { recipientName: rec.employeeName }) },
  { $set: { read: true } }
).catch(() => {});

export function startLogoutReminderWorker() {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await runLogoutReminders(); } catch (e) { console.warn('[logout-reminder]', e.message); } finally { running = false; }
  }, 60 * 1000);
}
