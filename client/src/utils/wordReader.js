// Reads the text of Word files in the browser, without extra packages.
//   readWordFile(file) → { lines: [{ text, em }], tables: [rows], pictures }
// .docx: a zip of XML. Word's automatic numbers ("1.", "a.") are not part of the text,
//        so they are worked out here from the numbering definitions.
// .doc (Word 97–2003): plain text only. Automatic numbers and colours are not readable.
// em marks each character: 1 highlighted, 2 coloured, 4 bold, 8 underlined. Teachers often
// mark the right option that way instead of writing the answer.
import { unzip } from '../components/spreadsheetReader';

const MAX_MB = 25;
const SAVE_AS = 'Open it in Word, use File → Save As → Word Document (.docx), and upload that.';
const kids = (el, name) => [...(el?.children || [])].filter((c) => c.localName === name);
const kid = (el, name) => kids(el, name)[0];
const attr = (el, name) => el?.getAttribute(`w:${name}`) ?? el?.getAttribute(name) ?? '';
const on = (el) => Boolean(el) && !/^(0|false|none|off)$/i.test(attr(el, 'val'));

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋' };
const shift = (t, map) => ([...t].every((c) => map[c]) ? [...t].map((c) => map[c]).join('') : t);

const letters = (n) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);
const roman = (n) => {
  let r = '';
  [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].forEach(([v, s]) => { while (n >= v) { r += s; n -= v; } });
  return r;
};
const numberAs = (n, fmt) => ({
  lowerLetter: letters(n), upperLetter: letters(n).toUpperCase(), lowerRoman: roman(n), upperRoman: roman(n).toUpperCase()
}[fmt] || String(n));

function numberingOf(xml) {
  const abstracts = {};
  const nums = {};
  const root = xml ? new DOMParser().parseFromString(xml, 'application/xml').documentElement : null;
  const level = (l) => ({ start: Number(attr(kid(l, 'start'), 'val') || 1), fmt: attr(kid(l, 'numFmt'), 'val') || 'decimal', text: attr(kid(l, 'lvlText'), 'val') });
  kids(root, 'abstractNum').forEach((a) => {
    abstracts[attr(a, 'abstractNumId')] = Object.fromEntries(kids(a, 'lvl').map((l) => [attr(l, 'ilvl'), level(l)]));
  });
  kids(root, 'num').forEach((n) => {
    const restart = {};
    const own = {};
    kids(n, 'lvlOverride').forEach((o) => {
      const s = kid(o, 'startOverride');
      if (s) restart[attr(o, 'ilvl')] = Number(attr(s, 'val'));
      if (kid(o, 'lvl')) own[attr(o, 'ilvl')] = level(kid(o, 'lvl'));
    });
    nums[attr(n, 'numId')] = { abs: attr(kid(n, 'abstractNumId'), 'val'), restart, own };
  });
  const counts = {}; // abstract list → the count at each level
  const seen = new Set();
  return (numId, ilvl) => {
    const num = nums[numId];
    const lvls = num && { ...abstracts[num.abs], ...num.own };
    const lvl = lvls?.[ilvl];
    if (!lvl || lvl.fmt === 'none') return '';
    const c = counts[num.abs] || (counts[num.abs] = {});
    if (!seen.has(numId)) {
      seen.add(numId);
      Object.entries(num.restart).forEach(([l, s]) => { c[l] = s - 1; });
    }
    c[ilvl] = (c[ilvl] ?? lvl.start - 1) + 1;
    Object.keys(c).forEach((l) => { if (Number(l) > ilvl) delete c[l]; });
    if (lvl.fmt === 'bullet') return '';
    // 1. question → 1. 2. 3. 4. options one level in: read those as a. b. c. d.
    if (ilvl === 1 && lvl.fmt === 'decimal' && !/%1/.test(lvl.text) && c[1] <= 6) return `${letters(c[1])}.`;
    const label = lvl.text.replace(/%(\d)/g, (_, d) => numberAs(c[d - 1] ?? lvls[d - 1]?.start ?? 1, lvls[d - 1]?.fmt)).trim();
    return /[\da-z]$/i.test(label) ? `${label}.` : label;
  };
}

