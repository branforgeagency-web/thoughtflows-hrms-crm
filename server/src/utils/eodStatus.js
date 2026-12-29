// Who has submitted their EOD, for the Branch Head's EOD report.
// An EOD is saved under the name and email in the HR's login. The account's name can be
// spelled differently from that (renamed after login, an extra dot or space), so a report
// is matched by email first, then by name without dots, spaces or capitals.
const mailOf = (v) => String(v || '').trim().toLowerCase();
const nameKey = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

// closures: one day's submitted EODs · staff: [{ name, email }] → (name) => closure | null
export function closureFinder(closures = [], staff = []) {
  const byMail = new Map();
  const byName = new Map();
  closures.forEach((c) => {
    if (mailOf(c.counselorEmail)) byMail.set(mailOf(c.counselorEmail), c);
    if (nameKey(c.counselorName)) byName.set(nameKey(c.counselorName), c);
  });
  const mails = new Map(); // name → every login email with that name
  staff.forEach((u) => {
    const k = nameKey(u.name);
    if (k && mailOf(u.email)) mails.set(k, [...(mails.get(k) || []), mailOf(u.email)]);
  });
  return (name) => {
    const k = nameKey(name);
    if (!k) return null;
    const mail = (mails.get(k) || []).find((m) => byMail.has(m));
    return (mail && byMail.get(mail)) || byName.get(k) || null;
  };
}

// A stored Branch EOD with each employee's submitted status as it is now
export function withLiveSubmitted(sheet, find) {
  const employees = sheet.employees.map((e) => {
    const c = find(e.name);
    return c ? { ...e, submitted: true, submittedAt: c.submittedAt || e.submittedAt || null } : e;
  });
  return { ...sheet, employees, reportsSubmitted: employees.filter((e) => e.submitted).length };
}
