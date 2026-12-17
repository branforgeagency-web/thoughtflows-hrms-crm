// Admitted student → ThoughtFlows Registration Form (2-page A4 PDF), built on the
// server from the student record and stored in S3 (utils/registrationFormStore.js).
// Page 1: registration details in numbered sections. Page 2: terms & conditions.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { jsPDF } from 'jspdf';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'registration');
let images = null;
const loadImages = () => {
  if (!images) {
    const read = (f) => `data:image/png;base64,${fs.readFileSync(path.join(ASSETS, f)).toString('base64')}`;
    images = { logo: read('tf-reg-logo.png'), avatar: read('tf-reg-avatar.png') };
  }
  return images;
};
// Bump when the layout or terms change: every stored form is regenerated
export const REGISTRATION_FORM_VERSION = 'v4-2026-12-17';

// Brand colours
const TEAL = [0, 137, 160];
const TEAL_DARK = [0, 104, 122];
const TEAL_SOFT = [230, 245, 248];
const NAVY = [14, 50, 102];
const INK = [30, 41, 59];
const MUTED = [100, 116, 139];
const LINE = [203, 213, 225];
const WHITE = [255, 255, 255];

const COURSES = [
  ['MCT', /(^|[^A-Z])MCT\b/i], ['AMCT', /\bAMCT\b/i], ['CPC', /\bCPC\b/i], ['CCS', /\bCCS\b/i],
  ['CPMA', /\bCPMA\b/i], ['CIC', /\bCIC\b/i], ['ED', /(^|[^A-Z])ED\b|emergency/i], ['E/M', /\bE\s*\/\s*M\b|\bE&M\b|evaluation/i],
  ['IP-DRG', /IP[\s-]*DRG|\bDRG\b/i], ['SURGERY', /surg/i], ['COC', /\bCOC\b/i]
];

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const toDate = (v) => {
  if (!v) return null;
  const s = String(v);
  let d;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) d = new Date(`${s.slice(0, 10)}T00:00:00`);
  else if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(s)) { const [a, b, c] = s.split(/[/-]/).map(Number); d = new Date(c, b - 1, a); } // DD/MM/YYYY
  else d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtDate = (v) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : str(v);
};
const fmtPhone = (phone) => {
  const d = str(phone).replace(/\D/g, '');
  const ten = d.length > 10 ? d.slice(-10) : d;
  return ten.length === 10 ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : str(phone);
};
const sourceKey = (src) => {
  const s = str(src).toLowerCase();
  if (!s) return { key: '', other: '' };
  if (/insta|facebook|\bfb\b|youtube|social|meta|whatsapp|linkedin|ads?\b|telegram/.test(s)) return { key: 'social', other: '' };
  if (/refer|word|friend|relative|alumni|student|walk/.test(s)) return { key: 'word', other: '' };
  if (/google|website|web|online|justdial|search|sulekha|naukri|indeed/.test(s)) return { key: 'online', other: '' };
  return { key: 'others', other: str(src) };
};
const isOnline = (mode) => /online/i.test(str(mode));
const isOffline = (mode) => /offline|class\s*room|classroom|direct/i.test(str(mode));

