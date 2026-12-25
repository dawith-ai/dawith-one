// Dates and amounts the way people and other programs write them, turned into the one form the records use. What cannot be read comes back unchanged, so the normal check refuses it.
const pad = n => String(n).padStart(2, '0');
export function looseDate(v) {
  const t = String(v ?? '').trim(); if (/^[2-6]\d{4}(\.\d+)?$/.test(t)) return new Date(Math.floor(+t - 25569) * 864e5).toISOString().slice(0, 10); // a day count, as Excel keeps dates
  const m = t.match(/^(\d{4})(\d\d)(\d\d)(?!\d)/) || t.match(/^(\d{4}|\d\d)\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/); if (!m) return t;
  const y = m[1].length === 4 ? m[1] : (+m[1] > 69 ? 19 : 20) + m[1]; return `${y}-${pad(m[2])}-${pad(m[3])}`;
}
export function looseNumber(v) { if (typeof v === 'number') return v; let t = String(v ?? '').replace(/[,\s₩\\￦]|원$|KRW/g, ''); if (/^\(.+\)$/.test(t)) t = '-' + t.slice(1, -1); return t === '-' ? '' : t; }
