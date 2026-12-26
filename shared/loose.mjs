// Dates and amounts the way people and other programs write them, turned into the one form the records use. What cannot be read comes back unchanged, so the normal check refuses it.
const pad = n => String(n).padStart(2, '0');
export function looseDate(v) {
  const t = String(v ?? '').trim(); if (/^[2-6]\d{4}(\.\d+)?$/.test(t)) return new Date(Math.floor(+t - 25569) * 864e5).toISOString().slice(0, 10); // a day count, as Excel keeps dates
  const m = t.match(/^(\d{4})(\d\d)(\d\d)(?!\d)/) || t.match(/^(\d{4}|\d\d)\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/); if (!m) return t;
  const y = m[1].length === 4 ? m[1] : (+m[1] > 69 ? 19 : 20) + m[1]; return `${y}-${pad(m[2])}-${pad(m[3])}`;
}
export function looseNumber(v) { if (typeof v === 'number') return v; let t = String(v ?? '').replace(/[,\s₩\\￦]|원$|KRW/g, ''); if (/^\(.+\)$/.test(t)) t = '-' + t.slice(1, -1); return t === '-' ? '' : t; }
// Korean text kept in a Western (latin1) column comes back as "ÇÑºû": the same bytes read the wrong way. Read them again as UTF-8 or EUC-KR, and keep the result only when it is plainly Korean.
let west; const read = (b, enc) => { try { return new TextDecoder(enc, { fatal: true }).decode(b); } catch { return ''; } }, korean = s => /[가-힣]/.test(s) && !/[^\x00-\x7f\u00a0-\u00ff가-힣ㄱ-ㆎ一-鿿豈-﫿\u2010-\u2027\u2030-\u33ff\uff01-\uffee]/.test(s);
export function mend(s) {
  if (typeof s !== 'string' || !/[\u0080-\u00ff]/.test(s) || /[가-힣]/.test(s)) return s; west ??= new Map([...new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128))].map((c, i) => [c, i + 128]));
  const b = []; for (const c of s) { const n = c.charCodeAt(0) < 128 ? c.charCodeAt(0) : west.get(c); if (n === undefined) return s; b.push(n); } const all = Uint8Array.from(b), cut = all.subarray(0, -1);
  for (const x of [read(all, 'utf-8'), read(all, 'euc-kr'), read(cut, 'euc-kr')]) if (korean(x)) return x; return s;
}
// Useful life is kept in months here, and in years nearly everywhere else.
export const lifeMonths = v => v > 0 && v <= 50 && v !== 24 && v !== 36 && v !== 48 ? v * 12 : v;