async function readDocx(buffer) {
  let parts;
  try {
    parts = await unzip(buffer, (n) => /^word\/(document|numbering|styles)\.xml$/.test(n));
  } catch (e) {
    if (/browser/i.test(e.message)) throw new Error('This browser cannot open Word files. Please use the latest Chrome or Edge.');
    throw new Error(`This Word file could not be opened. ${SAVE_AS}`);
  }
  if (!parts['word/document.xml']) throw new Error('This is not a Word document.');
  const doc = new DOMParser().parseFromString(parts['word/document.xml'], 'application/xml');
  const label = numberingOf(parts['word/numbering.xml']);
  const styles = {};
  if (parts['word/styles.xml']) {
    kids(new DOMParser().parseFromString(parts['word/styles.xml'], 'application/xml').documentElement, 'style').forEach((s) => {
      const p = kid(kid(s, 'pPr'), 'numPr');
      styles[attr(s, 'styleId')] = { numId: attr(kid(p, 'numId'), 'val'), ilvl: attr(kid(p, 'ilvl'), 'val'), based: attr(kid(s, 'basedOn'), 'val') };
    });
  }
  let pictures = 0;

  const paragraph = (p) => {
    let text = '';
    let em = '';
    const add = (t, e) => { text += t; em += String.fromCharCode(48 + e).repeat(t.length); };
    const walk = (el, e, pos) => {
      for (const c of el.children) {
        const n = c.localName;
        if (n === 'r') {
          const pr = kid(c, 'rPr');
          const color = attr(kid(pr, 'color'), 'val').toLowerCase();
          const fill = attr(kid(pr, 'shd'), 'fill').toLowerCase();
          walk(c, (on(kid(pr, 'highlight')) || (fill && !/^(auto|ffffff)$/.test(fill)) ? 1 : 0)
            | (color && !/^(auto|0{6}|[0-3][0-9a-f]([0-3][0-9a-f]){2})$/.test(color) ? 2 : 0)
            | (on(kid(pr, 'b')) ? 4 : 0) | (on(kid(pr, 'u')) ? 8 : 0), attr(kid(pr, 'vertAlign'), 'val'));
        } else if (n === 't') {
          const t = c.textContent;
          add(pos === 'superscript' ? shift(t, SUP) : pos === 'subscript' ? shift(t, SUB) : t, e);
        } else if (n === 'tab') { if (el.localName === 'r') add('\t', e); }
        else if (n === 'br' || n === 'cr') add('\n', e);
        else if (n === 'noBreakHyphen') add('-', e);
        else if (n === 'drawing' || n === 'pict' || n === 'object') {
          if (c.getElementsByTagName('a:blip').length || c.getElementsByTagName('v:imagedata').length) pictures += 1;
          [...c.getElementsByTagName('w:txbxContent')].forEach((b) => kids(b, 'p').forEach((q) => { add('\n', 0); walk(q, 0); }));
        } else if (!/^(pPr|rPr|del|moveFrom|Fallback|instrText|delText)$/.test(n)) walk(c, e, pos);
      }
    };
    walk(p, 0);
    const pr = kid(p, 'pPr');
    const np = kid(pr, 'numPr');
    let numId = attr(kid(np, 'numId'), 'val');
    let ilvl = attr(kid(np, 'ilvl'), 'val');
    for (let s = styles[attr(kid(pr, 'pStyle'), 'val')], i = 0; s && i < 10 && !numId; s = styles[s.based], i += 1) {
      numId = s.numId; ilvl = ilvl || s.ilvl;
    }
    const lab = numId && numId !== '0' ? label(numId, Number(ilvl || 0)) : '';
    if (lab) { text = `${lab} ${text}`; em = '0'.repeat(lab.length + 1) + em; }
    let at = 0;
    return text.split('\n').map((t) => { const l = { text: t, em: em.slice(at, at + t.length) }; at += t.length + 1; return l; });
  };

  const lines = [];
  const tables = [];
  const block = (el, into) => {
    for (const c of el.children) {
      if (c.localName === 'p') into.push(...paragraph(c));
      else if (c.localName === 'tbl') {
        const rows = kids(c, 'tr').map((r) => kids(r, 'tc').map((cell) => { const own = []; block(cell, own); return own; }));
        into.push({ table: tables.length });
        tables.push(rows);
      } else if (!/^(sectPr|tcPr|del|moveFrom)$/.test(c.localName)) block(c, into);
    }
  };
  block(kid(doc.documentElement, 'body'), lines);
  return { lines, tables, pictures };
}

