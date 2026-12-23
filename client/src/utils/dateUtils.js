// Helper utility for dynamic date, week, and roster calculations

export function getCurrentWeekScheduleDays() {
  const now = new Date();
  const currentDay = now.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  // Distance to Monday: if Sun (0), -6; else (1 - currentDay)
  const diffToMonday = currentDay === 0 ? -6 : 1 - currentDay;

  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday);

  const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const dayKeys = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

  return dayKeys.map((dayKey, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const dayNum = d.getDate();
    const monthStr = monthsShort[d.getMonth()];
    const dateStr = `${dayNum} ${monthStr}`;
    const isToday = d.toDateString() === now.toDateString();

    let timing = '10–7';
    let type = 'work';
    if (dayKey === 'SUN') {
      timing = 'Week Off';
      type = 'off';
    }

    return {
      dayKey,
      dayName: dayNames[idx],
      dateStr,
      fullDate: localDateKey(d),
      type,
      timing,
      ...(isToday ? { isToday: true } : {})
    };
  });
}

// The saved week doubles as the pattern for other weeks. Leave marked on one of its dates is
// for that date only, so the pattern uses the shift the day had before (same as the server).
export function rosterPatternDay(w) {
  if (!w || (w.timing !== 'On Leave' && !w.prevTiming)) return w || null;
  if (!w.prevTiming) return null;
  const { prevTiming, leaveType, ...rest } = w;
  const off = /week\s*-?\s*off/i.test(prevTiming);
  return { ...rest, timing: prevTiming, type: off ? 'off' : 'work', isOff: off };
}

// This week (Mon–Sun) of one roster record: the month roster for each date, else the
// saved week, else the default
export function rosterWeekOf(member) {
  const weekly = Array.isArray(member?.weeklySchedule) ? member.weeklySchedule : [];
  return getCurrentWeekScheduleDays().map((d) => {
    const month = member?.monthlySchedule?.[d.fullDate.slice(0, 7)];
    const hit = (Array.isArray(month) ? month.find((x) => x?.fullDate === d.fullDate) : null)
      || weekly.find((x) => x?.fullDate === d.fullDate)
      || rosterPatternDay(weekly.find((x) => String(x?.dayKey || x?.day || x?.dayName || '').trim().slice(0, 3).toUpperCase() === d.dayKey));
    if (!hit) return d;
    const isOff = hit.timing === 'Week Off' || hit.timing === 'On Leave' || hit.type === 'off' || Boolean(hit.isOff);
    return { ...d, timing: hit.timing || d.timing, type: isOff ? 'off' : 'work', isOff, ...(hit.leaveType ? { leaveType: hit.leaveType } : {}) };
  });
}

// Long breaks (e.g. 10 Dec to 20 Feb) in a roster record → [{ from, to }]
export const isLongBreakType = (t) => /long\s*break/i.test(String(t || ''));
export function longBreaksOf(member) {
  const dates = Object.values(member?.monthlySchedule || {}).flatMap((days) => (Array.isArray(days) ? days : []))
    .filter((d) => d?.timing === 'On Leave' && isLongBreakType(d.leaveType) && d.fullDate).map((d) => d.fullDate);
  const out = [];
  [...new Set(dates)].sort().forEach((d) => {
    const last = out[out.length - 1];
    if (last && new Date(d) - new Date(last.to) === 86400000) last.to = d; else out.push({ from: d, to: d });
  });
  return out;
}

export function getWeekRangeString() {
  const days = getCurrentWeekScheduleDays();
  const first = days[0];
  const last = days[days.length - 1];
  const year = new Date().getFullYear();
  return `${first.dateStr}–${last.dateStr} ${year}`;
}

export function getCurrentMonthYear() {
  const now = new Date();
  return now.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function getCurrentMonthName() {
  const now = new Date();
  return now.toLocaleDateString('en-US', { month: 'short' });
}

// Local (IST) calendar date as YYYY-MM-DD. toISOString() is UTC and rolls back
// to "yesterday" between 00:00 and 05:30 IST.
export function localDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getMonthDays(year, monthIndex) {
  const targetYear = typeof year === 'number' ? year : new Date().getFullYear();
  const targetMonth = typeof monthIndex === 'number' ? monthIndex : new Date().getMonth();
  const date = new Date(targetYear, targetMonth, 1);
  const days = [];
  const nowKey = localDateKey();
  const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayKeys = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  while (date.getMonth() === targetMonth) {
    const dKey = localDateKey(date);
    const dayOfWeek = date.getDay(); // 0 = Sun, 1 = Mon ...
    const dayKey = dayKeys[dayOfWeek];
    const isToday = dKey === nowKey;
    const dayNum = date.getDate();
    const monthStr = monthsShort[targetMonth];
    const dateStr = `${dayNum} ${monthStr}`;

    let timing = '10–7';
    let type = 'work';
    if (dayKey === 'SUN') {
      timing = 'Week Off';
      type = 'off';
    }

    days.push({
      dayKey,
      dayName: dayNames[dayOfWeek],
      dayNum,
      dateStr,
      fullDate: dKey,
      dayOfWeek,
      type,
      timing,
      isOff: type === 'off',
      ...(isToday ? { isToday: true } : {})
    });
    date.setDate(date.getDate() + 1);
  }
  return days;
}

export function getMonthWeeks(year, monthIndex) {
  const days = getMonthDays(year, monthIndex);
  const weeks = [];
  let currentWeek = [];
  days.forEach((d) => {
    currentWeek.push(d);
    // Break week on Sunday
    if (d.dayOfWeek === 0) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  });
  if (currentWeek.length > 0) {
    weeks.push(currentWeek);
  }
  return weeks;
}

// Employee shift timings used on every roster (HR & trainers)
export const SHIFT_OPTIONS = [
  { val: '8–5', label: '08:00 AM – 05:00 PM' },
  { val: '8:30–5:30', label: '08:30 AM – 05:30 PM' },
  { val: '9–6', label: '09:00 AM – 06:00 PM' },
  { val: '9:30–6:30', label: '09:30 AM – 06:30 PM' },
  { val: '10–7', label: '10:00 AM – 07:00 PM' }
];
