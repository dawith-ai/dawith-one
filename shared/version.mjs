// package.json carries the same two values; installed copies read them there to learn about a newer version.
export const VERSION = '0.21.0';
export const newer = (a, b) => { const p = v => String(v || '').split('.').map(Number), x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
