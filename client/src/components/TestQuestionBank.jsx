import React, { useCallback, useEffect, useMemo, useState } from 'react';
import SolutionVoice from './SolutionVoice';
import { ArrowLeft, Plus, Pencil, Trash2, Upload, X, Flag, CheckCircle2, AlertCircle, Search, SlidersHorizontal, ChevronLeft, ChevronRight, ChevronDown, RefreshCw, FileQuestion, Lightbulb, FileSpreadsheet, Download, History, FolderInput, FolderOutput, LayoutGrid, BookOpen, Send } from 'lucide-react';
import ShareQuestionsModal from './ShareQuestionsModal';
import {
  getQuestionBankMeta, getQuestionBank, deleteBankQuestion, setBankMarking, resolveBankQuestion,
  bulkUploadQuestions, getQuestionImports, undoQuestionImport, bankBulkAction,
  getTestSeriesList, createTestSeries, addTestToSeries, updateTestSeries
} from '../services/api';
import { readSpreadsheet, parseCsv } from './spreadsheetReader';
import RichText, { htmlToText } from './RichText';
import { parseQuestionText as parseFullQuestionFormat } from '../utils/questionPaste';
import { readWordQuestions } from '../utils/wordQuestions';
import QuestionEditor, { LANGUAGES } from './QuestionEditor';

// Question Bank: every Test Series question in one list (paged on the server,
// so 19,000+ questions stay quick), filtered by test, subject, topic, type,
// language, text and reported. Add / Edit open the full-page question editor.
// fixedTestId + onBack: opened from Test List → Action → Questions.
const LETTERS = 'abcdef';
const errOf = (e) => e?.response?.data?.error || e?.message || 'Something went wrong';
const numOr = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));

const blankQ = (defaults = {}) => ({
  q: '', options: ['', '', '', ''], answer: 0, marks: 1, negMarks: 0, bonusMarks: 0,
  qType: 'MCQ', topic: '', subject: '', language: 'English', hint: '', rationale: '', chapter: '',
  ...defaults
});

// Paste / .txt import. Works with the panel's own layout:
//   1. The phalanx is a:
//   a. Ligament
//   b. Tendon
//   c. Bone
//   d. Muscle
//   ANS: c
//   Solution: A phalanx is a digital bone …
// Also accepts "A) …" options, a * after the correct option, "Marks: +1, -0.25" and "Hint: …".
export function parseQuestionText(text, defaults = {}) {
  const out = [];
  let cur = null;
  let mode = 'q'; // q → opts → done, or sol (solution text, may run over several lines)
  const push = () => {
    if (cur && cur.q.trim() && cur.options.length >= 2) {
      cur.answerFound = cur.answer >= 0 && cur.answer < cur.options.length;
      if (!cur.answerFound) cur.answer = 0;
      if (cur.options.length === 2 && cur.options.every((o) => /^(true|false)$/i.test(o))) cur.qType = 'True/False';
      out.push(cur);
    }
    cur = null;
  };
  const start = (q) => { push(); cur = { ...blankQ(defaults), q, options: [], answer: -1 }; mode = 'q'; };
  String(text || '').split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line) { if (mode === 'sol') mode = 'done'; return; }
    const ans = line.match(/^ans(?:wer)?\s*[:.-]\s*\(?([a-fA-F])\)?\s*$/i);
    const sol = line.match(/^(?:solution|rationale|explanation)\s*[:.-]?\s*(.*)$/i);
    const hint = line.match(/^hint\s*[:.-]\s*(.*)$/i);
    const marks = line.match(/^marks?\s*[:.-]\s*\+?\s*([\d.]+)\s*(?:,\s*-\s*([\d.]+))?/i);
    const opt = line.match(/^\(?([a-fA-F])[).:-]\s+(.+)$/);
    const num = line.match(/^(?:q(?:uestion)?\s*)?\d+\s*[).:-]\s*(.+)$/i);
    if (cur && ans) { cur.answer = 'abcdef'.indexOf(ans[1].toLowerCase()); mode = 'done'; return; }
    if (cur && sol) { cur.rationale = sol[1].trim(); mode = 'sol'; return; }
    if (cur && hint) { cur.hint = hint[1].trim(); mode = 'done'; return; }
    if (cur && marks) { cur.marks = Number(marks[1]) || 1; if (marks[2]) cur.negMarks = Number(marks[2]) || 0; mode = 'done'; return; }
    if (cur && opt && (mode === 'q' || mode === 'opts')) {
      let o = opt[2].trim();
      if (/\*\s*$/.test(o)) { cur.answer = cur.options.length; o = o.replace(/\s*\*\s*$/, ''); }
      cur.options.push(o);
      mode = 'opts';
      return;
    }
    if (num) { start(num[1].trim()); return; }
    if (!cur || mode === 'done' || mode === 'opts') { start(line); return; }
    if (mode === 'sol') cur.rationale = `${cur.rationale} ${line}`.trim();
    else cur.q = `${cur.q}\n${line}`;
  });
  push();
  return out;
}

// Full question-bank text format (Question N · Q: · A–D · Correct Answer · Detailed
// Rationale · Why Other Options Are Wrong). Phase / Tags / Update-check lines are skipped.
const FULL_FORMAT_RX = /correct\s+answer\s*:|^\s*question\s+\d+\s*$/im;
// "Very Easy" / "Medium-Hard" … → the bank's Easy / Medium / Hard
const normDifficulty = (v) => {
  const t = String(v || '').toLowerCase();
  if (!t) return '';
  if (/hard/.test(t) && !/medium/.test(t)) return 'Hard';
  if (/medium|moderate/.test(t)) return 'Medium';
  if (/easy/.test(t)) return 'Easy';
  return '';
};
// "Respiratory" → "RESPIRATORY SYSTEM"
const systemTopic = (v) => { const t = String(v || '').trim().toUpperCase(); return !t ? '' : /SYSTEM/.test(t) ? t : `${t} SYSTEM`; };
const textToHtml = (v) => {
  const t = String(v || '');
  return /[<>&\n]/.test(t) ? `<span>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</span>` : t;
};
// Any pasted / .txt questions: the full format above, else the panel's own layout
export function parseAnyQuestionText(text, defaults = {}) {
  if (FULL_FORMAT_RX.test(String(text || ''))) {
    return parseFullQuestionFormat(text).map(({ chapter, audioRationaleUrl, system, subtopic, ...q }) => ({
      ...blankQ(defaults),
      q: textToHtml(q.q),
      options: q.options.map(textToHtml),
      answer: q.answer,
      answerFound: q.answerFound,
      marks: q.marks || 1,
      rationale: textToHtml(q.rationale),
      // "Subject: DIGESTIVE SYSTEM" at the top of a file is the body system → Topic.
      // The Subject column (e.g. ANATOMY AND PHYSIOLOGY) comes from the upload form,
      // unless the file has its own "Topic:" line too.
      subject: q.topic && q.subject && q.topic !== q.subject ? q.subject : (defaults.subject || ''),
      topic: q.topic || systemTopic(system) || q.subject || defaults.topic || '',
      difficulty: normDifficulty(q.difficulty),
      phase: q.phase || '',
      qType: 'MCQ'
    }));
  }
  return parseQuestionText(text, defaults);
}

// ---------- Bulk upload (Excel / CSV / text) ----------
// Column headers are matched loosely, e.g. "Question", "Option A".."Option E",
// "Answer" (A–E, 1–5 or the option text), "Solution", "Subject", "Topic",
// "Marks", "Negative Marks", "Difficulty", "Language", "Hint", "Type", "Test ID".
const COLS = [
  ['q', /^(question|questions|question text|question details|q)$/],
  ['a', /^(option ?a|opt ?a|a|option ?1|choice ?a)$/],
  ['b', /^(option ?b|opt ?b|b|option ?2|choice ?b)$/],
  ['c', /^(option ?c|opt ?c|c|option ?3|choice ?c)$/],
  ['d', /^(option ?d|opt ?d|d|option ?4|choice ?d)$/],
  ['e', /^(option ?e|opt ?e|e|option ?5|choice ?e)$/],
  ['f', /^(option ?f|opt ?f|f|option ?6|choice ?f)$/],
  ['answer', /^(answer|ans|correct|correct answer|correct option|key|answer key|right answer)$/],
  ['rationale', /^(solution|rationale|explanation|reason)$/],
  ['subject', /^(subject|section)$/],
  ['topic', /^(topic|chapter name|sub ?topic)$/],
  ['marks', /^(marks|mark|\+ ?ve|positive|positive marks|\+ ?marks)$/],
  ['negMarks', /^(negative|negative marks|neg|neg marks|- ?ve|- ?marks|minus)$/],
  ['bonusMarks', /^(bonus|bonus marks)$/],
  ['difficulty', /^(difficulty|difficulty level|level)$/],
  ['language', /^(language|lang)$/],
  ['hint', /^(hint)$/],
  ['qType', /^(type|question type|qtype)$/],
  ['testCode', /^(test ?id|test ?code)$/]
];
// Plain cell text with < or > would be read as formatting — keep it as text
const cellHtml = (v) => (/[<>]/.test(v) ? `<span>${v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</span>` : v);
const norm = (h) => String(h || '').toLowerCase().replace(/[_.]/g, ' ').replace(/\s+/g, ' ').trim();
const TEMPLATE = 'Question,Option A,Option B,Option C,Option D,Option E,Answer,Solution,Subject,Topic,Marks,Negative Marks,Difficulty,Language,Hint,Type,Test ID\n'
  + '"The phalanx is a:",Ligament,Tendon,Bone,Muscle,,C,"A phalanx is a digital bone found in the fingers and toes.",MOCK TEST,Anatomy,1,0,Easy,English,DOCQ,MCQ,\n';