// Word 97–2003: the text is in pieces listed in the table stream ([MS-DOC] 2.4.1)
function readDoc(buffer) {
  const bad = () => new Error(`This old Word (.doc) file could not be read. ${SAVE_AS}`);
  const v = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  const size = 1 << v.getUint16(30, true);
  const at = (s) => (s + 1) * size;
  const fatSecs = [];
  for (let i = 0; i < 109; i += 1) { const s = v.getUint32(76 + i * 4, true); if (s < 0xfffffffa) fatSecs.push(s); }
  for (let s = v.getUint32(68, true), n = 0; s < 0xfffffffa && n < 1000; n += 1) {
    for (let i = 0; i < size / 4 - 1; i += 1) { const x = v.getUint32(at(s) + i * 4, true); if (x < 0xfffffffa) fatSecs.push(x); }
    s = v.getUint32(at(s) + size - 4, true);
  }
  const fat = (s) => v.getUint32(at(fatSecs[Math.floor(s / (size / 4))]) + (s % (size / 4)) * 4, true);
  const chain = (s) => {
    const out = [];
    const most = buffer.byteLength / size;
    while (s < 0xfffffffa) { if (out.length > most) throw bad(); out.push(u8.subarray(at(s), at(s) + size)); s = fat(s); }
    const all = new Uint8Array(out.length * size);
    out.forEach((b, i) => all.set(b, i * size));
    return all;
  };
  const dir = chain(v.getUint32(48, true));
  const dv = new DataView(dir.buffer);
  const entries = {};
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const len = dv.getUint16(o + 64, true);
    if (len > 2) entries[new TextDecoder('utf-16le').decode(dir.subarray(o, o + len - 2))] = { start: dv.getUint32(o + 116, true), size: dv.getUint32(o + 120, true), type: dir[o + 66] };
  }
  const root = Object.values(entries).find((e) => e.type === 5);
  let mini;
  const stream = (name) => {
    const e = entries[name];
    if (!e) throw bad();
    if (e.size >= v.getUint32(56, true)) return chain(e.start).subarray(0, e.size);
    if (!mini) { const f = chain(v.getUint32(60, true)); mini = { data: chain(root.start), fat: new DataView(f.buffer) }; }
    const all = new Uint8Array(Math.ceil(e.size / 64) * 64);
    for (let s = e.start, i = 0; s < 0xfffffffa && i < all.length; i += 64) { all.set(mini.data.subarray(s * 64, s * 64 + 64), i); s = mini.fat.getUint32(s * 4, true); }
    return all.subarray(0, e.size);
  };
  const word = stream('WordDocument');
  const w = new DataView(word.buffer, word.byteOffset, word.byteLength);
  const flags = w.getUint16(10, true);
  if (flags & 0x100) throw new Error('This Word file has a password. Remove the password in Word and upload it again.');
  const tab = stream(flags & 0x200 ? '1Table' : '0Table');
  const t = new DataView(tab.buffer, tab.byteOffset, tab.byteLength);
  const chars = w.getUint32(0x4c, true); // main text only: no footnotes, headers
  let p = w.getUint32(0x1a2, true);
  while (tab[p] === 1) p += 3 + t.getUint16(p + 1, true);
  if (tab[p] !== 2) throw bad();
  const n = (t.getUint32(p + 1, true) - 4) / 12;
  p += 5;
  let text = '';
  for (let i = 0; i < n && text.length < chars; i += 1) {
    const count = t.getUint32(p + (i + 1) * 4, true) - t.getUint32(p + i * 4, true);
    const fc = t.getUint32(p + (n + 1) * 4 + i * 8 + 2, true);
    const narrow = fc & 0x40000000;
    const off = narrow ? (fc & 0x3fffffff) / 2 : fc;
    text += new TextDecoder(narrow ? 'windows-1252' : 'utf-16le').decode(word.subarray(off, off + count * (narrow ? 1 : 2)));
  }
  text = text.slice(0, chars);
  const pictures = (text.match(/[\x01\x08]/g) || []).length;
  // eslint-disable-next-line no-control-regex
  text = text.replace(/\x13[^\x13\x14\x15]*\x14?|\x15/g, '').replace(/\x1e/g, '-').replace(/[\x00-\x06\x08\x0e-\x12\x16-\x1d\x1f]/g, '').replace(/[\x0b\x0c]/g, '\r');

  // Table cells end with \x07 and so does each row: "a⌁b⌁⌁"
  const lines = [];
  const tables = [];
  const plain = (s) => s.split('\r').map((x) => ({ text: x, em: '' }));
  let rest = text;
  while (rest.includes('\x07')) {
    const from = rest.lastIndexOf('\r', rest.indexOf('\x07')) + 1;
    lines.push(...plain(rest.slice(0, from)));
    rest = rest.slice(from);
    const rows = [];
    let row = [];
    let cols = 0;
    while (true) { // eslint-disable-line no-constant-condition
      const i = rest.indexOf('\x07');
      if (i < 0) break;
      const cell = rest.slice(0, i);
      if (cols ? row.length === cols : !cell && row.length) { cols = row.length; rows.push(row); row = []; if (cell) break; rest = rest.slice(i + 1); continue; }
      if (!row.length && rows.length && cell.includes('\r') && cols > 1) break; // text after the table
      row.push(plain(cell));
      rest = rest.slice(i + 1);
    }
    if (row.length) rows.push(row);
    lines.push({ table: tables.length });
    tables.push(rows);
  }
  lines.push(...plain(rest));
  return { lines, tables, pictures, old: true };
}

export async function readWordFile(file) {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`This Word file is over ${MAX_MB} MB. Split it into smaller files.`);
  const buffer = await file.arrayBuffer();
  const b = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength));
  if (b[0] === 0x50 && b[1] === 0x4b) return readDocx(buffer);
  if (b[0] === 0xd0 && b[1] === 0xcf) {
    try { return readDoc(buffer); } catch (e) {
      throw e instanceof RangeError || e instanceof TypeError ? new Error(`This old Word (.doc) file could not be read. ${SAVE_AS}`) : e;
    }
  }
  throw new Error(`This file is not a real Word document. ${SAVE_AS}`);
}
