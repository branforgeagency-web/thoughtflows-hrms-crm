// Matching rules for "Match with portal" (branch MIS sheet → admitted students).
// Pure functions only: no database, so they can be tested on their own.
const S = (v) => String(v ?? '').trim();
export const last10 = (v) => { const d = S(v).replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
const letters = (v) => S(v).toLowerCase().replace(/[^a-z]/g, '');

// "AMCT", "AMCT Intermediate (Classroom)" and "AMCT -INTERMEDIATE" are one course family;
// "CPC", "CPC - Certified Professional Coder" and "CPC Fast track" are another.
export function courseFamily(course) {
  const u = S(course).toUpperCase().replace(/\([^)]*\)/g, ' ');
  if (/AMCT|\bMCT\b/.test(u)) return 'AMCT';
  const code = (u.split(/\s+[-–—]\s*|\s*·\s*/)[0] || u)
    .replace(/\b(ONLY|COURSE|CODING|ONLINE|OFFLINE|CLASSROOM|FAST\s*TRACK|FASTRACK|CRASH)\b/g, ' ')
    .replace(/[^A-Z0-9]/g, '');
  if (['EM', 'ENM', 'EMIPOP'].includes(code)) return 'EM';
  return code;
}

// Same person written differently: "S KAVIYA" / "Kaviya S", "LOHITHA" / "P.Lohitha"
export function sameName(a, b) {
  const x = letters(a); const y = letters(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (s.length >= 4 && l.includes(s)) return true;
  const words = (v) => S(v).toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
  const wb = words(b);
  return words(a).some((w) => wb.includes(w));
}

const samePhone = (row, st) => {
  const want = [row.phone, row.whatsappNumber].map(last10).filter(Boolean);
  return [st.phone, st.whatsappNumber].map(last10).filter(Boolean).some((p) => want.includes(p));
};

// row = one sheet row, candidates = portal students with the same phone or email.
// → { status: 'new' | 'match' | 'check', student, reason }
export function matchRow(row, candidates = []) {
  const people = candidates.filter((st) => sameName(row.name, st.name));
  const fam = courseFamily(row.course);
  if (!people.length) {
    if (candidates.some((st) => samePhone(row, st) && courseFamily(st.course) === fam)) {
      return { status: 'check', reason: `Same phone and course as ${candidates[0].name} (${candidates[0].studentId}), but a different name` };
    }
    return { status: 'new' };
  }
  const same = people.filter((st) => courseFamily(st.course) === fam);
  if (same.length === 1) return { status: 'match', student: same[0] };
  if (same.length > 1) {
    return { status: 'check', reason: `Already in the portal ${same.length} times for this course: ${same.map((s) => s.studentId).join(', ')}` };
  }
  // Same Student ID but another course name → probably a typing difference, not a second course
  const id = S(row.studentId).toUpperCase();
  const byId = id && people.find((st) => S(st.studentId).toUpperCase() === id);
  if (byId) return { status: 'check', reason: `Course differs: sheet "${row.course}", portal "${byId.course}" (${byId.studentId})` };
  return { status: 'new', reason: `Another course for ${people[0].name} (already has ${people.map((s) => s.course).join(', ')})` };
}

// Same first name, settled by the academy:
//   Vishnupriya (DSNR, Saravanampatti and Trivandrum sheets) is one person
//   Gayathri of DSNR has left and is not Gayathri B of Saravanampatti
//   Priyanka of the Vizag sheet is Bhanu Priyanka, not Priyanka of DSNR
const KNOWN_HR = [
  { name: /^vishnupriya/, login: 'Vishnupriya DSNR' },
  { name: /^gayathri$/, branch: /dilsuk|dsnr/i, saveAs: 'Gayathri DSNR' },
  { name: /^priyanka$/, branch: /vizag|visakh/i, login: 'Bhanu Priyanka' }
];

// The staff member a sheet's HR name means. A name shared by HRs of several
// branches is settled only by the branch chosen for the sheet.
// staff = [{ name, branchKey }] → { user } or { problem }
export function pickHr(sheetName, staff = [], branchKey = '', branchName = '') {
  const n = letters(sheetName);
  if (!n) return { problem: 'HR name is blank in the sheet' };
  // Names the academy has confirmed (22 Dec 2026)
  const known = KNOWN_HR.find((k) => k.name.test(n) && (!k.branch || k.branch.test(branchName)));
  if (known?.login) {
    const user = staff.find((u) => letters(u.name) === letters(known.login));
    return user ? { user } : { noLogin: true, problem: `No active HR login named "${known.login}"` };
  }
  if (known?.saveAs) return { user: { name: known.saveAs, branch: branchName, branchKey }, shared: true, left: true };
  const first = (v) => letters(S(v).split(/[\s.\-_]+/)[0]);
  const tiers = [staff.filter((u) => letters(u.name) === n), staff.filter((u) => first(u.name) === n || letters(u.name) === first(sheetName))];
  for (const list of tiers) {
    if (!list.length) continue;
    // The only match works in another branch: probably a different person with the same
    // name (or an HR who left), so the sheet's students are never given to them
    if (list.length === 1) {
      if (branchKey && list[0].branchKey && list[0].branchKey !== branchKey) {
        return { noLogin: true, problem: `"${S(sheetName)}" has no login in this branch (found ${list[0].name} in ${list[0].branch || list[0].branchKey})` };
      }
      return { user: list[0] };
    }
    const here = branchKey ? list.filter((u) => u.branchKey === branchKey) : [];
    if (here.length === 1) return { user: here[0], shared: true };
    return { problem: `${list.length} staff match "${S(sheetName)}": ${list.map((u) => u.name).join(', ')}` };
  }
  return { noLogin: true, problem: `No active HR login named "${S(sheetName)}"` };
}