function rowsToQuestions(rows) {
  const h = rows.findIndex((r) => (r || []).some((x) => String(x).trim()));
  if (h < 0 || rows.length < h + 2) return { questions: [], skipped: [], mapped: [] };
  const header = rows[h].map(norm);
  const at = {};
  COLS.forEach(([key, re]) => { const i = header.findIndex((h) => re.test(h)); if (i >= 0) at[key] = i; });
  const mapped = COLS.filter(([k]) => at[k] !== undefined).map(([k]) => k);
  if (at.q === undefined || at.a === undefined || at.b === undefined) {
    return { questions: [], skipped: [], mapped, headerError: 'The first row must have column names — at least "Question", "Option A", "Option B" and "Answer". Download the template to see all columns.' };
  }
  const questions = [];
  const skipped = [];
  rows.slice(h + 1).forEach((r = [], k) => {
    const row = h + k + 2; // spreadsheet row number
    const cell = (key) => (at[key] !== undefined ? String(r[at[key]] ?? '').trim() : '');
    const q = cell('q');
    if (!q && !cell('a')) return; // blank line
    const options = ['a', 'b', 'c', 'd', 'e', 'f'].map(cell);
    while (options.length && !options[options.length - 1]) options.pop();
    const ans = cell('answer');
    let answer = -1;
    if (/^[a-f]$/i.test(ans)) answer = 'abcdef'.indexOf(ans.toLowerCase());
    else if (/^\(?[a-f][).]?$/i.test(ans)) answer = 'abcdef'.indexOf(ans.replace(/[^a-f]/gi, '').toLowerCase());
    else if (/^option ?[a-f]$/i.test(ans)) answer = 'abcdef'.indexOf(ans.slice(-1).toLowerCase());
    else if (/^[1-6]$/.test(ans)) answer = Number(ans) - 1;
    else if (ans) answer = options.findIndex((o) => o.toLowerCase() === ans.toLowerCase());
    if (!q) { skipped.push({ row, error: 'Question is empty' }); return; }
    if (options.length < 2 || options.some((o) => !o)) { skipped.push({ row, error: 'Needs at least 2 options, with no gaps (A, B, C…)' }); return; }
    if (answer < 0 || answer >= options.length) { skipped.push({ row, error: `Answer "${ans}" does not match an option` }); return; }
    const type = cell('qType').toLowerCase();
    const isTF = /^(tf|t\/f|true ?\/ ?false|true false)$/.test(type) || (options.length === 2 && options.every((o) => /^(true|false)$/i.test(o)));
    const diff = cell('difficulty').toLowerCase();
    questions.push({
      row, q: cellHtml(q), options: options.map(cellHtml), answer,
      rationale: cellHtml(cell('rationale')), subject: cell('subject'), topic: cell('topic'),
      marks: numOr(cell('marks'), 1), negMarks: Math.abs(numOr(cell('negMarks'), 0)), bonusMarks: numOr(cell('bonusMarks'), 0),
      difficulty: diff ? diff[0].toUpperCase() + diff.slice(1) : '', language: cell('language') || 'English', hint: cell('hint'),
      qType: isTF ? 'True/False' : 'MCQ', testCode: cell('testCode').toUpperCase()
    });
  });
  return { questions, skipped, mapped };
}

// A question whose right answer is not marked is left out and listed, never saved with "A" as its answer
function checkAnswers(list, from = 0, where = '') {
  const questions = [];
  const skipped = [];
  list.forEach(({ answerFound, ...q }, i) => {
    const row = from + i + 1;
    if (answerFound === false) skipped.push({ row, error: `${where}No correct answer found for "${htmlToText(q.q).slice(0, 80)}". Add a line like "ANS: c" under its options` });
    else questions.push({ ...q, row });
  });
  return { questions, skipped };
}

// One Word file → { questions, skipped, mapped, notes }. Questions typed one below another, or a table with column names.
export async function readWordFileQuestions(file, from = 0, where = '') {
  const isSheet = (rows) => !rowsToQuestions(rows).headerError && rows.length > 1;
  const { text, sheets, pictures, old, answers } = await readWordQuestions(file, isSheet);
  const long = FULL_FORMAT_RX.test(text); // that format is made safe while reading
  const list = parseAnyQuestionText(text).map((q) => (long ? q : { ...q, q: cellHtml(q.q), options: q.options.map(cellHtml), rationale: cellHtml(q.rationale) }));
  const out = { ...checkAnswers(list, from, where), mapped: [], notes: [] };
  sheets.forEach((rows, k) => {
    const s = rowsToQuestions(rows);
    const label = sheets.length > 1 ? `Table ${k + 1}, ` : '';
    const base = from + (k ? out.questions.length + out.skipped.length : list.length);
    out.questions.push(...s.questions.map((q, i) => ({ ...q, row: base + i + 1 })));
    out.skipped.push(...s.skipped.map((x, i) => ({ row: base + s.questions.length + i + 1, error: `${where}${label}row ${x.row}: ${x.error}` })));
    if (!list.length) out.mapped = [...new Set([...out.mapped, ...s.mapped])];
  });
  if (answers > list.length) out.notes.push(`${where}${answers - list.length} answer line(s) had no readable question above them. Compare the count with your file before uploading.`);
  if (pictures) out.notes.push(`${where}${pictures} picture(s) in the Word file are not uploaded. Add them with Edit after uploading.`);
  if (!out.questions.length && !out.skipped.length) {
    throw new Error(old
      ? `No questions recognised in ${file.name}. In old .doc files, automatic numbers (1. and a.) cannot be read. Open it in Word, use File → Save As → Word Document (.docx), and upload that.`
      : `No questions recognised in ${file.name}. Use the "1. … / a. … / ANS: c" layout, or a table with column names. Download the Word template to see it.`);
  }
  return out;
}

