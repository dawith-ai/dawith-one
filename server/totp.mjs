import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newSecret = () => Array.from(randomBytes(32), b => A[b & 31]).join('');
const raw = s => { let v = 0, n = 0; const o = []; for (const c of s) { v = (v << 5 | A.indexOf(c)) & 0xffff; n += 5; if (n >= 8) { n -= 8; o.push(v >>> n & 255); } } return Buffer.from(o); };
export function codeAt(secret, step) { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(step)); const h = createHmac('sha1', raw(secret)).update(b).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); }
// Returns the matching 30-second step, or 0. A step that was already used is refused, so a code works once.
export function check(secret, code, last = 0, now = Date.now()) { const c = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(c)) return 0; const t = Math.floor(now / 3e4); for (const s of [t, t - 1, t + 1]) if (s > last && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(c))) return s; return 0; }
