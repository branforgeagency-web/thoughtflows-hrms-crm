// Follow-ups due today → notifications for the HR who owns the candidate.
//   1. One list a day, a minute or two after the HR starts work (staff who do not use
//      Start Work get it at 11 AM): "5 follow-ups due today · 2 overdue".
//   2. A reminder 5 minutes before each follow-up's own time. Several at the same time
//      go in one notification.
// Each one is claimed in the database before it is sent, so two servers (or a restart)
// never send it twice.
export const FOLLOWUP_TYPE = 'followup';
const EARLY_MIN = 5;
const LATE_MIN = 60; // server was down / time set a little in the past
const NO_ATTENDANCE_MIN = 11 * 60;

const plural = (n) => `${n} follow-up${n === 1 ? '' : 's'}`;
const line = (l) => [l.fullName, l.followUpTime, l.phone].filter(Boolean).join(' · ');
const listOf = (leads) => leads.slice(0, 5).map(line).join('\n') + (leads.length > 5 ? `\n+${leads.length - 5} more` : '');

// Is this follow-up's reminder due at this minute of the day?
export const reminderDue = (at, now) => at !== null && now >= at - EARLY_MIN && now <= at + LATE_MIN;

export function digestText(today, todayCount, overdueCount) {
  if (!todayCount && !overdueCount) return null;
  const title = todayCount ? `${plural(todayCount)} due today${overdueCount ? ` · ${overdueCount} overdue` : ''}` : `${plural(overdueCount)} overdue`;
  const more = todayCount > today.length ? `\n+${todayCount - today.length} more` : '';
  return { title, message: `${today.map(line).join('\n')}${more}\nOpen them from your Home page.`.trim() };
}
export const timedText = (leads) => (leads.length === 1
  ? { title: `Follow-up now: ${leads[0].fullName}`, message: [line(leads[0]), leads[0].course, leads[0].followUpNote].filter(Boolean).join('\n').slice(0, 400) }
  : { title: `${plural(leads.length)} due now`, message: listOf(leads) });

// d: { User, StudentLead, Attendance, staffQuery, dueCond, openCond, ownerOf, namesMatch, nameKey, parseTime, todayStr, nowMin, pushNotification, ready }
export function createFollowUpReminders(d) {
  const send = (u, text) => d.pushNotification({ audience: 'hr', recipientId: String(u._id), recipientName: u.name, type: FOLLOWUP_TYPE, ...text, createdBy: 'ThoughtFlows Reminders' });

  async function runDaily() {
    const today = d.todayStr();
    const [users, att] = await Promise.all([
      d.User.find({ $and: [d.staffQuery, { followUpDigestDate: { $ne: today } }] }).select('name branch').lean(),
      d.Attendance.find({ date: today, workStartTime: { $ne: null } }).select('employeeName').lean()
    ]);
    const working = new Set(att.map((a) => d.nameKey(a.employeeName)));
    let sent = 0;
    for (const u of users) {
      if (!u.name || (!working.has(d.nameKey(u.name)) && d.nowMin() < NO_ATTENDANCE_MIN)) continue;
      const claim = await d.User.updateOne({ _id: u._id, followUpDigestDate: { $ne: today } }, { $set: { followUpDigestDate: today } }, { timestamps: false });
      if (!claim.modifiedCount) continue;
      const due = d.dueCond(u.name, u.branch || '', 'today');
      const [list, todayCount, overdueCount] = await Promise.all([
        d.StudentLead.find(due).select('fullName phone followUpTime').sort({ createdAt: -1 }).limit(5).lean(),
        d.StudentLead.countDocuments(due),
        d.StudentLead.countDocuments(d.dueCond(u.name, u.branch || '', 'overdue'))
      ]);
      const text = digestText(list, todayCount, overdueCount);
      if (text) { await send(u, text); sent += 1; }
    }
    return sent;
  }

  async function runTimed() {
    const today = d.todayStr();
    const now = d.nowMin();
    const leads = (await d.StudentLead.find({ $and: [d.openCond(), { followUpDate: today, followUpTime: { $nin: [null, ''] } }] })
      .select('fullName phone course branch location followUpTime followUpNote followUpReminderKey counselorAssigned allocatedTo spokenBy counselor hrName').lean())
      .filter((l) => reminderDue(d.parseTime(l.followUpTime), now) && l.followUpReminderKey !== `${today} ${l.followUpTime}`);
    if (!leads.length) return 0;
    const users = await d.User.find(d.staffQuery).select('name branch').lean();
    const byUser = new Map();
    for (const l of leads) {
      const key = `${today} ${l.followUpTime}`;
      const claim = await d.StudentLead.updateOne({ _id: l._id, followUpReminderKey: { $ne: key } }, { $set: { followUpReminderKey: key } }, { timestamps: false });
      if (!claim.modifiedCount) continue;
      const owner = d.ownerOf(l);
      if (!owner) continue;
      const u = users.find((x) => d.nameKey(x.name) === d.nameKey(owner)) || users.find((x) => d.namesMatch(x.name, owner, x.branch || '', l.branch || l.location || ''));
      if (!u) continue;
      if (!byUser.has(String(u._id))) byUser.set(String(u._id), { u, leads: [] });
      byUser.get(String(u._id)).leads.push(l);
    }
    for (const { u, leads: mine } of byUser.values()) await send(u, timedText(mine));
    return byUser.size;
  }

  async function run() {
    await d.ready();
    await runDaily();
    await runTimed();
  }
  function start() {
    if (process.env.NODE_ENV === 'test') return;
    let running = false;
    const t = setInterval(async () => {
      if (running) return;
      running = true;
      try { await run(); } catch (e) { console.warn('[follow-up reminders]', e.message); } finally { running = false; }
    }, 60 * 1000);
    if (t.unref) t.unref();
  }
  return { runDaily, runTimed, start };
}