const downloadWordTemplate = async () => {
  const { WORD_TEMPLATE } = await import('../utils/wordTemplate');
  const a = document.createElement('a');
  a.href = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${WORD_TEMPLATE}`;
  a.download = 'question-upload-template.docx';
  a.click();
};

const CHUNK = 500;
const downloadCsv = (name, lines) => {
  const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

function BulkUploadModal({ tests, maxPerTest, testId: initialTestId, onClose, onDone }) {
  const [parsed, setParsed] = useState(null); // { questions, skipped, mapped, source }
  const [parseError, setParseError] = useState('');
  const [reading, setReading] = useState(false);
  const [text, setText] = useState('');
  const [target, setTarget] = useState(initialTestId && initialTestId !== 'none' ? initialTestId : '');
  // Details every uploaded question gets (asked before uploading)
  const [d, setD] = useState({
    topic: '', subject: 'ANATOMY AND PHYSIOLOGY', qType: 'MCQ', language: 'English',
    marks: 1, negMarks: 0, bonusMarks: 0, difficulty: '', hint: '', keepTopic: false, keepSubject: false
  });
  const uniq = (key) => [...new Set((parsed?.questions || []).map((q) => String(q[key] || '').trim()).filter(Boolean))];
  const fileTopics = uniq('topic');
  const fileSubjects = uniq('subject');
  const fileHas = (col) => (parsed?.mapped || []).includes(col);
  // Fill the form from the file: one topic/subject → prefill it; several (many files) → keep each one's own
  useEffect(() => {
    if (!parsed) return;
    setD((x) => ({
      ...x,
      topic: fileTopics.length === 1 ? fileTopics[0].toUpperCase() : (fileTopics.length ? '' : x.topic),
      keepTopic: fileTopics.length > 1,
      subject: fileSubjects.length === 1 ? fileSubjects[0].toUpperCase() : x.subject,
      keepSubject: fileSubjects.length > 1
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed]);
  const detailsMissing = !parsed ? '' : (!d.keepTopic && !d.topic.trim()) ? 'Enter the Topic (e.g. DIGESTIVE SYSTEM).'
    : (!d.keepSubject && !d.subject.trim()) ? 'Enter the Subject (e.g. ANATOMY AND PHYSIOLOGY).'
    : !d.qType ? 'Choose the Question Type.' : !d.language ? 'Choose the Language.'
    : !(Number(d.marks) > 0) ? 'Marks for a correct answer must be more than 0.' : '';
  const [progress, setProgress] = useState(null); // { done, total, inserted, errors }
  const [finished, setFinished] = useState(null);
  const busy = Boolean(progress && !finished);
  const hasTestCol = Boolean(parsed?.questions.some((q) => q.testCode));
  const targetTest = tests.find((t) => t.id === target);
  const room = targetTest ? Math.max(0, maxPerTest - targetTest.questionCount) : Infinity;
  // "New course & test": make (or reuse) a Test Series course named after the file's
  // subject, add one test with these questions, and publish it for students
  const isNew = target === '__new__';
  const fileSubject = (parsed?.questions || []).find((q) => q.topic || q.subject)?.topic || (parsed?.questions || []).find((q) => q.subject)?.subject || '';
  const [nc, setNc] = useState({ course: '', test: '', duration: 120, publish: true });
  // Files split into phases (Class Practice / Exam 1 / Exam 2) → one test per phase
  const phases = [];
  (parsed?.questions || []).forEach((q) => {
    if (!q.phase) return;
    const p = phases.find((x) => x.name === q.phase);
    if (p) p.count += 1; else phases.push({ name: q.phase, count: 1 });
  });
  const byPhase = target === '__phases__';
  useEffect(() => {
    if (!parsed) return;
    const subj = fileSubject;
    const n = parsed.questions.length;
    setNc((x) => ({
      ...x,
      course: x.course || subj,
      test: x.test || (subj ? `${subj} — ${n} Questions` : ''),
      duration: Math.min(300, Math.max(5, n))
    }));
    const hasPhases = new Set(parsed.questions.map((q) => q.phase).filter(Boolean)).size > 1;
    if (hasPhases && !parsed.multi) setTarget('__phases__');
    else if (subj && !target && !parsed.multi) setTarget('__new__');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed]);

  const onFile = async (fileList) => {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const file = files[0];
    setParseError(''); setParsed(null); setFinished(null); setProgress(null);
    setReading(true);
    try {
      if (files.length > 1) {
        // Many text / Word files at once (e.g. one file per subject) — each file's "Subject:" line labels its questions
        if (files.some((x) => !/\.(txt|docx?)$/i.test(x.name))) throw new Error('To upload several files together, pick only Word or .txt files. Excel / CSV files go one at a time.');
        const all = [];
        const skipped = [];
        const notes = [];
        for (const x of files) {
          const from = all.length + skipped.length;
          try {
            const r = /\.docx?$/i.test(x.name) ? await readWordFileQuestions(x, from, `${x.name}: `) : checkAnswers(parseAnyQuestionText(await x.text()), from, `${x.name}: `);
            if (!r.questions.length && !r.skipped.length) throw new Error('no questions recognised');
            r.questions.forEach((q) => all.push({ ...q, file: x.name }));
            skipped.push(...r.skipped);
            notes.push(...(r.notes || []));
          } catch (e) {
            skipped.push({ row: from + 1, error: `${x.name}: ${e.message}` });
          }
        }
        if (!all.length) throw new Error(skipped[0]?.error || 'No questions recognised in these files.');
        setParsed({ questions: all, skipped, notes, mapped: [], source: `${files.length} files`, multi: true });
      } else if (/\.docx?$/i.test(file.name)) {
        setParsed({ ...await readWordFileQuestions(file), source: file.name });
      } else if (/\.txt$/i.test(file.name)) {
        const r = checkAnswers(parseAnyQuestionText(await file.text()));
        if (!r.questions.length && !r.skipped.length) throw new Error('No questions recognised in this text file — use the "1. … / a. … / ANS: c" layout or the "Question 1 / Q: / Correct Answer:" layout.');
        setParsed({ ...r, mapped: [], source: file.name });
      } else {
        const { rows } = await readSpreadsheet(file);
        const out = rowsToQuestions(rows);
        if (out.headerError) throw new Error(out.headerError);
        if (!out.questions.length && !out.skipped.length) throw new Error('No question rows found under the header row.');
        setParsed({ ...out, source: `${file.name} · ${(rows.length - 1).toLocaleString('en-IN')} rows` });
      }
    } catch (e) {
      setParseError(e.message);
    } finally {
      setReading(false);
    }
  };
  const onPasteParse = () => {
    setParseError(''); setFinished(null);
    const looksTabular = /\t/.test(text.split('\n')[0] || '');
    if (looksTabular) {
      const out = rowsToQuestions(parseCsv(text));
      if (out.headerError) { setParseError(out.headerError); return; }
      setParsed({ ...out, source: 'pasted rows' });
    } else {
      const r = checkAnswers(parseAnyQuestionText(text));
      if (!r.questions.length && !r.skipped.length) { setParseError('Nothing recognised. Paste spreadsheet rows (with the header row) or the "1. … / a. … / ANS: c" layout.'); return; }
      setParsed({ ...r, mapped: [], source: 'pasted text' });
    }
  };

  const upload = async () => {
    let testId = target;
    let newSeriesId = '';
    if (detailsMissing) { setParseError(detailsMissing); return; }
    const phaseTests = {}; // phase name → test id
    if (byPhase) {
      const courseName = nc.course.trim();
      if (!courseName) { setParseError('Give the course a name.'); return; }
      const tooBig = phases.find((p) => p.count > maxPerTest);
      if (tooBig) { setParseError(`${tooBig.name} has ${tooBig.count} questions — a test holds up to ${maxPerTest}.`); return; }
      try {
        setParseError('');
        setProgress({ done: 0, total: parsed.questions.length, inserted: 0, errors: [] });
        const list0 = await getTestSeriesList();
        const existing = (list0?.series || []).find((x) => String(x.name || '').trim().toLowerCase() === courseName.toLowerCase());
        const series = existing || await createTestSeries({ name: courseName, description: phases.map((p) => `${p.name}: ${p.count}`).join(' · ') });
        newSeriesId = series.id || series._id;
        for (const p of phases) {
          // Class Practice = Level 1 · Exam 1 = Level 2 · Exam 2 = Level 3 (trainers allocate them level by level)
          const level = /class\s*practice/i.test(p.name) ? 1 : /exam\s*0*1\b/i.test(p.name) ? 2 : /exam\s*0*2\b/i.test(p.name) ? 3 : 0;
          const test = await addTestToSeries(newSeriesId, { name: `${courseName} — ${p.name}`, durationMin: Math.min(300, Math.max(5, p.count)), topic: courseName, level });
          phaseTests[p.name] = test.id;
        }
      } catch (e) {
        setProgress(null);
        setParseError(`Could not create the course / tests: ${errOf(e)}`);
        return;
      }
    }
    if (isNew) {
      const courseName = nc.course.trim();
      const testName = nc.test.trim();
      if (!courseName || !testName) { setParseError('Give the course and the test a name.'); return; }
      if (parsed.questions.length > maxPerTest) { setParseError(`A test holds up to ${maxPerTest} questions — this file has ${parsed.questions.length}. Split it into parts.`); return; }
      try {
        setParseError('');
        setProgress({ done: 0, total: parsed.questions.length, inserted: 0, errors: [] });
        const list0 = await getTestSeriesList();
        const existing = (list0?.series || []).find((x) => String(x.name || '').trim().toLowerCase() === courseName.toLowerCase());
        const series = existing || await createTestSeries({ name: courseName, description: `${parsed.questions.length} questions` });
        newSeriesId = series.id || series._id;
        const test = await addTestToSeries(newSeriesId, { name: testName, durationMin: Number(nc.duration) || 120, topic: courseName });
        testId = test.id;
      } catch (e) {
        setProgress(null);
        setParseError(`Could not create the course / test: ${errOf(e)}`);
        return;
      }
    }
    // The form's details go on every question; a spreadsheet column (Marks, Difficulty, Hint…) wins where the row fills it
    const own = (q, key, col) => fileHas(col || key) && q[key] !== '' && q[key] != null;
    const list = parsed.questions.map((q) => ({
      ...q,
      topic: d.keepTopic ? (q.topic || '').toUpperCase() : d.topic.trim().toUpperCase(),
      subject: d.keepSubject ? (q.subject || d.subject).toUpperCase() : d.subject.trim().toUpperCase(),
      qType: d.qType === 'file' ? (q.qType || 'MCQ') : d.qType,
      language: own(q, 'language') ? q.language : d.language,
      marks: own(q, 'marks') ? q.marks : numOr(d.marks, 1),
      negMarks: own(q, 'negMarks') ? q.negMarks : Math.abs(numOr(d.negMarks, 0)),
      bonusMarks: own(q, 'bonusMarks') ? q.bonusMarks : numOr(d.bonusMarks, 0),
      difficulty: own(q, 'difficulty') ? q.difficulty : (d.difficulty || q.difficulty || ''),
      hint: own(q, 'hint') ? q.hint : d.hint.trim()
    }));
    const importBatch = `IMP-${Date.now().toString(36).toUpperCase()}`;
    const state = { done: 0, total: list.length, inserted: 0, errors: [...parsed.skipped] };
    setProgress({ ...state });
    // One group per destination test (one per phase, or a single group)
    const groups = byPhase
      ? phases.map((p) => ({ testId: phaseTests[p.name], items: list.filter((q) => q.phase === p.name) }))
        .concat([{ testId: '', items: list.filter((q) => !q.phase) }])
      : [{ testId: hasTestCol ? '' : (['__new__', '__phases__'].includes(testId) ? '' : testId), items: list }];
    for (const g of groups) {
      for (let i = 0; i < g.items.length; i += CHUNK) {
        const chunk = g.items.slice(i, i + CHUNK).map(({ phase, file, ...q }) => q);
        try {
          const res = await bulkUploadQuestions({ questions: chunk, testId: g.testId, importBatch });
          state.inserted += res.inserted || 0;
          state.errors.push(...(res.errors || []));
        } catch (e) {
          chunk.forEach((q) => state.errors.push({ row: q.row, error: `Upload failed: ${errOf(e)}` }));
        }
        state.done = Math.min(list.length, state.done + chunk.length);
        setProgress({ ...state });
      }
    }
    state.errors.sort((a, b) => a.row - b.row);
    if ((isNew || byPhase) && newSeriesId && nc.publish && state.inserted > 0) {
      try { await updateTestSeries(newSeriesId, { status: 'Published' }); state.published = true; } catch (e) { state.publishError = errOf(e); }
    }
    if (isNew || byPhase) state.createdCourse = nc.course.trim();
    if (byPhase) state.phaseTests = phases.map((p) => `${nc.course.trim()} — ${p.name} (${p.count})`);
    setFinished({ ...state, importBatch });
    onDone?.();
  };

  const inp = 'mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm bg-white';
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto" onClick={busy ? undefined : onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Bulk Upload Questions</h3>
            <p className="text-[11px] text-slate-500">Word (.docx, .doc), Excel (.xlsx), CSV or text · 20,000+ rows are sent in batches of {CHUNK}</p>
          </div>
          {!busy && <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100"><X className="w-4 h-4" /></button>}
        </div>

        <div className="p-5 space-y-4">
          {!progress && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/40 cursor-pointer hover:bg-teal-50 text-center">
                  <FileSpreadsheet className="w-8 h-8 text-teal-600" />
                  <span className="text-sm font-bold text-slate-800">{reading ? 'Reading file…' : 'Choose Word / Excel / CSV / .txt'}</span>
                  <span className="text-[11px] text-slate-500">Excel / CSV: first row = column names · You can select many Word or .txt files together</span>
                  <input type="file" multiple accept=".docx,.doc,.xlsx,.csv,.tsv,.txt" className="hidden" disabled={reading} onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ''; onFile(files); }} />
                </label>
                <div className="rounded-xl border border-slate-200 p-4 text-xs text-slate-600 space-y-2">
                  <div className="font-bold text-slate-800">Excel / CSV columns</div>
                  <div>Question · Option A–E · Answer (A–E) · Solution · Subject · Topic · Marks · Negative Marks · Difficulty · Language · Hint · Type · Test ID</div>
                  <div className="text-slate-500">Only Question, Option A, Option B and Answer are required. Fill <b>Test ID</b> (e.g. TST2503FBB6) to put each row straight into that test.</div>
                  <button type="button" onClick={() => downloadCsv('question-upload-template.csv', [TEMPLATE.trim()])} className="inline-flex items-center gap-1 font-bold text-teal-700 hover:underline"><Download className="w-3.5 h-3.5" />Excel / CSV template</button>
                  <div className="pt-2 border-t border-slate-100"><b className="text-slate-800">Word:</b> number each question, put options a–d below it, then <b>ANS: c</b> and <b>Solution: …</b> A table with the columns above also works.</div>
                  <button type="button" onClick={downloadWordTemplate} className="inline-flex items-center gap-1 font-bold text-teal-700 hover:underline"><Download className="w-3.5 h-3.5" />Word template</button>
                </div>
              </div>

              <details className="rounded-xl border border-slate-200">
                <summary className="px-4 py-2.5 text-xs font-bold text-slate-700 cursor-pointer">…or paste rows / text</summary>
                <div className="p-4 pt-1 space-y-2">
                  <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={'Paste rows copied from Excel (with the header row), or:\n1. The phalanx is a:\na. Ligament\nb. Tendon\nc. Bone\nd. Muscle\nANS: c\nSolution: …'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono" />
                  <button type="button" disabled={!text.trim()} onClick={onPasteParse} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-40">Read pasted text</button>
                </div>
              </details>

              {parseError && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">{parseError}</div>}

              {parsed && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-emerald-50 p-3"><div className="text-xl font-extrabold text-emerald-700">{parsed.questions.length.toLocaleString('en-IN')}</div><div className="text-[11px] font-semibold text-emerald-800">ready to upload</div></div>
                    <div className={`rounded-xl p-3 ${parsed.skipped.length ? 'bg-amber-50' : 'bg-slate-50'}`}><div className={`text-xl font-extrabold ${parsed.skipped.length ? 'text-amber-700' : 'text-slate-400'}`}>{parsed.skipped.length.toLocaleString('en-IN')}</div><div className="text-[11px] font-semibold text-slate-600">with problems (not uploaded)</div></div>
                    <div className="rounded-xl bg-slate-50 p-3"><div className="text-xl font-extrabold text-slate-700">{parsed.mapped.length || '—'}</div><div className="text-[11px] font-semibold text-slate-600">columns matched</div></div>
                  </div>
                  <div className="text-[11px] text-slate-500">{parsed.source}{parsed.mapped.length ? ` · ${parsed.mapped.join(', ')}` : ''}</div>
                  {(parsed.notes || []).map((n) => <div key={n} className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] font-semibold text-amber-900">{n}</div>)}
                  {parsed.skipped.length > 0 && (
                    <div className="max-h-28 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/50 p-2 text-[11px] text-amber-900 space-y-0.5">
                      {parsed.skipped.slice(0, 50).map((s) => <div key={`${s.row}-${s.error}`}>{parsed.mapped.length ? 'Row' : 'No.'} {s.row}: {s.error}</div>)}
                      {parsed.skipped.length > 50 && <div>…and {parsed.skipped.length - 50} more (download the report after uploading)</div>}
                    </div>
                  )}
                  {parsed.questions[0] && (
                    <div className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">First question</div>
                      <div className="font-semibold text-slate-900">{htmlToText(parsed.questions[0].q)}</div>
                      <div className="mt-1 grid grid-cols-2 gap-x-3 text-slate-600">
                        {parsed.questions[0].options.map((o, j) => <div key={j} className={j === parsed.questions[0].answer ? 'text-emerald-700 font-bold' : ''}>{LETTERS[j]}. {htmlToText(o)}</div>)}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-bold text-slate-600 sm:col-span-2">Put these questions in
                      {hasTestCol ? (
                        <div className="mt-1 px-3 py-2 rounded-lg bg-sky-50 text-sky-800 text-xs font-semibold">Each row goes to the test in its <b>Test ID</b> column (rows without one stay in the Question Bank).</div>
                      ) : (
                        <select value={target} onChange={(e) => setTarget(e.target.value)} className={inp}>
                          {phases.length > 1 && !parsed.multi && (
                            <option value="__phases__">＋ New course · one test per phase ({phases.map((p) => `${p.name} ${p.count}`).join(' · ')})</option>
                          )}
                          <option value="__new__">＋ New course &amp; test (from this file)</option>
                          <option value="">Question Bank only (add to tests later)</option>
                          {tests.map((t) => <option key={t.id} value={t.id} disabled={t.questionCount >= maxPerTest}>{t.name}{t.seriesName ? ` — ${t.seriesName}` : ''} · {t.questionCount}/{maxPerTest}</option>)}
                        </select>
                      )}
                    </label>
                    {byPhase && !hasTestCol && (
                      <div className="sm:col-span-2 p-3 rounded-xl border border-teal-200 bg-teal-50/60 space-y-2">
                        <label className="block text-xs font-bold text-slate-600">Course name (shown to students)
                          <input value={nc.course} onChange={(e) => setNc({ ...nc, course: e.target.value })} className={inp} placeholder="e.g. RESPIRATORY SYSTEM" />
                        </label>
                        <div className="text-xs font-bold text-slate-700">Tests that will be created</div>
                        <ul className="text-xs text-slate-700 space-y-0.5">
                          {phases.map((p, i) => {
                            const lv = /class\s*practice/i.test(p.name) ? 1 : /exam\s*0*1\b/i.test(p.name) ? 2 : /exam\s*0*2\b/i.test(p.name) ? 3 : 0;
                            return <li key={p.name}>{i + 1}. {nc.course.trim() || 'Course'} — {p.name} · <b>{p.count}</b> questions · {Math.min(300, Math.max(5, p.count))} min{lv ? <b className="text-sky-700"> · Level {lv}</b> : ''}</li>;
                          })}
                        </ul>
                        <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                          <input type="checkbox" checked={nc.publish} onChange={(e) => setNc({ ...nc, publish: e.target.checked })} />
                          Publish the course for students right away
                        </label>
                        <p className="text-[11px] text-teal-900">If a course with this name already exists, these tests are added to it. Time limits can be changed later under Test List → Edit test.</p>
                      </div>
                    )}
                    {isNew && !hasTestCol && (
                      <div className="sm:col-span-2 p-3 rounded-xl border border-teal-200 bg-teal-50/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-xs font-bold text-slate-600">Course name (shown to students)
                          <input value={nc.course} onChange={(e) => setNc({ ...nc, course: e.target.value })} className={inp} placeholder="e.g. DIGESTIVE SYSTEM" />
                        </label>
                        <label className="block text-xs font-bold text-slate-600">Test name
                          <input value={nc.test} onChange={(e) => setNc({ ...nc, test: e.target.value })} className={inp} placeholder="e.g. Digestive System — 120 Questions" />
                        </label>
                        <label className="block text-xs font-bold text-slate-600">Time limit (minutes)
                          <input type="number" min={5} max={300} value={nc.duration} onChange={(e) => setNc({ ...nc, duration: e.target.value })} className={inp} />
                        </label>
                        <label className="flex items-center gap-2 text-xs font-bold text-slate-700 mt-5 cursor-pointer">
                          <input type="checkbox" checked={nc.publish} onChange={(e) => setNc({ ...nc, publish: e.target.checked })} />
                          Publish the course for students right away
                        </label>
                        <p className="sm:col-span-2 text-[11px] text-teal-900">If a course with this name already exists, the new test is added to it. The course is open to all admitted students unless you pick student courses for it under <b>Courses</b>.</p>
                      </div>
                    )}
                    {targetTest && parsed.questions.length > room && (
                      <div className="sm:col-span-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                        {targetTest.name} has room for {room} more (a test holds up to {maxPerTest}). The first {room} will be added; the rest will be reported as errors. Choose "Question Bank only" to keep all {parsed.questions.length.toLocaleString('en-IN')}.
                      </div>
                    )}
                    <div className="sm:col-span-2 p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                      <div>
                        <div className="text-sm font-extrabold text-slate-900">Question details <span className="text-rose-600">*</span></div>
                        <div className="text-[11px] text-slate-500">Applied to all {parsed.questions.length.toLocaleString('en-IN')} questions in this upload.</div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="text-xs font-bold text-slate-600">Topic <span className="text-rose-600">*</span>
                          {fileTopics.length > 1 && (
                            <label className="flex items-center gap-1.5 mt-1 font-semibold text-slate-700 cursor-pointer">
                              <input type="checkbox" checked={d.keepTopic} onChange={(e) => setD({ ...d, keepTopic: e.target.checked })} />
                              Keep each file's own topic ({fileTopics.length})
                            </label>
                          )}
                          {d.keepTopic
                            ? <div className="mt-1 text-[11px] font-normal text-slate-600 max-h-16 overflow-y-auto">{fileTopics.join(' · ')}</div>
                            : <input value={d.topic} onChange={(e) => setD({ ...d, topic: e.target.value.toUpperCase() })} className={inp} placeholder="e.g. DIGESTIVE SYSTEM" />}
                        </div>
                        <div className="text-xs font-bold text-slate-600">Subject <span className="text-rose-600">*</span>
                          {fileSubjects.length > 1 && (
                            <label className="flex items-center gap-1.5 mt-1 font-semibold text-slate-700 cursor-pointer">
                              <input type="checkbox" checked={d.keepSubject} onChange={(e) => setD({ ...d, keepSubject: e.target.checked })} />
                              Keep each row's own subject ({fileSubjects.length})
                            </label>
                          )}
                          {d.keepSubject
                            ? <div className="mt-1 text-[11px] font-normal text-slate-600 max-h-16 overflow-y-auto">{fileSubjects.join(' · ')}</div>
                            : <input value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value.toUpperCase() })} className={inp} placeholder="e.g. ANATOMY AND PHYSIOLOGY" />}
                        </div>
                        <label className="block text-xs font-bold text-slate-600">Question Type <span className="text-rose-600">*</span>
                          <select value={d.qType} onChange={(e) => setD({ ...d, qType: e.target.value })} className={inp}>
                            <option value="MCQ">MCQ</option>
                            <option value="True/False">True / False</option>
                            <option value="file">As in the file</option>
                          </select>
                        </label>
                        <label className="block text-xs font-bold text-slate-600">Language <span className="text-rose-600">*</span>
                          <select value={d.language} onChange={(e) => setD({ ...d, language: e.target.value })} className={inp}>
                            {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
                          </select>
                        </label>
                        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                          <label className="block text-xs font-bold text-slate-600">Marks (+) <span className="text-rose-600">*</span>
                            <input type="number" min={0.25} step="0.25" value={d.marks} onChange={(e) => setD({ ...d, marks: e.target.value })} className={inp} />
                          </label>
                          <label className="block text-xs font-bold text-slate-600">Negative marks (−)
                            <input type="number" min={0} step="0.25" value={d.negMarks} onChange={(e) => setD({ ...d, negMarks: e.target.value })} className={inp} />
                          </label>
                          <label className="block text-xs font-bold text-slate-600">Bonus marks
                            <input type="number" min={0} step="0.25" value={d.bonusMarks} onChange={(e) => setD({ ...d, bonusMarks: e.target.value })} className={inp} />
                          </label>
                        </div>
                        <label className="block text-xs font-bold text-slate-600">Difficulty Level
                          <select value={d.difficulty} onChange={(e) => setD({ ...d, difficulty: e.target.value })} className={inp}>
                            <option value="">Not set</option><option>Easy</option><option>Medium</option><option>Hard</option>
                          </select>
                        </label>
                        <label className="block text-xs font-bold text-slate-600">Hint
                          <input value={d.hint} onChange={(e) => setD({ ...d, hint: e.target.value })} className={inp} placeholder="e.g. DOCQ" />
                        </label>
                      </div>
                      {['marks', 'negMarks', 'bonusMarks', 'difficulty', 'hint', 'language'].some(fileHas) && (
                        <p className="text-[11px] text-slate-500">Your spreadsheet has its own {['marks', 'negMarks', 'bonusMarks', 'difficulty', 'hint', 'language'].filter(fileHas).join(', ')} column(s) — a row's own value is kept where it is filled.</p>
                      )}
                      <div className={`p-2.5 rounded-lg text-xs font-semibold ${detailsMissing ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-emerald-50 text-emerald-900 border border-emerald-200'}`}>
                        {detailsMissing || `Every question → Topic ${d.keepTopic ? '(from each file)' : d.topic} · Subject ${d.keepSubject ? '(from each row)' : d.subject} · ${d.qType === 'file' ? 'type as in file' : d.qType} · ${d.language} · +${d.marks}, −${d.negMarks || 0}${Number(d.bonusMarks) > 0 ? ` · bonus ${d.bonusMarks}` : ''}${d.difficulty ? ` · ${d.difficulty}` : ''}`}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {progress && (
            <div className="space-y-3 py-2">
              <div className="flex justify-between text-xs font-bold text-slate-700">
                <span>{finished ? 'Upload finished' : 'Uploading…'}</span>
                <span>{progress.done.toLocaleString('en-IN')} / {progress.total.toLocaleString('en-IN')}</span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-[#009688] transition-all" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} /></div>
              {!finished && <p className="text-[11px] text-slate-500">Keep this window open until it finishes.</p>}
              {finished && (
                <div className="space-y-3">
                  {finished.createdCourse && (
                    <div className="p-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900 font-semibold">
                      Course <b>{finished.createdCourse}</b> now has {finished.phaseTests ? `${finished.phaseTests.length} tests (${finished.phaseTests.join(' · ')})` : 'the test'} with these questions{finished.published ? ' and is published — students can see it in Test Series.' : finished.publishError ? ` — could not publish: ${finished.publishError}` : ' (not published yet — publish it under Courses).'}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-xl bg-emerald-50 p-3"><div className="text-2xl font-extrabold text-emerald-700">{finished.inserted.toLocaleString('en-IN')}</div><div className="text-[11px] font-semibold text-emerald-800">questions saved</div></div>
                    <div className={`rounded-xl p-3 ${finished.errors.length ? 'bg-rose-50' : 'bg-slate-50'}`}><div className={`text-2xl font-extrabold ${finished.errors.length ? 'text-rose-700' : 'text-slate-400'}`}>{finished.errors.length.toLocaleString('en-IN')}</div><div className="text-[11px] font-semibold text-slate-600">rows not saved</div></div>
                  </div>
                  {finished.errors.length > 0 && (
                    <button type="button" onClick={() => downloadCsv(`upload-errors-${finished.importBatch}.csv`, ['Row,Problem', ...finished.errors.map((x) => `${x.row},"${String(x.error).replace(/"/g, '""')}"`)])}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 hover:underline"><Download className="w-3.5 h-3.5" />Download the list of rows not saved</button>
                  )}
                  <p className="text-[11px] text-slate-500">Upload ID <b className="font-mono">{finished.importBatch}</b> — if something looks wrong, open <b>Uploads</b> on the Question Bank and undo the whole upload.</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200">
          {finished ? (
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-bold bg-[#009688] text-white">Done</button>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40">Cancel</button>
              <button type="button" disabled={busy || !parsed?.questions.length || Boolean(detailsMissing)} title={detailsMissing || ''} onClick={upload}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold bg-[#009688] hover:bg-[#00897b] text-white disabled:opacity-50">
                <Upload className="w-4 h-4" />{busy ? 'Uploading…' : `Upload ${parsed?.questions.length ? parsed.questions.length.toLocaleString('en-IN') : ''} questions`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Recent uploads with Undo
function UploadsPanel({ onClose, onChanged }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState('');
  const load = useCallback(async () => {
    try { setList(await getQuestionImports()); } catch (e) { setErr(errOf(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const undo = async (b) => {
    if (!window.confirm(`Delete all ${b.count} questions from upload ${b.importBatch}?`)) return;
    setBusyId(b.importBatch); setErr('');
    try { await undoQuestionImport(b.importBatch); await load(); onChanged?.(); } catch (e) { setErr(errOf(e)); } finally { setBusyId(''); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl my-10" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-base font-extrabold text-slate-900">Recent uploads</h3>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-2">
          {err && <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">{err}</div>}
          {!list && <div className="py-6 text-center text-xs text-slate-500">Loading…</div>}
          {list && !list.length && <div className="py-6 text-center text-xs text-slate-500">No bulk uploads yet.</div>}
          {list?.map((b) => (
            <div key={b.importBatch} className="flex items-center gap-3 p-3 rounded-xl border border-slate-200">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-slate-900">{b.count.toLocaleString('en-IN')} questions</div>
                <div className="text-[11px] text-slate-500"><span className="font-mono">{b.importBatch}</span> · {b.at ? new Date(b.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}{b.by ? ` · ${b.by}` : ''}{b.tests ? ` · ${b.tests} test(s)` : ' · bank only'}</div>
              </div>
              <button type="button" disabled={Boolean(busyId)} onClick={() => undo(b)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-50">{busyId === b.importBatch ? 'Deleting…' : 'Undo upload'}</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- Topic cards (Question Bank landing): one card per topic with its question count ----------
const CARD_TONES = [
  'from-teal-500 to-emerald-600', 'from-sky-500 to-indigo-600', 'from-violet-500 to-fuchsia-600',
  'from-amber-500 to-orange-600', 'from-rose-500 to-pink-600', 'from-cyan-500 to-teal-600'
];
function TopicCards({ topics, total, loading, onOpen, onAll }) {
  const [q, setQ] = useState('');
  const list = (topics || []).filter((t) => !q.trim() || `${t.topic} ${(t.subjects || []).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search topic or subject"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:border-teal-500" />
        </div>
        <button type="button" onClick={onAll} className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">
          <BookOpen className="w-4 h-4" />View all {Number(total || 0).toLocaleString('en-IN')} questions
        </button>
      </div>
      {loading && !(topics || []).length && <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-teal-600" />Loading topics…</div>}
      {!loading && !list.length && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center">
          <LayoutGrid className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <div className="text-sm font-bold text-slate-700">{(topics || []).length ? 'No topic matches your search' : 'No questions yet'}</div>
          {!(topics || []).length && <p className="text-xs text-slate-500 mt-1">Use Bulk Upload to add questions — each topic gets its own card here.</p>}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {list.map((t, i) => {
          const graded = (t.easy || 0) + (t.medium || 0) + (t.hard || 0);
          return (
            <button key={t.topic || '__none__'} type="button" onClick={() => onOpen(t.topic || '__none__')}
              className="group text-left bg-white rounded-2xl border border-slate-200 overflow-hidden hover:shadow-md hover:border-teal-300 transition-all">
              <div className={`bg-gradient-to-br ${t.topic ? CARD_TONES[i % CARD_TONES.length] : 'from-slate-400 to-slate-500'} px-4 py-3.5 text-white`}>
                <div className="text-[11px] font-bold uppercase tracking-wider opacity-80 truncate">{(t.subjects || []).join(' · ') || 'No subject'}</div>
                <div className="mt-0.5 text-base font-extrabold leading-snug line-clamp-2 min-h-[2.75rem]">{t.topic || 'No topic'}</div>
              </div>
              <div className="px-4 py-3 space-y-2.5">
                <div className="flex items-end justify-between">
                  <div>
                    <div className="text-3xl font-black text-slate-900 leading-none">{Number(t.count || 0).toLocaleString('en-IN')}</div>
                    <div className="text-[11px] font-semibold text-slate-500 mt-1">Total questions</div>
                  </div>
                  <div className="text-right text-[11px] text-slate-500">
                    <div><b className="text-slate-700">{Number(t.inTests || 0).toLocaleString('en-IN')}</b> in tests</div>
                    {t.reported > 0 && <div className="text-rose-600 font-bold inline-flex items-center gap-1"><Flag className="w-3 h-3" />{t.reported} reported</div>}
                  </div>
                </div>
                {graded > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {t.easy > 0 && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">Easy {t.easy}</span>}
                    {t.medium > 0 && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700">Medium {t.medium}</span>}
                    {t.hard > 0 && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700">Hard {t.hard}</span>}
                  </div>
                )}
                <div className="text-xs font-bold text-teal-700 group-hover:text-teal-900">View questions →</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function TestQuestionBank({ canManage: canManageProp, fixedTestId = '', onBack }) {
  const [meta, setMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({ limit: 10, page: 1, testId: fixedTestId, subject: '', topic: '', qType: '', language: 'English', search: '', reported: false });
  const [searchText, setSearchText] = useState('');
  // Landing view: topic cards; a card (or "View all") opens the question table
  const [view, setView] = useState(fixedTestId ? 'list' : 'cards');
  const openTopic = (topic) => { setSearchText(''); setF((x) => ({ ...x, page: 1, topic, subject: '', qType: '', language: '', search: '', reported: false, testId: '' })); setView('list'); };
  const backToCards = () => { setSearchText(''); setF((x) => ({ ...x, page: 1, topic: '', subject: '', qType: '', language: 'English', search: '', reported: false, testId: '' })); setView('cards'); };
  const [editor, setEditor] = useState(null); // { initial } — full-page add / edit
  const [importing, setImporting] = useState(false);
  const [scheme, setScheme] = useState(null);
  const [expanded, setExpanded] = useState([]); // question ids with the solution open
  const [selected, setSelected] = useState([]); // question ids ticked for bulk actions
  const [moveTo, setMoveTo] = useState('');
  const [uploadsOpen, setUploadsOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [labelForm, setLabelForm] = useState(null); // { topic, subject, qType } — set on ticked / all matching
  const set = (patch) => setF((x) => ({ ...x, page: 1, ...patch }));
  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 3000); };

  const loadMeta = useCallback(async () => {
    try { setMeta(await getQuestionBankMeta()); } catch (e) { setError(errOf(e)); }
  }, []);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getQuestionBank({
        page: f.page, limit: f.limit, testId: f.testId || undefined, subject: f.subject || undefined, topic: f.topic || undefined,
        qType: f.qType || undefined, language: f.language || undefined, search: f.search || undefined, reported: f.reported ? 'true' : undefined
      });
      setRows(data?.rows || []);
      setTotal(data?.total || 0);
      setError('');
    } catch (e) {
      setError(errOf(e));
    } finally {
      setLoading(false);
    }
  }, [f]);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { load(); }, [load]);
  // search as you type (after a short pause)
  useEffect(() => {
    const t = setTimeout(() => { if (searchText !== f.search) set({ search: searchText }); }, 400);
    return () => clearTimeout(t);
  }, [searchText]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => { load(); loadMeta(); };
  const run = async (fn, msg) => {
    setSaving(true);
    setError('');
    try { await fn(); flash(msg); refresh(); return true; } catch (e) { setError(errOf(e)); return false; } finally { setSaving(false); }
  };

  // Not passed in (trainer dashboards): the server decides — Trainer Head / Manager / Admin edit, others view
  const canManage = canManageProp === undefined ? Boolean(meta?.canManage) : canManageProp;
  const canShare = canManage || Boolean(meta?.canShare);
  const tests = meta?.tests || [];
  const subjects = Object.keys(meta?.subjects || {}).sort();
  const topics = f.subject ? (meta?.subjects?.[f.subject] || []) : [...new Set(Object.values(meta?.subjects || {}).flat())].sort();
  const languages = [...new Set([...LANGUAGES, ...(meta?.languages || [])])];
  const pages = Math.max(1, Math.ceil(total / f.limit));
  const selTest = tests.find((t) => t.id === f.testId);

  const remove = (r) => {
    if (!window.confirm(`Delete this question${r.testName ? ` (it is in ${r.testName})` : ''}?\n\n${htmlToText(r.question.q).slice(0, 160)}`)) return;
    run(() => deleteBankQuestion(r.question._id), 'Question deleted');
  };
  const bulk = async (action) => {
    if (!selected.length) return;
    if (action === 'delete' && !window.confirm(`Delete ${selected.length} selected question(s)? This cannot be undone.`)) return;
    if (action === 'assign' && !moveTo) { setError('Pick the test to add the selected questions to.'); return; }
    const ok = await run(() => bankBulkAction({ ids: selected, action, testId: moveTo }),
      action === 'delete' ? `${selected.length} question(s) deleted` : action === 'assign' ? `✓ ${selected.length} question(s) added to the test` : `${selected.length} question(s) moved to the Question Bank`);
    if (ok) { setSelected([]); setMoveTo(''); }
  };
  useEffect(() => { setSelected([]); }, [f]);
  const pageIds = rows.map((r) => r.question._id);
  const allPicked = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));

  if (editor) {
    return (
      <QuestionEditor
        meta={meta}
        initial={editor.initial}
        testId={f.testId === 'none' ? '' : f.testId}
        onCancel={() => { setEditor(null); refresh(); }}
        onSaved={() => { flash('✓ Question saved'); loadMeta(); }}
      />
    );
  }

  const anyFilter = f.testId || f.subject || f.topic || f.qType || f.search || f.reported || (f.language && f.language !== 'English');
  const chip = 'px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:bg-white min-w-0';

  return (
    <div className="space-y-4 max-w-[1600px] text-slate-900">
      {toast && <div className="fixed bottom-5 right-5 z-50 p-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg">{toast}</div>}

      {onBack && (
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50"><ArrowLeft className="w-4 h-4" /></button>
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">{selTest?.name || 'Questions'}</h2>
            <p className="text-xs text-slate-500">{[selTest?.seriesName, selTest?.testCode].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
      )}

      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex gap-2"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}<button type="button" className="ml-auto" onClick={() => setError('')}><X className="w-3.5 h-3.5" /></button></div>}

      {/* header + filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0f212d] text-[#5eead4] flex items-center justify-center"><FileQuestion className="w-5 h-5" /></div>
            <div>
              <div className="flex items-center gap-2">
                {view === 'list' && !onBack && (
                  <button type="button" onClick={backToCards} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50"><ArrowLeft className="w-3.5 h-3.5" />All topics</button>
                )}
                <div className="text-base font-extrabold text-slate-900">{view === 'cards' ? 'Question Bank' : f.topic === '__none__' ? 'No topic' : f.topic || 'Question List'}</div>
              </div>
              <div className="text-xs text-slate-500">
                {view === 'cards' ? <><b className="text-slate-800">{(meta?.total || 0).toLocaleString('en-IN')}</b> questions in <b className="text-slate-800">{(meta?.topics || []).length}</b> topic{(meta?.topics || []).length === 1 ? '' : 's'}</> : <><b className="text-slate-800">{total.toLocaleString('en-IN')}</b> question{total === 1 ? '' : 's'}</>}{view === 'cards' ? '' : anyFilter ? ` match (of ${(meta?.total || 0).toLocaleString('en-IN')})` : ''} · {(meta?.unassigned || 0).toLocaleString('en-IN')} not in any test · {tests.length} test{tests.length === 1 ? '' : 's'} · {subjects.length} subject{subjects.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>
          {canManage && (
            <div className="flex items-center gap-2">
              {f.testId && f.testId !== 'none' && (
                <button type="button" disabled={!selTest?.questionCount} onClick={() => setScheme({ marks: 1, negMarks: 0 })}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><SlidersHorizontal className="w-4 h-4" />Marking</button>
              )}
              <button type="button" onClick={() => setLabelForm({ topic: f.topic === '__none__' ? '' : (f.topic || ''), subject: f.subject || '', qType: '' })} title="Set Topic / Subject / Type for ticked or all matching questions"
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"><Pencil className="w-4 h-4" />Set Topic / Subject</button>
              <button type="button" onClick={() => setUploadsOpen(true)} title="Recent bulk uploads (undo)"
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"><History className="w-4 h-4" />Uploads</button>
              <button type="button" onClick={() => setImporting(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-teal-200 bg-teal-50 text-xs font-bold text-teal-800 hover:bg-teal-100"><FileSpreadsheet className="w-4 h-4" />Bulk Upload</button>
              <button type="button"
                onClick={() => setEditor({ initial: { defaults: { subject: f.subject, topic: f.topic === '__none__' ? '' : f.topic, language: f.language || 'English' } } })}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#009688] hover:bg-[#00897b] text-white text-xs font-bold disabled:opacity-50"><Plus className="w-4 h-4" />Add</button>
            </div>
          )}
        </div>

        {view === 'list' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-center">
          <label className="flex items-center gap-3 text-sm font-bold text-slate-700">Show
            <select value={f.limit} onChange={(e) => set({ limit: Number(e.target.value) })} className={`${chip} flex-1`}>
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <select value={f.testId} disabled={Boolean(onBack)} onChange={(e) => set({ testId: e.target.value })} className={chip}>
            <option value="">All Tests</option>
            <option value="none">Not in any test (bank only)</option>
            {tests.map((t) => <option key={t.id} value={t.id}>{t.name}{t.seriesName ? ` — ${t.seriesName}` : ''} ({t.questionCount})</option>)}
          </select>
          <select value={f.subject} onChange={(e) => set({ subject: e.target.value, topic: '' })} className={chip}>
            <option value="">All Subject</option>
            {subjects.map((x) => <option key={x}>{x}</option>)}
          </select>
          <select value={f.topic} onChange={(e) => set({ topic: e.target.value })} className={chip}>
            <option value="">All Topics</option>
            <option value="__none__">No topic</option>
            {topics.map((x) => <option key={x}>{x}</option>)}
          </select>
          <select value={f.qType} onChange={(e) => set({ qType: e.target.value })} className={chip}>
            <option value="">Question Type</option>
            <option value="MCQ">MCQ</option>
            <option value="True/False">True / False</option>
          </select>
          <select value={f.language} onChange={(e) => set({ language: e.target.value })} className={chip}>
            <option value="">All Languages</option>
            {languages.map((l) => <option key={l}>{l}</option>)}
          </select>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search"
              className={`${chip} w-full pl-9`} />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" className="w-4 h-4 accent-rose-600" checked={f.reported} onChange={(e) => set({ reported: e.target.checked })} />
              Show Reported Questions Only
            </label>
            {anyFilter && (
              <button type="button" onClick={() => { setSearchText(''); setF((x) => ({ ...x, page: 1, testId: onBack ? x.testId : '', subject: '', topic: '', qType: '', language: 'English', search: '', reported: false })); }}
                className="text-xs font-bold text-slate-500 hover:text-slate-900">Clear</button>
            )}
          </div>
        </div>
        )}
      </div>

      {view === 'cards' ? (
        <TopicCards topics={meta?.topics} total={meta?.total} loading={!meta} onOpen={openTopic} onAll={() => openTopic('')} />
      ) : (<>

      {labelForm && (() => {
        const scope = selected.length ? `${selected.length} ticked question${selected.length === 1 ? '' : 's'}` : `all ${total.toLocaleString('en-IN')} question${total === 1 ? '' : 's'} matching the filters above`;
        const apply = async () => {
          const labels = { topic: labelForm.topic.trim(), subject: labelForm.subject.trim(), qType: labelForm.qType };
          if (!selected.length && !anyFilter) { setError('Pick a filter first (test, subject, topic or search) or tick questions — so the whole bank is not changed by mistake.'); return; }
          if (!window.confirm(`Set ${[labels.topic && `Topic = ${labels.topic}`, labels.subject && `Subject = ${labels.subject}`, labels.qType && `Type = ${labels.qType}`].filter(Boolean).join(', ')} on ${scope}?`)) return;
          const filter = { testId: f.testId, subject: f.subject, topic: f.topic, qType: f.qType, language: f.language, search: f.search, reported: f.reported };
          if (await run(() => bankBulkAction({ action: 'relabel', ids: selected, filter, labels }), '✓ Topic / Subject updated')) {
            setLabelForm(null); setSelected([]);
            setF((x) => ({ ...x, page: 1, subject: labels.subject || x.subject, topic: labels.topic || x.topic }));
          }
        };
        return (
          <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4 flex flex-wrap items-end gap-3">
            <div className="text-sm font-bold text-slate-800 w-full">Set Topic / Subject / Type on {scope}</div>
            <label className="text-xs font-bold text-slate-600">Topic<input value={labelForm.topic} onChange={(e) => setLabelForm({ ...labelForm, topic: e.target.value.toUpperCase() })} placeholder="DIGESTIVE SYSTEM" className="block mt-1 w-56 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm" /></label>
            <label className="text-xs font-bold text-slate-600">Subject<input value={labelForm.subject} onChange={(e) => setLabelForm({ ...labelForm, subject: e.target.value.toUpperCase() })} placeholder="ANATOMY AND PHYSIOLOGY" className="block mt-1 w-64 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm" /></label>
            <label className="text-xs font-bold text-slate-600">Question Type<select value={labelForm.qType} onChange={(e) => setLabelForm({ ...labelForm, qType: e.target.value })} className="block mt-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"><option value="">Keep as is</option><option value="MCQ">MCQ</option><option value="True/False">True / False</option></select></label>
            <button type="button" disabled={saving} onClick={apply} className="px-4 py-2 rounded-lg bg-[#009688] text-white text-sm font-bold disabled:opacity-50">Apply</button>
            <button type="button" onClick={() => setLabelForm(null)} className="px-3 py-2 rounded-lg text-sm text-slate-600 hover:bg-white">Cancel</button>
            <div className="w-full text-[11px] text-slate-500">Leave a box empty to keep its current value.</div>
          </div>
        );
      })()}

      {scheme && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4 flex flex-wrap items-end gap-3">
          <div className="text-sm font-bold text-slate-800 w-full">Set marks for every question in {selTest?.name}</div>
          <label className="text-xs font-bold text-slate-600">Marks +<input type="number" min={1} value={scheme.marks} onChange={(e) => setScheme({ ...scheme, marks: e.target.value })} className="block mt-1 w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm" /></label>
          <label className="text-xs font-bold text-slate-600">Negative −<input type="number" min={0} step="0.25" value={scheme.negMarks} onChange={(e) => setScheme({ ...scheme, negMarks: e.target.value })} className="block mt-1 w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm" /></label>
          <button type="button" disabled={saving} onClick={async () => { if (await run(() => setBankMarking(f.testId, { marks: numOr(scheme.marks, 1), negMarks: numOr(scheme.negMarks, 0) }), '✓ Marking updated')) setScheme(null); }} className="px-4 py-2 rounded-lg bg-[#009688] text-white text-sm font-bold disabled:opacity-50">Apply</button>
          <button type="button" onClick={() => setScheme(null)} className="px-3 py-2 rounded-lg text-sm text-slate-600 hover:bg-white">Cancel</button>
        </div>
      )}

      {/* bulk actions on ticked questions */}
      {canShare && rows.length > 0 && (
        <div className={`flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl ${selected.length ? 'bg-[#0f212d] text-white' : ''}`}>
          <label className={`inline-flex items-center gap-2 text-xs font-bold cursor-pointer ${selected.length ? 'text-white' : 'text-slate-600'}`}>
            <input type="checkbox" className="accent-teal-500 w-4 h-4" checked={allPicked} onChange={(e) => setSelected((list) => (e.target.checked ? [...new Set([...list, ...pageIds])] : list.filter((id) => !pageIds.includes(id))))} />
            {selected.length ? `${selected.length} selected` : 'Select page'}
          </label>
          {selected.length > 0 && (
            <>
              <button type="button" onClick={() => setSharingOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer">
                <Send className="w-3.5 h-3.5" />Share to Students
              </button>
              {canManage && (
                <>
                  <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="ml-2 px-2 py-1.5 rounded-lg text-xs text-slate-800 bg-white max-w-[260px]">
                    <option value="">Add to test…</option>
                    {tests.map((t) => <option key={t.id} value={t.id} disabled={t.questionCount >= (meta?.maxPerTest || 200)}>{t.name}{t.seriesName ? ` — ${t.seriesName}` : ''} · {t.questionCount}/{meta?.maxPerTest || 200}</option>)}
                  </select>
                  <button type="button" disabled={saving || !moveTo} onClick={() => bulk('assign')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-teal-500 hover:bg-teal-400 text-white disabled:opacity-40"><FolderInput className="w-3.5 h-3.5" />Add</button>
                  <button type="button" disabled={saving} onClick={() => bulk('unassign')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white/10 hover:bg-white/20"><FolderOutput className="w-3.5 h-3.5" />Remove from test</button>
                  <button type="button" disabled={saving} onClick={() => bulk('delete')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500"><Trash2 className="w-3.5 h-3.5" />Delete</button>
                </>
              )}
              <button type="button" onClick={() => setSelected([])} className="ml-auto text-xs text-slate-300 hover:text-white">Clear</button>
            </>
          )}
        </div>
      )}

      {/* question cards */}
      {loading && rows.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500"><RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-teal-600" />Loading questions…</div>
      )}
      {!loading && rows.length === 0 && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center">
          <FileQuestion className="w-9 h-9 text-slate-300 mx-auto mb-2" />
          <div className="text-sm font-bold text-slate-700">{anyFilter ? 'No question matches these filters' : 'No questions yet'}</div>
          <p className="text-xs text-slate-500 mt-1">{anyFilter ? 'Try clearing a filter.' : tests.length ? 'Click Add Question, or Import to paste many at once.' : 'Add a test first in Test List, then add its questions here.'}</p>
        </div>
      )}

      {rows.length > 0 && (
        <div className={`bg-white rounded-2xl border border-slate-200 overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
          <table className="w-full text-[13px] text-slate-800">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-extrabold text-slate-900">
                {canShare && <th className="px-3 py-3 w-8" />}
                <th className="px-3 py-3 w-10">#</th>
                <th className="px-3 py-3 min-w-[360px]">Question Details</th>
                <th className="px-3 py-3">Topic</th>
                <th className="px-3 py-3">Subject</th>
                <th className="px-3 py-3">Question Type</th>
                <th className="px-3 py-3">Bonus Marks</th>
                <th className="px-3 py-3">Hint</th>
                {canManage && <th className="px-3 py-3">More</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const q = r.question;
                const font = q.font ? (q.font === 'ARIAL' ? 'Arial' : q.font) : undefined;
                const num = (f.page - 1) * f.limit + i + 1;
                const open = expanded.includes(q._id);
                const longSol = htmlToText(q.rationale || '').length > 220;
                return (
                  <tr key={`${r.testId}-${q._id}`} className={`align-top border-b border-slate-100 ${i % 2 === 0 ? 'bg-slate-50/70' : 'bg-white'} ${(q.reports || []).length ? 'outline outline-1 outline-rose-200' : ''}`}>
                    {canShare && (
                      <td className="px-3 py-3"><input type="checkbox" className="accent-teal-600 w-4 h-4" checked={selected.includes(q._id)} onChange={(e) => setSelected((list) => (e.target.checked ? [...list, q._id] : list.filter((x) => x !== q._id)))} /></td>
                    )}
                    <td className="px-3 py-3 font-bold">{num}</td>
                    <td className="px-3 py-3" style={{ fontFamily: font }}>
                      {!onBack && r.testId && <div className="mb-1 text-[11px] text-slate-500"><b className="text-slate-700">{r.testName}</b>{r.seriesName ? ` · ${r.seriesName}` : ''}</div>}
                      {q.instruction && <RichText html={q.instruction} className="text-xs text-slate-500 italic mb-1" />}
                      {q.passage && <RichText html={q.passage} className="text-xs text-slate-700 p-2 mb-1 rounded-lg bg-white border border-slate-200 max-h-40 overflow-y-auto" />}
                      <RichText html={q.q} className="leading-relaxed" />
                      <ol className="mt-2 ml-7 space-y-0.5">
                        {(q.options || []).map((o, j) => (
                          <li key={j} className="flex gap-1.5"><span>{LETTERS[j]}.</span><RichText html={o} className="flex-1" /></li>
                        ))}
                      </ol>
                      <div className="mt-2.5"><b>ANS:</b> {LETTERS[q.answer] || ''}</div>
                      <div className="mt-2"><b>Marks :</b> +{q.marks ?? 1}, -{q.negMarks || 0}</div>
                      <div className="mt-2">
                        <b>Solution :</b>
                        {q.rationale && (
                          <div className={`mt-0.5 text-slate-700 ${open || !longSol ? '' : 'line-clamp-3'}`}><RichText html={q.rationale} /></div>
                        )}
                        {q.rationale && longSol && (
                          <button type="button" onClick={() => setExpanded((list) => (open ? list.filter((x) => x !== q._id) : [...list, q._id]))}
                            className="text-xs font-bold text-teal-700 hover:text-teal-900">{open ? 'Show less' : 'Show full solution'}</button>
                        )}
                        {q.rationale && <SolutionVoice question={{ source: 'bank', id: q._id }} solution={q.rationale} />}
                      </div>
                      {(q.reports || []).length > 0 && (
                        <div className="mt-2 p-2 rounded-lg bg-rose-50 border border-rose-200 text-xs">
                          <div className="flex items-center justify-between gap-2 font-bold text-rose-700">
                            <span className="inline-flex items-center gap-1"><Flag className="w-3.5 h-3.5" />Reported by {q.reports.length} student{q.reports.length === 1 ? '' : 's'}</span>
                            {canManage && <button type="button" disabled={saving} onClick={() => run(() => resolveBankQuestion(q._id), '✓ Reports marked resolved')} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-rose-200 hover:bg-rose-100"><CheckCircle2 className="w-3.5 h-3.5" />Mark resolved</button>}
                          </div>
                          <ul className="mt-1 space-y-0.5 text-rose-900">
                            {q.reports.map((rep, k) => <li key={k}>“{rep.reason}” — {rep.studentName || rep.studentId}{rep.at ? `, ${new Date(rep.at).toLocaleDateString('en-IN')}` : ''}</li>)}
                          </ul>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 uppercase">{q.topic}</td>
                    <td className="px-3 py-3 uppercase">{q.subject}</td>
                    <td className="px-3 py-3 uppercase">{q.qType || 'MCQ'}</td>
                    <td className="px-3 py-3">{q.bonusMarks || 0}</td>
                    <td className="px-3 py-3">{q.hint}</td>
                    {canManage && (
                      <td className="px-3 py-3">
                        <div className="flex gap-1">
                          <button type="button" onClick={() => setEditor({ initial: { testId: r.testId, question: q } })} title="Edit" className="p-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white"><Pencil className="w-3.5 h-3.5" /></button>
                          <button type="button" disabled={saving} onClick={() => remove(r)} title="Delete" className="p-2 rounded bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
          <span>Showing {((f.page - 1) * f.limit + 1).toLocaleString('en-IN')}–{Math.min(f.page * f.limit, total).toLocaleString('en-IN')} of {total.toLocaleString('en-IN')} questions</span>
          <div className="flex items-center gap-1">
            <button type="button" disabled={f.page <= 1} onClick={() => setF((x) => ({ ...x, page: 1 }))} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40">First</button>
            <button type="button" disabled={f.page <= 1} onClick={() => setF((x) => ({ ...x, page: x.page - 1 }))} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
            <span className="px-2">Page
              <input type="number" min={1} max={pages} value={f.page} onChange={(e) => { const n = Math.min(pages, Math.max(1, Number(e.target.value) || 1)); setF((x) => ({ ...x, page: n })); }}
                className="mx-1 w-16 px-1.5 py-1 rounded-lg border border-slate-200 text-center" />of {pages.toLocaleString('en-IN')}</span>
            <button type="button" disabled={f.page >= pages} onClick={() => setF((x) => ({ ...x, page: x.page + 1 }))} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
            <button type="button" disabled={f.page >= pages} onClick={() => setF((x) => ({ ...x, page: pages }))} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40">Last</button>
          </div>
        </div>
      )}

      </>)}

      {importing && (
        <BulkUploadModal tests={tests} maxPerTest={meta?.maxPerTest || 200} testId={f.testId}
          onClose={() => { setImporting(false); refresh(); }} onDone={refresh} />
      )}
      {uploadsOpen && <UploadsPanel onClose={() => setUploadsOpen(false)} onChanged={() => { flash('Upload removed'); refresh(); }} />}
      {sharingOpen && (
        <ShareQuestionsModal
          questionIds={selected}
          onClose={() => setSharingOpen(false)}
          onShared={({ count, students, course, level }) => {
            setSelected([]);
            flash(`✓ Shared ${count} question(s) to ${students} ${course} student(s) (Level ${level})`);
          }}
        />
      )}
    </div>
  );
}
