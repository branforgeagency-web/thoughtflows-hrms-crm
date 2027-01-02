// Excel (.xlsx) and PDF files for the Founders Desk, made on the server from the same rows the
// screen shows. An .xlsx is a zip of small XML files, so no extra package is needed for it.
import zlib from 'zlib';
import { jsPDF } from 'jspdf';

// ---- zip ---------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, text] of files) {
    const nameBuf = Buffer.from(name);
    const raw = Buffer.from(text, 'utf8');
    const data = zlib.deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12); // 1 Jan 1980
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(nameBuf.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(at, 42);
    parts.push(head, nameBuf, data);
    dir.push(entry, nameBuf);
    at += 30 + nameBuf.length + data.length;
  }
  const dirBuf = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dirBuf, end]);
}

// ---- Excel -------------------------------------------------------------------
// eslint-disable-next-line no-control-regex
const xml = (v) => String(v ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const NUMERIC = new Set(['num', 'inr', 'pct']);
// Cell styles in styles.xml: 0 text, 1 title, 2 heading, 3 whole number, 4 rupees, 5 percent, 6 note
const STYLE = { num: 3, inr: 4, pct: 5 };
const cell = (ref, v, style) => (typeof v === 'number' && Number.isFinite(v)
  ? `<c r="${ref}" s="${style}"><v>${v}</v></c>`
  : v === '' || v == null ? '' : `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`);

/** { title, lines: [text], columns: [{ k, label, f }], rows } → Buffer */
export function toXlsx({ title, lines = [], columns, rows }) {
  const out = [];
  let r = 0;
  const row = (cells) => { r += 1; out.push(`<row r="${r}">${cells.map(([v, s], i) => cell(`${colName(i)}${r}`, v, s)).join('')}</row>`); };
  row([[title, 1]]);
  lines.forEach((l) => row([[l, 6]]));
  row([]);
  row(columns.map((c) => [c.label, 2]));
  const headRow = r;
  for (const x of rows) row(columns.map((c) => { const v = x[c.k]; return [NUMERIC.has(c.f) && typeof v === 'number' ? v : v == null ? '' : typeof v === 'number' ? v : String(v), STYLE[c.f] || 0]; }));
  const width = (c) => Math.min(46, Math.max(10, c.label.length + 3, ...rows.slice(0, 300).map((x) => String(x[c.k] ?? '').length + 2)));
  const last = `${colName(columns.length - 1)}${Math.max(r, headRow)}`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(c)}" customWidth="1"/>`).join('')}</cols><sheetData>${out.join('')}</sheetData><autoFilter ref="A${headRow}:${last}"/></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="[&gt;=10000000]&quot;₹&quot;##\\,##\\,##\\,##0;[&gt;=100000]&quot;₹&quot;##\\,##\\,##0;&quot;₹&quot;##,##0"/><numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF12265F"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF566079"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF12265F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/><xf fontId="1" applyFont="1"/><xf fontId="2" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf fontId="3" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', styles],
    ['xl/worksheets/sheet1.xml', sheet]
  ]);
}

// ---- PDF ---------------------------------------------------------------------
// The PDF's built-in font has no rupee sign, so amounts are written "Rs."
const plain = (v) => String(v ?? '').replace(/₹\s?/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/✓/g, '').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const show = (v, f) => (v == null || v === '' ? '-' : typeof v !== 'number' ? plain(v) : f === 'inr' ? `Rs. ${Math.round(v).toLocaleString('en-IN')}` : f === 'pct' ? `${v}%` : v.toLocaleString('en-IN'));
const PAD = 5;

export function toPdf({ title, lines = [], columns, rows, brand = 'ThoughtFlows Leadership Hub' }) {
  const doc = new jsPDF({ orientation: columns.length > 5 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 32;
  const size = columns.length > 10 ? 6.8 : columns.length > 7 ? 7.6 : 8.6;
  doc.setFont('helvetica', 'normal').setFontSize(size);
  // Each column takes the room its text needs; when that is too much, all shrink and text wraps
  const need = columns.map((c) => Math.min(190, Math.max(doc.getTextWidth(plain(c.label)) * 1.1, ...rows.slice(0, 400).map((r) => doc.getTextWidth(show(r[c.k], c.f)))) + PAD * 2 + 2));
  const scale = (W - 2 * M) / need.reduce((a, b) => a + b, 0);
  const widths = need.map((n) => n * scale);
  const right = (c) => NUMERIC.has(c.f);
  let y;
  const head = (first) => {
    doc.setFillColor(18, 38, 95).rect(0, 0, W, first ? 54 : 26, 'F');
    doc.setTextColor(255).setFont('helvetica', 'bold').setFontSize(first ? 16 : 9).text(plain(title), M, first ? 34 : 17);
    doc.setFont('helvetica', 'normal').setFontSize(9).text(brand, W - M, first ? 34 : 17, { align: 'right' });
    y = first ? 72 : 40;
    if (first) {
      doc.setTextColor(86, 96, 121).setFontSize(8.5);
      lines.forEach((l) => doc.splitTextToSize(plain(l), W - 2 * M).forEach((t) => { doc.text(t, M, y); y += 12; }));
      y += 2;
    }
    doc.setFont('helvetica', 'bold').setFontSize(size);
    const labels = columns.map((c, i) => doc.splitTextToSize(plain(c.label), widths[i] - PAD * 2));
    const h = Math.max(...labels.map((l) => l.length)) * (size + 2) + PAD * 2 - 1;
    doc.setFillColor(232, 237, 250).rect(M, y, W - 2 * M, h, 'F').setTextColor(18, 38, 95);
    let x = M;
    columns.forEach((c, i) => { doc.text(labels[i], right(c) ? x + widths[i] - PAD : x + PAD, y + PAD + size - 1, right(c) ? { align: 'right' } : undefined); x += widths[i]; });
    y += h;
    doc.setFont('helvetica', 'normal').setTextColor(16, 26, 54);
  };
  head(true);
  if (!rows.length) { doc.setFontSize(10).text('No records for these filters.', M, y + 24); }
  rows.forEach((r) => {
    const texts = columns.map((c, i) => doc.splitTextToSize(show(r[c.k], c.f), widths[i] - PAD * 2).slice(0, 4));
    const h = Math.max(...texts.map((t) => t.length)) * (size + 2) + PAD * 2 - 2;
    if (y + h > H - 30) { doc.addPage(); head(false); }
    let x = M;
    columns.forEach((c, i) => { doc.text(texts[i], right(c) ? x + widths[i] - PAD : x + PAD, y + PAD + size - 1, right(c) ? { align: 'right' } : undefined); x += widths[i]; });
    y += h;
    doc.setDrawColor(224, 229, 240).setLineWidth(0.5).line(M, y, W - M, y);
  });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) { doc.setPage(p).setFontSize(8).setTextColor(86, 96, 121).text(`Page ${p} of ${pages}`, W - M, H - 14, { align: 'right' }); }
  return Buffer.from(doc.output('arraybuffer'));
}