const BASIC_TERMS = [
  'The duration for Basic medical coding training is 45 days; it depends on the candidate.',
  'The candidate should pay the second installment after 15 days from the date of joining.',
  'The full training fee has to be paid before the completion of the syllabus.',
  'Once the syllabus is completed, the candidate has to take all Practice exams.',
  'Question papers are not allowed to be taken outside.',
  'The candidate has to complete and clear the mock interviews at Thought Flows before being sent to a company.',
  "If the candidate isn't able to clear the mock interview, the institute can't send the candidate to a company until the interview is cleared, based on certain conditions which will vary.",
  'If the candidate skipped classes, they can attend them in the next batch.',
  "At any cost the training fee can't be refunded if the candidate discontinued or is not able to clear the interview, but our innovative training helps you clear it and get the job; it is also based on the student's interest towards the job.",
  'If the candidate wants placement in a specific location, they have to wait for the openings.',
  "If the candidate got selected in any one of the companies, we won't refer them to other companies.",
  'Due to any uncertainties, if the candidate discontinued the course, the amount will **NOT BE REFUNDABLE** under any circumstances.'
];
const SPECIALTY_TERMS = [
  'The duration of Specialty Training varies from 7 days to 15 days based on the candidate.',
  'Once training is completed, the candidate has to take all practice exams and live charts.',
  'The candidate has to clear the mock interviews at Thought Flows before being sent to the companies.',
  "If the candidate isn't able to clear the mock interview, the institute can't send the candidate to a company until the interview is cleared, based on certain conditions which will vary.",
  'We will refer you to companies based on openings in any location; selection is purely based on the candidate\'s performance at the interview.',
  'Job location is not decided by Thought Flows; it depends on openings.',
  "At any cost the training fee can't be refunded if the candidate discontinued or is not able to clear the interview, but our innovative training helps you clear it and get the job; it is also based on the student's interest towards the job.",
  "Once the candidate joins any one company, Thought Flows won't be responsible for any change to other jobs after that.",
  'Due to any uncertainties, if the candidate discontinued the course, the amount will **NOT BE REFUNDABLE** under any circumstances.'
];

export const registrationFormFileName = (s = {}) => {
  const safe = (v) => str(v).replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_');
  return `Registration_Form_${safe(s.name) || 'Student'}${s.studentId ? `_${safe(s.studentId)}` : ''}.pdf`;
};

