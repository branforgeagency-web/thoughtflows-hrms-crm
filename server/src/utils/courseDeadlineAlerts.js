// Course-deadline alerts (deadline = trainer allocation date + course length).
//   Trainer: one notification per run listing their students who
//     • enter the "due soon" window (15% of the course, 2–7 days before),
//     • reach the deadline today,
//     • cross the deadline (overdue).
//   Each student × stage × deadline is sent once only.
//   Training Head(s): one summary each morning (from 9 AM IST) of overdue / due-soon students.
import Student from '../models/Student.js';
import AppSetting from '../models/AppSetting.js';
import { loadCourseDurations, courseDaysFrom, studentDeadline, istDate } from './courseDeadline.js';

const SENT_KEY = 'course_deadline_alerts_sent';     // { "<studentId>|<stage>|<deadline>": "YYYY-MM-DD" }
const DIGEST_KEY = 'course_deadline_digest_date';
const istNowMin = () => { const x = new Date(Date.now() + 330 * 60000); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const fmt = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

async function deadlineRows() {
  const durations = await loadCourseDurations();
  const today = istDate();
  const now = Date.now();
  const students = await Student.find({
    trainerId: { $nin: ['', null] },
    syllabusCompleted: { $ne: true },
    statusGroup: { $nin: ['placed', 'on_hold'] }
  }).select('studentId name course trainerId trainerName batchName allocatedTrainerAt handedOverAt batchDate syllabusCompleted syllabusProgressPct breakStatus statusGroup').lean();
  return students.map((s) => ({ s, d: studentDeadline(s, courseDaysFrom(durations, s.course), today, now) }))
    .filter(({ d }) => d.deadline && !d.completed && !d.onBreak && d.status !== 'not_started');
}

const stageOf = (d) => (d.daysLeft < 0 ? 'overdue' : d.daysLeft === 0 ? 'due_today' : (d.status === 'due_soon' || d.status === 'behind') && d.daysLeft <= Math.min(7, Math.max(2, Math.round(d.courseDays * 0.15))) ? 'due_soon' : '');

export function startCourseDeadlineAlerts({ pushNotification, notifyTrainingLeaders }) {
  async function trainerRun() {
    try {
      const nowMin = istNowMin();
      if (nowMin < 9 * 60 || nowMin > 20 * 60) return;
      const today = istDate();
      const doc = await AppSetting.findOne({ key: SENT_KEY }).lean();
      const sent = { ...(doc?.value || {}) };
      // forget entries older than 180 days
      const cutoff = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
      Object.keys(sent).forEach((k) => { if (sent[k] < cutoff) delete sent[k]; });

      const perTrainer = new Map();
      for (const { s, d } of await deadlineRows()) {
        const stage = stageOf(d);
        if (!stage) continue;
        const key = `${s.studentId || s._id}|${stage}|${d.deadline}`;
        if (sent[key]) continue;
        sent[key] = today;
        if (!perTrainer.has(s.trainerId)) perTrainer.set(s.trainerId, { name: s.trainerName || '', overdue: [], due_today: [], due_soon: [] });
        perTrainer.get(s.trainerId)[stage].push({ s, d });
      }
      for (const [trainerId, g] of perTrainer) {
        const parts = [];
        const line = (list, f) => list.slice(0, 5).map(f).join(' · ') + (list.length > 5 ? ` · +${list.length - 5} more` : '');
        if (g.overdue.length) parts.push(`Overdue: ${line(g.overdue, ({ s, d }) => `${s.name} (${s.course}, due ${fmt(d.deadline)}, ${d.progress}% done)`)}`);
        if (g.due_today.length) parts.push(`Due today: ${line(g.due_today, ({ s, d }) => `${s.name} (${s.course}, ${d.progress}% done)`)}`);
        if (g.due_soon.length) parts.push(`Due soon: ${line(g.due_soon, ({ s, d }) => `${s.name} (${s.course}, ${d.daysLeft} day${d.daysLeft === 1 ? '' : 's'} left, ${d.progress}% done)`)}`);
        if (!parts.length) continue;
        const n = g.overdue.length + g.due_today.length + g.due_soon.length;
        const title = g.overdue.length
          ? `${g.overdue.length} student${g.overdue.length === 1 ? ' has' : 's have'} crossed the course deadline`
          : g.due_today.length ? `${g.due_today.length} student${g.due_today.length === 1 ? "'s" : "s'"} course deadline is today`
            : `${n} student${n === 1 ? '' : 's'} near the course deadline`;
        await pushNotification({ audience: 'trainer', recipientId: trainerId, recipientName: g.name, type: 'alert', title, message: `${parts.join('\n')}\nDeadline = trainer allocation date + course length.`.slice(0, 1500), createdBy: 'ThoughtFlows Alerts' });
      }
      await AppSetting.findOneAndUpdate({ key: SENT_KEY }, { $set: { key: SENT_KEY, value: sent, updatedBy: 'system' } }, { upsert: true });
    } catch (e) { console.warn('[course-deadlines] trainer alerts failed:', e.message); }
  }

  async function leaderDigest() {
    try {
      if (istNowMin() < 9 * 60) return;
      const today = istDate();
      const last = await AppSetting.findOne({ key: DIGEST_KEY }).lean();
      if (last?.value === today) return;
      await AppSetting.findOneAndUpdate({ key: DIGEST_KEY }, { $set: { key: DIGEST_KEY, value: today, updatedBy: 'system' } }, { upsert: true });
      const rows = await deadlineRows();
      const overdue = rows.filter(({ d }) => d.daysLeft < 0);
      const soon = rows.filter(({ d }) => d.daysLeft >= 0 && stageOf(d));
      if (!overdue.length && !soon.length) return;
      const byTrainer = new Map();
      overdue.forEach(({ s }) => byTrainer.set(s.trainerName || s.trainerId, (byTrainer.get(s.trainerName || s.trainerId) || 0) + 1));
      const top = [...byTrainer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, c]) => `${t} ${c}`).join(' · ');
      await notifyTrainingLeaders({
        type: 'alert',
        title: `Course deadlines: ${overdue.length} overdue · ${soon.length} due soon`,
        message: `${overdue.length ? `Overdue by trainer: ${top}. ` : ''}${soon.length ? `${soon.length} more reach their deadline within a few days. ` : ''}Open Students by Branch → Course Deadline for the list.`,
        createdBy: 'ThoughtFlows Alerts'
      });
    } catch (e) { console.warn('[course-deadlines] leader digest failed:', e.message); }
  }

  if (process.env.NODE_ENV !== 'test') {
    const t = setInterval(() => { trainerRun(); leaderDigest(); }, 30 * 60 * 1000);
    if (t.unref) t.unref();
    const t0 = setTimeout(() => { trainerRun(); leaderDigest(); }, 2 * 60 * 1000);
    if (t0.unref) t0.unref();
  }
  return { trainerRun, leaderDigest };
}
