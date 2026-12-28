// Word file → the same question layout a .txt upload uses:
//   1. Question / a. Option / ANS: c / Solution: …
// Also handles options side by side on one line, "Answer: Bone", "Correct Answer: C) Bone",
// tables, and a right option that is only highlighted, coloured, bold or underlined.
import { readWordFile } from './wordReader';

const ABC = 'abcdef';
const OPT = /^\(?([a-fA-F])\s*[).:\-–]\s*(.+)$/;
const NUM = /^\d+\s*[).:\-–]\s*(.+)$/;
const ANS = /^(?:the\s+)?(?:(?:correct|right)\s+)?(?:ans(?:wer)?|option|choice|key)(?:\s+key)?(?:\s+is)?\s*[:.\-–=]+\s*(.*)$/i;
const flat = (s) => s.toLowerCase().replace(/[\s.]+/g, ' ').trim();

// "a) One   b) Two" or a second line "c) Three   d) Four" → one line each
function splitOptions(line) {
  const t = line.text;
  const lead = t.match(/^\s*\(?([a-eA-E])\s*[).]/);
  const first = lead ? 0 : t.search(/\s\(?[aA][).]\s*\S.*\s\(?[bB][).]\s*\S/);
  if (first < 0) return [line];
  const cuts = [first];
  let sure = false; // "Vitamin b. complex" is no new option: needs a wide gap, a bracket, or 3 in a row
  for (let i = (lead ? ABC.indexOf(lead[1].toLowerCase()) : 0) + 1; i < 6; i += 1) {
    const rx = new RegExp(`(\\s+)(\\(?)[${ABC[i]}${ABC[i].toUpperCase()}]([).])\\s*\\S`, 'g');
    rx.lastIndex = cuts[cuts.length - 1] + 1;
    const m = rx.exec(t);
    if (!m) break;
    if (m[1].length > 1 || m[1] === '\t' || m[2] || m[3] === ')') sure = true;
    cuts.push(m.index);
  }
  if (cuts.length < 2 || (!sure && cuts.length < 3)) return [line];
  if (first > 0) cuts.unshift(0);
  return cuts.map((c, i) => ({ text: t.slice(c, cuts[i + 1]), em: line.em.slice(c, cuts[i + 1]) }));
}

// The one option that is marked differently from the others
function marked(opts) {
  for (const bit of [1, 2, 4, 8]) {
    const hit = opts.filter((o) => {
      const skip = o.text.length - o.text.replace(OPT, '$2').length;
      const chars = [...o.text].map((c, i) => [c, o.em.charCodeAt(i) - 48]).slice(Math.max(0, skip)).filter(([c]) => /\S/.test(c));
      return chars.length && chars.filter(([, e]) => e & bit).length >= chars.length * 0.8;
    });
    if (hit.length === 1) return opts.indexOf(hit[0]);
  }
  return -1;
}

