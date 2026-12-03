// Turns pasted / uploaded question text into test questions for the online test
// builder. Understands two formats:
//
// 1) Simple (blank line between questions, * marks the right option):
//      Which code set is used for inpatient procedures?
//      A) CPT
//      B) ICD-10-PCS *
//
// 2) Full question-bank format (as prepared by the academic team):
//      Question 12
//      Phase: …            ← ignored
//      Q: The hepatic flexure of the colon is located between the:
//         A. Ascending and transverse colon
//         B. …
//      Correct Answer: A            (or "Answer : A")
//      Detailed Rationale: …        (or "Rational : …")
//      Why Other Options Are Wrong:
//         B: That is the splenic flexure.
//      Tags: …             ← ignored
//      2026 Update Check: … ← ignored
//      ────────────────
const OPTION_RX = /^\(?([A-Fa-f])[).:\-]\s*(.+)$/;
const SKIP_RX = /^(phase\s*:|tags\s*:|20\d\d\s+update\s+check|duplicate\s+check|quality\s+status|phase\s+\d+\s*:)/i;
// "Subject: DIGESTIVE SYSTEM" (also Topic / Chapter / System) — before the first
// question it labels every question; inside a question, just that one
const LABEL_RX = /^(subject|topic|chapter|system)\s*:\s*(.+)$/i;
const SEPARATOR_RX = /^[─—\-_=*]{5,}$/;

function parseRichBlock(lines, defaults) {
  const meta = {}; // phase, subtopic, difficulty, system from the Phase / Tags lines
  const qLines = [];
  const options = [];
  let answer = -1;
  let rationale = [];
  const wrong = [];
  let mode = 'q'; // q | options | rationale | wrong
  const labels = {};
  for (const raw of lines) {
    const l = raw.trim();
    // "Phase: Class Practice | Subtopic: … | Difficulty: Easy | Type: Concept" and
    // "Tags: System: Respiratory | …" — read as details only, never shown in the question
    if (/^(phase|tags)\s*:/i.test(l)) {
      l.replace(/^tags\s*:\s*/i, '').split('|').forEach((part) => {
        const kv = part.match(/^\s*([a-z ]+?)\s*:\s*(.+?)\s*$/i);
        if (!kv) return;
        const k = kv[1].toLowerCase();
        if (k === 'phase' && !meta.phase) meta.phase = kv[2];
        else if (k === 'subtopic' && !meta.subtopic) meta.subtopic = kv[2];
        else if (k === 'difficulty' && !meta.difficulty) meta.difficulty = kv[2];
        else if (k === 'system' && !meta.system) meta.system = kv[2];
      });
      continue;
    }
    if (!l || SKIP_RX.test(l) || SEPARATOR_RX.test(l)) continue;
    const lab = l.match(LABEL_RX);
    if (lab && mode !== 'rationale') { labels[lab[1].toLowerCase() === 'system' ? 'subject' : lab[1].toLowerCase()] = lab[2].trim(); continue; }
    if (/^question\s+\d+\s*$/i.test(l)) continue;
    let m;
    if ((m = l.match(/^(?:correct\s+)?answer\s*[:\-]\s*\(?([A-Fa-f])\)?\b/i))) { answer = 'ABCDEF'.indexOf(m[1].toUpperCase()); mode = 'after'; continue; }
    if ((m = l.match(/^(?:detailed\s+)?rational(?:e)?\s*[:\-]\s*(.*)$/i))) { mode = 'rationale'; if (m[1]) rationale.push(m[1]); continue; }
    if (/^why\s+(the\s+)?other\s+options\s+(are|were)\s+wrong\s*:?\s*$/i.test(l)) { mode = 'wrong'; continue; }
    if (mode === 'wrong') {
      if ((m = l.match(/^([A-Fa-f])\s*[:).\-]\s*(.+)$/)) && !/^correct\b/i.test(m[2].trim())) wrong.push(`${m[1].toUpperCase()}: ${m[2].trim()}`);
      continue;
    }
    if (mode === 'rationale') { rationale.push(l); continue; }
    if ((mode === 'q' || mode === 'options') && (m = l.match(OPTION_RX)) && (qLines.length || options.length)) {
      let opt = m[2].trim();
      if (/\*\s*$/.test(opt)) { answer = options.length; opt = opt.replace(/\s*\*\s*$/, ''); }
      options.push(opt);
      mode = 'options';
      continue;
    }
    if (mode === 'q') qLines.push(l.replace(/^q\s*[:.]\s*/i, '').replace(/^\.\s*/, '').replace(/^\d+[).]\s*/, ''));
  }
  if (!qLines.length || options.length < 2) return null;
  const parts = [];
  if (rationale.length) parts.push(rationale.join(' '));
  if (wrong.length) parts.push(`Why the other options are wrong:\n${wrong.join('\n')}`);
  return {
    ...defaults,
    ...labels,
    ...meta,
    q: qLines.join(' '),
    options: options.slice(0, 6),
    answer: answer >= 0 && answer < options.length ? answer : 0,
    answerFound: answer >= 0,
    rationale: parts.join('\n\n')
  };
}

export function parseQuestionText(text, defaults = {}) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  // Full format: split on "Question N" headers (or separator lines)
  const rich = lines.some((l) => /^\s*question\s+\d+\s*$/i.test(l)) || /correct\s+answer\s*:/i.test(src);
  // Labels written before the first question apply to all questions
  const head = {};
  for (const l of lines) {
    const t = l.trim();
    if (!t) continue;
    const lab = t.match(LABEL_RX);
    if (!lab) break;
    head[lab[1].toLowerCase() === 'system' ? 'subject' : lab[1].toLowerCase()] = lab[2].trim();
  }
  const base = { ...defaults, ...head };
  if (head.subject && !head.topic) base.topic = head.subject;
  if (head.subject && !head.chapter) base.chapter = head.subject;
  let blocks;
  if (rich) {
    blocks = [];
    let cur = [];
    for (const l of lines) {
      if (/^\s*question\s+\d+\s*$/i.test(l) || SEPARATOR_RX.test(l.trim())) {
        if (cur.some((x) => x.trim())) blocks.push(cur);
        cur = [];
        continue;
      }
      cur.push(l);
    }
    if (cur.some((x) => x.trim())) blocks.push(cur);
  } else {
    blocks = src.split(/\n\s*\n/).map((b) => b.split('\n'));
  }
  return blocks.map((b) => parseRichBlock(b.filter((l) => !(LABEL_RX.test(l.trim()) && Object.values(head).includes(l.trim().replace(LABEL_RX, '$2').trim()))), base)).filter(Boolean);
}
