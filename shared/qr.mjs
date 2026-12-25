// QR code generator: byte mode, error correction level M, versions 1-10 (up to 213 bytes).
const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5], ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]], TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
function rs(data, n) {
  const g = Array(n).fill(0); g[n - 1] = 1; let root = 1;
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { g[j] = mul(g[j], root); if (j + 1 < n) g[j] ^= g[j + 1]; } root = mul(root, 2); }
  const r = Array(n).fill(0); for (const b of data) { const f = b ^ r.shift(); r.push(0); g.forEach((c, i) => r[i] ^= mul(c, f)); } return r;
}
const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
export function qr(text) {
  const B = [...new TextEncoder().encode(text)]; let v = 1; while (v <= 10 && 4 + (v < 10 ? 8 : 16) + B.length * 8 > (TOTAL[v] - ECC[v] * BLOCKS[v]) * 8) v++; if (v > 10) throw new Error('QR에 넣기에 너무 긴 내용입니다');
  const cap = TOTAL[v] - ECC[v] * BLOCKS[v], bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); }; put(4, 4); put(B.length, v < 10 ? 8 : 16); B.forEach(b => put(b, 8)); put(0, Math.min(4, cap * 8 - bits.length)); put(0, (8 - bits.length % 8) % 8);
  const D = []; for (let i = 0; i < bits.length; i += 8) D.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let p = 0xec; D.length < cap; p ^= 0xec ^ 0x11) D.push(p);
  const nb = BLOCKS[v], short = nb - TOTAL[v] % nb, len = Math.floor(TOTAL[v] / nb) - ECC[v], P = []; for (let i = 0, k = 0; i < nb; i++) { const d = D.slice(k, k += len + (i < short ? 0 : 1)); P.push([d, rs(d, ECC[v])]); }
  const out = []; for (let i = 0; i <= len; i++) for (const [d] of P) if (i < d.length) out.push(d[i]); for (let i = 0; i < ECC[v]; i++) for (const [, e] of P) out.push(e[i]);
  const n = v * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(0)), fn = Array.from({ length: n }, () => Array(n).fill(false)), set = (x, y, d) => { m[y][x] = +!!d; fn[y][x] = true; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy; if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4); }
  const A = ALIGN[v], L = A.length - 1; A.forEach((x, i) => A.forEach((y, j) => { if (i === 0 && j === 0 || i === 0 && j === L || i === L && j === 0) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = k => { let r = k; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); const b = (k << 10 | r) ^ 0x5412, g = i => (b >>> i) & 1; for (let i = 0; i <= 5; i++) set(8, i, g(i)); set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, g(i)); for (let i = 0; i < 8; i++) set(n - 1 - i, 8, g(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, g(i)); set(8, n - 8, 1); }; format(0);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = v << 12 | r; for (let i = 0; i < 18; i++) { const a = n - 11 + i % 3, c = Math.floor(i / 3), d = (b >>> i) & 1; set(a, c, d); set(c, a, d); } }
  let i = 0; for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) { const x = right - j, y = (right + 1) & 2 ? k : n - 1 - k; if (!fn[y][x] && i < out.length * 8) { m[y][x] = (out[i >>> 3] >>> (7 - (i & 7))) & 1; i++; } } }
  const flip = k => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fn[y][x] && MASK[k](x, y) === 0) m[y][x] ^= 1; };
  const score = () => { let p = 0, dark = 0; const line = a => { let run = 1; for (let q = 1; q <= n; q++) if (q < n && a[q] === a[q - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } const s = a.join(''); for (const z of ['10111010000', '00001011101']) for (let q = s.indexOf(z); q >= 0; q = s.indexOf(z, q + 1)) p += 40; }; for (let y = 0; y < n; y++) { line(m[y]); line(m.map(r => r[y])); for (let x = 0; x < n; x++) { dark += m[y][x]; if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3; } } return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10; };
  let best = 0, low = Infinity; for (let k = 0; k < 8; k++) { flip(k); format(k); const s = score(); if (s < low) { low = s; best = k; } flip(k); } flip(best); format(best); return m;
}
export const qrSvg = (text, label = 'QR 코드') => { const m = qr(text), n = m.length + 8; return `<svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${m.map((r, y) => r.map((d, x) => d ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join('')}"/></svg>`; };
