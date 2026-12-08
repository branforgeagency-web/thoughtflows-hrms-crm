// Bingo challenge maths (e.g. Kerala Christmas & New Year). For one HR, from the
// admissions they own and the fee receipts on those students:
//   dayAdmissions  most admissions on any single day in the window
//   streak         most admissions in any 5 consecutive days
//   fullFee        admissions where the full course fee is paid
//   referral       admissions whose source is a referral
//   newFee         fees received in the window from students admitted in the window
//   pendingFee     fees received in the window from students admitted before it
//   totalFee       newFee + pendingFee
//   target100/150  admissions in the window as % of the HR's monthly target
import { istDayKey } from '../constants/festivalOffers';

const dayOf = (s) => istDayKey(s.registeredAt || s.admissionDate || s.createdAt);
const addDays = (k, n) => {
  const d = new Date(`${k}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isFullFee = (s) => {
  const fee = Number(s.courseFee) || 0;
  const paid = Number(s.paidAmount) || 0;
  if (fee > 0) return paid >= fee;
  return /\b(paid|full)\b/i.test(String(s.feeStatus || '')) && !/part|pending/i.test(String(s.feeStatus || '')) && paid > 0;
};

export function bingoMetrics(offer, myStudents, target) {
  const { start, end } = offer;
  const inWin = (k) => k && k >= start && k <= end;
  const perDay = new Map();
  let fullFee = 0, referral = 0, admissions = 0, newFee = 0, pendingFee = 0;
  for (const s of myStudents) {
    const d = dayOf(s);
    const admittedIn = inWin(d);
    if (admittedIn) {
      admissions += 1;
      perDay.set(d, (perDay.get(d) || 0) + 1);
      if (isFullFee(s)) fullFee += 1;
      if (/refer/i.test(String(s.source || ''))) referral += 1;
    }
    const receipts = Array.isArray(s.receipts) ? s.receipts : [];
    if (receipts.length) {
      for (const r of receipts) {
        if (!inWin(istDayKey(r.date || r.at))) continue;
        const amt = Number(r.amount) || 0;
        if (admittedIn) newFee += amt;
        else if (d && d < start) pendingFee += amt;
      }
    } else if (admittedIn) {
      newFee += Number(s.paidAmount) || 0; // older / bulk records without receipts
    }
  }
  const dayAdmissions = perDay.size ? Math.max(...perDay.values()) : 0;
  let streak = 0;
  for (let k = start; k <= end; k = addDays(k, 1)) {
    let n = 0;
    for (let i = 0; i < 5; i += 1) n += perDay.get(addDays(k, i)) || 0;
    if (n > streak) streak = n;
  }
  const pct = target ? Math.round((admissions / target) * 100) : 0;
  return {
    admissions, dayAdmissions, streak, fullFee, referral, newFee, pendingFee,
    totalFee: newFee + pendingFee, target100: pct, target150: pct, targetPct: pct, target
  };
}

// Tasks done, reward reached and the next reward for one HR
export function bingoResult(offer, metrics) {
  const tasks = offer.tasks.map((t) => {
    const value = Number(metrics[t.key]) || 0;
    const noTarget = (t.unit === 'pct') && !metrics.target;
    return { ...t, value, done: !noTarget && value >= t.goal, noTarget, pct: noTarget ? 0 : Math.min(100, Math.round((value / t.goal) * 100)) };
  });
  const doneCount = tasks.filter((t) => t.done).length;
  const reward = [...offer.rewards].reverse().find((r) => doneCount >= r.tasks) || null;
  const next = offer.rewards.find((r) => doneCount < r.tasks) || null;
  return { tasks, doneCount, reward, amount: reward ? reward.amount : 0, next };
}
