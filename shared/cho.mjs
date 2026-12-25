// Korean-aware search: matches plain text, and initial consonants ("ㄱㅇ" finds "가온").
const L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const cho = s => [...String(s ?? '')].map(c => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? L[Math.floor(n / 588)] : c; }).join('');
const flat = s => String(s ?? '').toLowerCase().replace(/\s/g, '');
export function hit(text, q) { q = flat(q); if (!q) return true; const t = flat(text); return t.includes(q) || /^[ㄱ-ㅎ]+$/.test(q) && cho(t).includes(q); }
