// Parses the training allocation sheet (S NO, STUDENT ID, NAME, CONTACT, COURSE,
// HR NAME, MAIL ID, …, BATCH TIMINGS, CONVERTED BATCH TIMINGS, BATCH TYPE,
// BRANCH, MOJ, DOJ, INTRODUCTION ALLOCATED TO, BATCH ALLOCATED TO, STATUS, REMARKS)
// into clean rows for the bulk trainer allocation upload. Pure functions — no React.
import { detectBranchFromText } from '../constants/branches.js';

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const normHeader = (h) => clean(h).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export const ALLOCATION_TEMPLATE_HEADERS = [
  'S NO', 'STUDENT ID', 'NAME', 'CONTACT', 'COURSE', 'HR NAME', 'MAIL ID', 'QUALIFICATION',
  'BATCH TIMINGS', 'CONVERTED BATCH TIMINGS', 'BATCH TYPE', 'BRANCH', 'MOJ', 'DOJ',
  'INTRODUCTION ALLOCATED TO', 'BATCH ALLOCATED TO', 'STATUS', 'REMARKS'
];

function columnKey(raw) {
  const h = normHeader(raw);
  if (!h || /^S ?NO$|^SL ?NO$|^SERIAL/.test(h)) return null;
  if (h === 'STUDENT ID' || h === 'ID') return 'studentId';
  if (['NAME', 'STUDENT NAME', 'CANDIDATE NAME', 'FULL NAME'].includes(h)) return 'name';
  if (/^(CONTACT|MOBILE|PHONE)/.test(h)) return 'phone';
  if (h === 'COURSE') return 'course';
  if (/^HR/.test(h) || /COUNSE/.test(h)) return 'hrName';
  if (/^(MAIL|EMAIL|E MAIL)/.test(h)) return 'email';
  if (/^CONVERTED/.test(h)) return 'converted';
  if (/^BATCH TIMING/.test(h) || h === 'TIMING' || h === 'TIMINGS') return 'timing';
  if (h === 'BATCH TYPE' || h === 'DAYS') return 'days';
  if (h === 'BRANCH') return 'branch';
  if (h === 'MOJ' || h === 'MONTH OF JOINING') return 'moj';
  if (h === 'DOJ' || h === 'DATE OF JOINING' || h === 'START DATE') return 'doj';
  if (/^INTRO/.test(h)) return 'intro';
  if (/^BATCH ALLOCATED|^ALLOCATED TRAINER|^TRAINER( NAME)?$|^ALLOCATED TO$/.test(h)) return 'trainerName';
  if (h === 'STATUS') return 'status';
  if (h === 'REMARKS' || h === 'REMARK') return 'remarks';
  return null;
}

// "9.30AM-11:30AM", "9:00 AM – 11:00 AM", "11:30AM-1:30PM" → { text, start, end } (minutes) or null
export function parseTiming(raw) {
  const s = clean(raw).toUpperCase().replace(/(\d)\.(\d{2})/g, '$1:$2');
  const toks = [...s.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/g)].filter((m) => Number(m[1]) <= 23).slice(0, 2);
  if (toks.length < 2) return null;
  const mins = (t, ap) => { let h = Number(t[1]) % 12; if (ap === 'PM') h += 12; return h * 60 + Number(t[2] || 0); };
  const endAp = toks[1][3] || '';
  const end = mins(toks[1], endAp);
  let start = mins(toks[0], toks[0][3] || endAp);
  if (!toks[0][3] && start > end) start = mins(toks[0], 'AM');
  if (end <= start || end - start > 300) return null; // e.g. 9:30AM-11:30PM (14 h) is a typo
  const fmt = (m) => { const h = Math.floor(m / 60); const mm = String(m % 60).padStart(2, '0'); return `${((h + 11) % 12) + 1}:${mm}${h >= 12 ? 'PM' : 'AM'}`; };
  return { text: `${fmt(start)}-${fmt(end)}`, start, end };
}

const fixEmail = (e) => {
  const v = clean(e).toLowerCase().replace(/\s+/g, '');
  if (!v) return { email: '', fixed: false };
  const m = v.match(/^([^@]+)@(gmail|yahoo|hotmail|outlook|rediffmail|ymail)(com|in|co\.in)$/);
  if (m) return { email: `${m[1]}@${m[2]}.${m[3]}`, fixed: true };
  return { email: v, fixed: false };
};

