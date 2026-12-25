// Counts per screen, only when the company turned it on: opened, left at once, same button hit again and again, errors.
// Sums go to the company's own server. Nothing typed and nobody's name is in them.
import { S, api } from './ui.js';
let N = {}, at = '', since = 0, hits = [];
const on = () => S.me && S.policy.system?.uxCount;
export function count(k) { if (on() && at) { const o = N[at] ??= {}; o[k] = (o[k] || 0) + 1; } }
export function screen(name) { if (name === at) return; if (at && Date.now() - since < 5000) count('back'); at = name; since = Date.now(); count('open'); if (matchMedia('(max-width:760px)').matches) count('phone'); }
const flush = () => { if (!on() || !Object.keys(N).length) return; const screens = N; N = {}; api('ux', { screens }).catch(() => {}); };
addEventListener('ux', e => count(e.detail)); setInterval(flush, 3e5); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
document.addEventListener('click', e => { const b = e.target.closest('button,a'); if (!b) return; const t = Date.now(); hits = [...hits.filter(h => h.b === b && t - h.t < 1500), { b, t }]; if (hits.length === 4) count('rage'); }, true);