// → { text, sheets, pictures, old, answers }. sheets = tables that look like an Excel sheet
// (first row has column names); isSheet(rows) decides.
export async function readWordQuestions(file, isSheet) {
  const { lines: raw, tables, pictures, old } = await readWordFile(file);
  const sheets = [];
  const lines = [];
  const cellText = (cell) => cell.filter((l) => l.text != null).map((l) => l.text.trim()).join('\n').trim();
  const take = (list) => list.forEach((l) => {
    if (l.table === undefined) { lines.push(l); return; }
    const rows = tables[l.table];
    const texts = rows.map((r) => r.map(cellText));
    if (isSheet(texts)) { sheets.push(texts); return; }
    rows.forEach((r) => {
      const full = r.filter((c) => c.some((x) => x.table !== undefined || x.text.trim()));
      // "Question | The phalanx is a:" and "A | Ligament" → one line
      const head = full.length === 2 && full[0].length === 1 && full[0][0].text != null ? full[0][0].text.trim() : '';
      if (head && head.length <= 20 && full[1][0].text != null) {
        const lab = /[).:\-–]$/.test(head) ? `${head} ` : /^\d+$|^[a-f]$/i.test(head) ? `${head}. ` : `${head}: `;
        take([{ text: lab + full[1][0].text.trim(), em: '0'.repeat(lab.length) + full[1][0].em.slice(full[1][0].text.search(/\S|$/)) }, ...full[1].slice(1)]);
      } else full.forEach(take);
    });
  });
  take(raw);

  const clean = lines.flatMap(splitOptions).map((l) => {
    const lead = l.text.search(/\S|$/);
    return { text: l.text.trim().replace(/[\t\u00a0]+/g, ' '), em: l.em.slice(lead) };
  });
  // The academic team's long format ("Question 12" on its own line) has its own reader
  const long = clean.some((l) => /^question\s+\d+\s*[:.]?$/i.test(l.text));
  const typed = clean.filter((l) => NUM.test(l.text) || /^q(?:uestion|n)?\b\s*[.:\-]?\s*\d/i.test(l.text)).length;
  const out = [];
  let opts = [];
  let answered = true;
  let answers = 0;
  const close = () => {
    if (!answered && opts.length > 1) {
      const i = marked(opts);
      if (i >= 0) opts[i].text += ' *';
    }
    opts = []; answered = true;
  };
  clean.forEach((l) => {
    let t = l.text;
    if (!t) { if (long || typed < 2) out.push(l); return; }
    if (/^question\s+\d+\s*[:.]?$/i.test(t)) { close(); l.text = t.replace(/\s*[:.]$/, ''); out.push(l); return; }
    const a = t.match(ANS);
    if (a && opts.length) {
      const v = a[1].trim();
      const m = v.match(/^\(?(?:option\s*)?([a-f])\)?\s*(?:$|[).:,\-–])/i);
      const d = v.match(/^\(?([1-6])\)?[.)]?$/);
      let i = m ? ABC.indexOf(m[1].toLowerCase()) : d ? Number(d[1]) - 1 : -1;
      if (i < 0 && v) i = opts.findIndex((o) => flat(o.text.replace(OPT, '$2')) === flat(v));
      answers += 1;
      if (i >= 0) { answered = true; l.text = `${long ? 'Correct Answer' : 'ANS'}: ${ABC[i].toUpperCase()}`; out.push(l); }
      return; // an answer that fits no option: the question is reported as having none
    }
    if (!long) {
      t = t.replace(/^q(?:uestion|n)?\s*[.:\-]?\s*(?:no\.?\s*)?(\d+)\s*[).:\-–]*\s*(?=\S)/i, '$1. ')
        .replace(/^q(?:uestion)?\s*[:.\-–]\s*(?=\S)/i, '1. ')
        .replace(/^option\s*([a-f])\s*[).:\-–]\s*/i, '$1. ')
        .replace(/^(?:detailed\s+|brief\s+)?(?:rational|rationale|explanation|solution|reason|sol|exp)\s*[:.\-–]\s*/i, 'Solution: ');
      const cut = l.text.length - t.length;
      l.em = cut > 0 ? l.em.slice(cut) : '0'.repeat(-cut) + l.em;
      l.text = t;
    }
    if (/^solution:/i.test(t)) { out.push(l); return; }
    const o = t.match(OPT);
    if (o && ABC[opts.length] === o[1].toLowerCase()) {
      if (!opts.length) answered = false;
      if (/\*\s*$/.test(t)) answered = true;
      l.text = `${o[1]}. ${o[2]}`;
      l.em = l.em.slice(t.length - o[2].length).padStart(l.text.length, '0');
      opts.push(l); out.push(l); return;
    }
    if (NUM.test(t)) close();
    out.push(l);
  });
  close();
  return { text: out.map((l) => l.text).join('\n'), sheets, pictures, old: Boolean(old), answers };
}