// → Buffer (application/pdf)
export function buildRegistrationFormPdf(student) {
  const { logo, avatar } = loadImages();
  const s = student || {};
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210; const H = 297; const M = 14; // page, margin
  const CW = W - 2 * M;
  const regDate = s.registeredAt || s.admissionDate || s.createdAt;

  // ---------- helpers ----------
  const font = (style = 'normal', size = 9, color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const fill = (c) => doc.setFillColor(...c);
  const stroke = (c, w = 0.3) => { doc.setDrawColor(...c); doc.setLineWidth(w); };
  const fit = (t, maxW) => { let o = str(t); if (!o) return ''; const full = o; while (o.length > 1 && doc.getTextWidth(o) > maxW) o = o.slice(0, -1); return o === full ? o : `${o.slice(0, -1)}…`; };
  const drawSignature = (dataUrl, x, y, w, h) => {
    const src = str(dataUrl);
    if (!src.startsWith('data:image/')) return false;
    const fmt = /image\/jpe?g/i.test(src) ? 'JPEG' : 'PNG';
    try { doc.addImage(src, fmt, x, y, w, h, undefined, 'FAST'); return true; } catch (_) { return false; }
  };

  const topBand = () => { fill(TEAL); doc.rect(0, 0, W, 4, 'F'); fill(NAVY); doc.rect(0, 4, W, 1.2, 'F'); };
  const footer = (page) => {
    fill(TEAL_SOFT); doc.rect(0, H - 13, W, 13, 'F');
    fill(TEAL); doc.rect(0, H - 13, W, 0.8, 'F');
    font('bold', 7.5, TEAL_DARK);
    doc.text('THOUGHT FLOWS  ·  NO:1 MEDICAL CODING ACADEMY', M, H - 5.5);
    font('normal', 7.5, MUTED);
    doc.text([str(s.studentId) && `Student ID ${str(s.studentId)}`, `Page ${page} of 2`].filter(Boolean).join('   ·   '), W - M, H - 5.5, { align: 'right' });
  };
  const sectionTitle = (num, title, y) => {
    fill(TEAL); doc.circle(M + 3, y - 1.3, 3, 'F');
    font('bold', 8, WHITE); doc.text(String(num), M + 3, y - 0.2, { align: 'center' });
    font('bold', 10.5, NAVY); doc.text(title, M + 8.5, y);
    stroke(LINE, 0.3); doc.line(M + 10 + doc.getTextWidth(title), y - 1.3, W - M, y - 1.3);
    return y + 6;
  };
  // Label above, value below, underline
  const field = (lbl, val, x, y, w, lines = 1) => {
    font('bold', 6.8, MUTED); doc.text(lbl.toUpperCase(), x, y);
    font('bold', 9.8, INK);
    if (lines > 1) {
      const ls = doc.splitTextToSize(str(val) || ' ', w).slice(0, lines);
      doc.text(ls, x, y + 5.2, { lineHeightFactor: 1.3 });
    } else doc.text(fit(val, w), x, y + 5.2);
    stroke(LINE, 0.3);
    const ly = y + 7 + (lines - 1) * 4.4;
    doc.line(x, ly, x + w, ly);
    return ly;
  };
  // Pill chip — selected = teal with tick
  const chip = (text, x, y, on, minW = 0) => {
    font('bold', 8, on ? WHITE : INK);
    const w = Math.max(minW, doc.getTextWidth(text) + (on ? 11 : 7));
    if (on) { fill(TEAL); stroke(TEAL, 0.3); doc.roundedRect(x, y, w, 7, 3.5, 3.5, 'FD'); }
    else { fill(WHITE); stroke(LINE, 0.35); doc.roundedRect(x, y, w, 7, 3.5, 3.5, 'FD'); }
    if (on) {
      stroke(WHITE, 0.55);
      doc.line(x + 3, y + 3.6, x + 4.3, y + 4.9); doc.line(x + 4.3, y + 4.9, x + 6.6, y + 2.2);
      doc.text(text, x + 8, y + 4.7);
    } else doc.text(text, x + w / 2, y + 4.7, { align: 'center' });
    return x + w;
  };
  const chipRow = (items, x, y, maxX, gap = 2.5) => {
    let cx = x; let cy = y;
    items.forEach(([t, on]) => {
      font('bold', 8);
      const w = doc.getTextWidth(t) + (on ? 11 : 7);
      if (cx + w > maxX) { cx = x; cy += 9; }
      cx = chip(t, cx, cy, on) + gap;
    });
    return cy + 7;
  };

  // ======================= PAGE 1 =======================
  topBand();
  doc.addImage(logo, 'PNG', M - 1, 10, 60, 25.4, 'tf-logo', 'FAST');
  font('bold', 8, TEAL_DARK); doc.text('ADMISSION', W - M, 16, { align: 'right' });
  font('bold', 20, NAVY); doc.text('Registration Form', W - M, 25, { align: 'right' });
  const metaParts = [str(s.studentId) && `ID: ${str(s.studentId)}`, regDate && `Date: ${fmtDate(regDate)}`, str(s.branch) && `Branch: ${str(s.branch)}`].filter(Boolean);
  if (metaParts.length) {
    font('bold', 7.5, TEAL_DARK);
    const meta = metaParts.join('   |   ');
    const mw = doc.getTextWidth(meta) + 8;
    fill(TEAL_SOFT); doc.roundedRect(W - M - mw, 29, mw, 6.5, 3.2, 3.2, 'F');
    doc.text(meta, W - M - 4, 33.3, { align: 'right' });
  }

  // Section 1 — personal details (with photo)
  let y = sectionTitle(1, 'Personal Details', 47);
  const PW = 34; const PH = 42; const px = W - M - PW;
  fill(TEAL); doc.roundedRect(px, y - 2, PW, PH, 3, 3, 'F');
  doc.addImage(avatar, 'PNG', px + 4, y + 1, PW - 8, (PW - 8) * (354 / 286), 'tf-avatar', 'FAST');
  font('bold', 6.5, WHITE); doc.text('AFFIX PHOTO', px + PW / 2, y + PH - 4, { align: 'center' });
  const LW = px - M - 6; // left area width
  const half = (LW - 6) / 2;
  field('Full name', s.name, M, y + 2, LW);
  field("Father's name", s.fatherName, M, y + 14, half);
  field('Date of birth', s.dob ? fmtDate(s.dob) : '', M + half + 6, y + 14, half);
  field('Mobile number', fmtPhone(s.phone || s.whatsappNumber), M, y + 26, half);
  field('Insta ID', s.instaId || s.facebookId, M + half + 6, y + 26, half);
  y += 41;
  field('Email ID', s.email, M, y + 2, CW);
  field('Address', s.address, M, y + 14, CW, 2);
  y += 34;

  // Section 2 — education & work
  y = sectionTitle(2, 'Education & Work', y);
  const h2 = (CW - 6) / 2;
  field('Education', s.qualification, M, y + 2, h2);
  field('Year of passout', s.passoutYear, M + h2 + 6, y + 2, h2);
  field('College', s.college || s.collegeCompany, M, y + 14, h2);
  field('Company', s.company, M + h2 + 6, y + 14, h2);
  y += 31;

  // Section 3 — course
  y = sectionTitle(3, 'Course Details', y);
  font('bold', 6.8, MUTED); doc.text('COURSE TYPE', M, y + 2);
  chip('ONLINE', M, y + 4, isOnline(s.mode), 24);
  chip('OFFLINE', M + 27, y + 4, isOffline(s.mode), 24);
  font('bold', 6.8, MUTED); doc.text('COURSE', M + 60, y + 2);
  const course = str(s.course);
  const picked = COURSES.map(([n, rx]) => [n, rx.test(course)]);
  const anyCourse = picked.some(([, on]) => on);
  const courseEnd = chipRow([...picked, [course && !anyCourse ? `OTHERS: ${course}` : 'OTHERS', Boolean(course && !anyCourse)]], M + 60, y + 4, W - M);
  y = Math.max(y + 11, courseEnd) + 8;

  // Section 4 — batch preferences
  y = sectionTitle(4, 'Batch Preferences', y);
  field('Preferred class timings', s.batchTiming, M, y + 2, h2);
  font('bold', 6.8, MUTED); doc.text('BATCH TYPE', M + h2 + 6, y + 2);
  const bt = str(s.batchType).toLowerCase();
  let cx = chip('Weekdays', M + h2 + 6, y + 3.5, /weekday/.test(bt)) + 2.5;
  cx = chip('Weekends', cx, y + 3.5, /weekend/.test(bt)) + 2.5;
  chip('Both', cx, y + 3.5, /both/.test(bt));
  y += 18;

  // Section 5 — source
  y = sectionTitle(5, 'How did you come to know about Thought Flows?', y);
  const src = sourceKey(s.source);
  y = chipRow([['Social Media', src.key === 'social'], ['Word of Mouth', src.key === 'word'], ['Online', src.key === 'online'], [src.other ? `Others: ${src.other}` : 'Others (Specify)', src.key === 'others']], M, y, W - M) + 10;

  // Signature panel
  const sy = Math.max(y, 236);
  fill(TEAL_SOFT); doc.roundedRect(M, sy, CW, 38, 3, 3, 'F');
  const col = (CW - 12) / 3;
  const sig = (lbl, val, x) => {
    font('bold', 9.8, INK); if (val) doc.text(fit(val, col - 4), x, sy + 23);
    stroke(NAVY, 0.35); doc.line(x, sy + 26, x + col - 4, sy + 26);
    font('bold', 6.8, MUTED); doc.text(lbl.toUpperCase(), x, sy + 30.5);
  };
  font('bold', 8, NAVY); doc.text('Confirmation', M + 5, sy + 7);
  font('normal', 7.5, MUTED); doc.text('I confirm that the details given above are true and correct.', M + 5, sy + 11.5);
  sig('Date', regDate ? fmtDate(regDate) : '', M + 5);
  sig('Place', s.branch, M + 5 + col + 1);
  const sigX = M + 5 + 2 * (col + 1);
  sig('Student signature', '', sigX);
  drawSignature(s.studentSignature, sigX + 2, sy + 13, 36, 12);
  footer(1);

  // ======================= PAGE 2 =======================
  doc.addPage();
  topBand();
  doc.addImage(logo, 'PNG', M - 1, 10, 47, 19.9, 'tf-logo', 'FAST');
  font('bold', 8, TEAL_DARK); doc.text('PLEASE READ CAREFULLY', W - M, 16, { align: 'right' });
  font('bold', 18, NAVY); doc.text('Terms & Conditions', W - M, 24.5, { align: 'right' });

  // numbered list with **bold** parts
  const para = (text, x, yy, maxW, size = 8.3, lh = 3.85) => {
    const words = [];
    text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
      const bold = part.startsWith('**');
      part.replace(/\*\*/g, '').split(/\s+/).filter(Boolean).forEach((w) => words.push({ w, bold }));
    });
    let px2 = x; let py = yy;
    doc.setFontSize(size);
    words.forEach(({ w, bold }) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setTextColor(...(bold ? [190, 18, 60] : INK));
      const ww = doc.getTextWidth(w); const sp = doc.getTextWidth(' ') * 1.15;
      if (px2 > x && px2 + ww > x + maxW) { px2 = x; py += lh; }
      doc.text(w, px2, py);
      px2 += ww + sp;
    });
    return py + lh;
  };
  const termsBlock = (title, sub, terms, yy) => {
    // measure first
    const startY = yy;
    let ty = yy + 17;
    const measure = () => { let m = ty; terms.forEach((t) => { doc.setFontSize(8.3); m += doc.splitTextToSize(t.replace(/\*\*/g, ''), CW - 18).length * 3.85 + 1.6; }); return m; };
    const endY = measure() + 1;
    stroke(LINE, 0.3); fill(WHITE); doc.roundedRect(M, startY, CW, endY - startY, 3, 3, 'FD');
    fill(TEAL); doc.roundedRect(M, startY, 2.2, endY - startY, 1.1, 1.1, 'F');
    font('bold', 10, NAVY); doc.text(title, M + 6, startY + 6.5);
    font('normal', 7.3, MUTED); doc.text(sub, M + 6, startY + 10.3);
    terms.forEach((t, i) => {
      font('bold', 7.5, TEAL_DARK); doc.text(`${i + 1}.`, M + 10, ty, { align: 'right' });
      ty = para(t, M + 12, ty, CW - 18) + 1.6;
    });
    return endY;
  };
  y = termsBlock('Basic Medical Coding Training & Certification Training', 'Applies to the basic course (45 days)', BASIC_TERMS, 35);
  y = termsBlock('Specialty Training', 'Applies to specialty courses (7–15 days)', SPECIALTY_TERMS, y + 5);

  // Declaration
  const dy = Math.max(y + 6, 232);
  fill(TEAL_SOFT); doc.roundedRect(M, dy, CW, H - 13 - 6 - dy, 3, 3, 'F');
  stroke(TEAL, 0.5); fill(WHITE); doc.roundedRect(M + 5, dy + 5, 5, 5, 1, 1, 'FD');
  if (str(s.studentSignature).startsWith('data:image/')) {
    stroke(TEAL_DARK, 0.6);
    doc.line(M + 6.1, dy + 7.6, M + 7.2, dy + 8.8);
    doc.line(M + 7.2, dy + 8.8, M + 9.0, dy + 6.2);
  }
  font('bold', 9, NAVY); doc.text('I have read and agree to the terms and conditions above.', M + 13, dy + 8.8);
  font('normal', 7.5, MUTED);
  doc.text(`Student: ${str(s.name) || '____________________'}${str(s.course) ? `   ·   Course: ${str(s.course)}` : ''}`, M + 13, dy + 13.3);
  const c2 = (CW - 12) / 2;
  const sl = (lbl, x) => { stroke(NAVY, 0.35); doc.line(x, dy + 30, x + c2 - 6, dy + 30); font('bold', 6.8, MUTED); doc.text(lbl.toUpperCase(), x, dy + 34.5); };
  sl('Student signature & date', M + 5);
  if (drawSignature(s.studentSignature, M + 7, dy + 16, 39, 13) && regDate) {
    font('bold', 8.5, INK);
    doc.text(fmtDate(regDate), M + 49, dy + 27);
  }
  sl('Authorised signatory (Thought Flows)', M + 5 + c2 + 2);
  footer(2);

  return Buffer.from(doc.output('arraybuffer'));
}