function parseDoj(doj, moj, year) {
  const d = clean(doj);
  if (!d) return '';
  const iso = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return d;
  let mon = -1;
  let day = 0;
  const a = d.match(/^([A-Za-z]{3,})\.?\s*(\d{1,2})/); // Sep 18
  const b = d.match(/^(\d{1,2})[\s\-/.]*([A-Za-z]{3,})/); // 18 Sep / 18-Sep
  const c = d.match(/^(\d{1,2})[\-/.](\d{1,2})(?:[\-/.](\d{2,4}))?$/); // 18/09/2026
  if (a) { mon = MONTHS.indexOf(a[1].slice(0, 3).toUpperCase()); day = Number(a[2]); }
  else if (b) { mon = MONTHS.indexOf(b[2].slice(0, 3).toUpperCase()); day = Number(b[1]); }
  else if (c) { day = Number(c[1]); mon = Number(c[2]) - 1; if (c[3]) year = c[3].length === 2 ? 2000 + Number(c[3]) : Number(c[3]); }
  if (mon < 0 && moj) mon = MONTHS.indexOf(clean(moj).slice(0, 3).toUpperCase());
  if (mon < 0 || !day || day > 31) return '';
  return `${year}-${String(mon + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseAllocationRows(table, { year = new Date().getFullYear() } = {}) {
  const rows = (table || []).map((r) => (r || []).map((c) => String(c ?? '')));
  const headerIdx = rows.findIndex((r) => r.some((c) => /STUDENT\s*ID/i.test(c)) || (r.some((c) => /^NAME$/i.test(clean(c))) && r.some((c) => /CONTACT|MOBILE/i.test(c))));
  if (headerIdx < 0) throw new Error('Header row not found — keep the header row (STUDENT ID, NAME, CONTACT, COURSE, …) at the top.');
  const map = rows[headerIdx].map(columnKey);
  if (!map.includes('name') && !map.includes('studentId')) throw new Error('The sheet needs a STUDENT ID or NAME column.');
  const out = [];
  rows.slice(headerIdx + 1).forEach((cells, i) => {
    if (!cells.some((c) => clean(c))) return;
    const r = {};
    map.forEach((k, idx) => { if (k && r[k] === undefined) r[k] = clean(cells[idx]); });
    if (!r.name && !r.studentId && !r.phone) return;
    const warnings = [];
    const errors = [];

    const phones = [...new Set(String(r.phone || '').split(/[\/,;|]+/).map((p) => p.replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10))];
    const { email, fixed } = fixEmail(r.email);
    if (fixed) warnings.push(`Email corrected to ${email}`);

    // Mode / branch: BRANCH column is the latest decision; CONVERTED BATCH TIMINGS is the fallback
    const conv = String(r.converted || '').toUpperCase();
    const br = String(r.branch || '').toUpperCase();
    const convMode = /OFFLINE|CLASS/.test(conv) ? 'Classroom' : /ONLINE/.test(conv) ? 'Online' : '';
    const brMode = br ? (/ONLINE/.test(br) ? 'Online' : 'Classroom') : '';
    const mode = brMode || convMode || 'Online';
    if (brMode && convMode && brMode !== convMode) warnings.push(`Converted timing says ${convMode === 'Classroom' ? 'offline' : 'online'} but BRANCH says ${r.branch} — using ${mode}`);
    let branch = '';
    if (mode === 'Classroom') {
      branch = detectBranchFromText(r.branch) || detectBranchFromText(r.converted) || clean(r.branch);
      const convBranch = detectBranchFromText(r.converted);
      if (convBranch && branch && convBranch !== branch) warnings.push(`Converted timing branch (${convBranch}) differs from BRANCH (${branch})`);
      if (!branch) errors.push('Offline student with no branch');
    }
    const days = /WEEK\s*END/.test(`${String(r.days || '').toUpperCase()} ${conv}`) ? 'Weekends' : 'Weekdays';

    const t = parseTiming(r.timing);
    if (!clean(r.timing)) errors.push('No batch timing');
    else if (!t) errors.push(`Batch timing "${r.timing}" is not a valid time range`);

    const startDate = parseDoj(r.doj, r.moj, year);
    const note = [r.intro && `Intro: ${r.intro}`, r.status && `Status: ${r.status}`, r.remarks].filter(Boolean).join(' · ');

    out.push({
      rowNo: headerIdx + i + 2,
      studentId: clean(r.studentId).toUpperCase(),
      name: clean(r.name),
      phone: phones.join(' / '),
      phones,
      email,
      course: clean(r.course),
      hrName: clean(r.hrName),
      trainerName: clean(r.trainerName),
      timing: t ? t.text : clean(r.timing),
      timingRaw: clean(r.timing),
      timingOk: Boolean(t),
      days,
      mode,
      branch,
      startDate,
      note,
      warnings,
      errors
    });
  });
  return out;
}

export { parseTiming as parseClassTiming };
