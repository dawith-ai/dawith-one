// Reads and writes plain .xlsx sheets (values only). Runs in browsers and Node without packages.
const enc = new TextEncoder(), dec = new TextDecoder(), MAX = 60e6;
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc = b => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ c >>> 8; return (c ^ -1) >>> 0; };
const xml = v => String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const col = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
function zip(files) {
  const out = [], dir = []; let at = 0; const put = b => { out.push(b); at += b.length; };
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), sum = crc(d), start = at;
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, sum, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 33, true); c.setUint32(16, sum, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, start, true);
    put(new Uint8Array(h.buffer)); put(n); put(d); dir.push(new Uint8Array(c.buffer), n);
  }
  const start = at; dir.forEach(put); const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, at - start, true); e.setUint32(16, start, true); put(new Uint8Array(e.buffer));
  const all = new Uint8Array(at); let p = 0; for (const b of out) { all.set(b, p); p += b.length; } return all;
}
// rows: array of arrays. Numbers stay numbers; everything else is text, so a leading "=" is never run as a formula.
export const writeXlsx = (rows, name = 'Sheet1') => writeBook([{ name, rows }]);
export function writeBook(sheets) {
  const wide = rows => rows.reduce((a, r) => { r.forEach((v, i) => a[i] = Math.min(50, Math.max(a[i] || 8, [...String(v ?? '')].reduce((n, c) => n + (c > '\u1100' ? 2 : 1), 2)))); return a; }, []), used = new Set(), names = sheets.map(({ name }) => { const b = String(name).replace(/[\\/?*:[\]]/g, ' ').trim().slice(0, 31) || 'Sheet'; let n = b, i = 2; while (used.has(n)) n = b.slice(0, 28) + ' ' + i++; used.add(n); return n; });
  const cell = (v, r, c, s) => v === undefined || v === null || v === '' ? '' : typeof v === 'number' && Number.isFinite(v) ? `<c r="${col(c)}${r}" s="${s ? 1 : 2}"><v>${v}</v></c>` : `<c r="${col(c)}${r}" t="inlineStr"${s ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(String(v).slice(0, 32000))}</t></is></c>`;
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((x, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${sheets.map((x, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="3" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ...sheets.map(({ rows }, i) => [`xl/worksheets/sheet${i + 1}.xml`, `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wide(rows).map((n, i) => `<col min="${i + 1}" max="${i + 1}" width="${n}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c, !i)).join('')}</row>`).join('')}</sheetData></worksheet>`]),
  ]);
}
const un = s => s.replace(/<[^>]*>/g, '').replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => d || h ? String.fromCodePoint(Math.min(0x10ffff, d ? +d : parseInt(h, 16))) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] ?? m);
export async function readXlsx(buf) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength), bad = () => { throw new Error('엑셀 파일을 읽지 못했습니다. .xlsx 형식인지 확인하세요'); }; let e = b.length - 22, total = 0;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) if (--e < b.length - 66000) bad(); if (e < 0) bad();
  const F = {}; let p = v.getUint32(e + 16, true); for (let i = 0, n = v.getUint16(e + 10, true); i < n; i++) { if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) bad(); const nl = v.getUint16(p + 28, true); F[dec.decode(b.subarray(p + 46, p + 46 + nl))] = { m: v.getUint16(p + 10, true), c: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) }; p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  const get = async n => {
    const f = F[n]; if (!f) return ''; const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), d = b.subarray(s, s + f.c); if (!f.m) return dec.decode(d); if (f.m !== 8) bad();
    const r = new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), L = []; for (;;) { const x = await r.read(); if (x.done) break; total += x.value.length; if (total > MAX) throw new Error('엑셀 파일이 너무 큽니다'); L.push(x.value); } return dec.decode(await new Blob(L).arrayBuffer());
  };
  const wb = await get('xl/workbook.xml') || bad(), rid = wb.match(/<(?:\w+:)?sheet\b[^>]*r:id="([^"]+)"/)?.[1], rel = (await get('xl/_rels/workbook.xml.rels')).match(new RegExp(`<Relationship\\b(?=[^>]*Id="${rid?.replace(/\W/g, '')}")[^>]*Target="([^"]+)"`))?.[1] || 'worksheets/sheet1.xml';
  const sheet = await get(rel[0] === '/' ? rel.slice(1) : 'xl/' + rel) || bad(), S = [...(await get('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => un([...m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  const st = await get('xl/styles.xml'), own = new Set([...st.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].filter(m => /[ymd]/i.test(m[2].replace(/"[^"]*"|\[[^\]]*\]|&quot;.*?&quot;/g, ''))).map(m => +m[1])), xf = [...(st.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || '').matchAll(/<xf\b[^>]*>/g)].map(m => +(m[0].match(/numFmtId="(\d+)"/)?.[1] || 0)), date = s => { const f = xf[s]; return f >= 14 && f <= 17 || f === 22 || own.has(f); }, base = /date1904="(1|true)"/.test(wb) ? 24107 : 25569;
  const rows = []; for (const r of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) { const o = []; let i = -1; for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) { const at = c[1].match(/\br="([A-Z]+)/)?.[1]; i = at ? [...at].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : i + 1; if (i > 500) continue; const t = c[1].match(/\bt="(\w+)"/)?.[1], raw = c[2]?.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1]; o[i] = t === 's' ? S[+raw] ?? '' : t === 'inlineStr' ? un([...(c[2] || '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')) : raw === undefined ? '' : t === 'b' ? (raw === '1' ? '예' : '') : !t && date(+(c[1].match(/\bs="(\d+)"/)?.[1] || 0)) && +raw > 0 ? new Date(Math.round((+raw - base) * 864e5)).toISOString().slice(0, 10) : un(raw); } const x = Array.from(o, y => y ?? ''); if (x.some(y => y !== '')) rows.push(x); if (rows.length > 20000) break; }
  return rows;
}
