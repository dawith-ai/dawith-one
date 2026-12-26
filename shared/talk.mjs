// Chat text: who is called with @ and a little formatting. Everything is escaped before a tag is added.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const ALL = '모두';
// The longest name wins, so "@김수현" does not call 김수. Particles may follow: "@김수현님".
const finder = names => { const N = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length); return rest => N.find(n => rest.startsWith(n)); };
const AT = /(^|[^\p{L}\p{N}@._-])@/gu;
export function called(text, names) { const out = new Set(), find = finder(names); for (const m of String(text || '').matchAll(AT)) { const n = find(text.slice(m.index + m[0].length)); if (n) out.add(n); } return out; }
export function formatter(names = [], me = '') {
  const find = finder([...names, ALL, 'AI']);
  const style = t => esc(t).replace(/(^|[\s(])\*(\S|\S[^*\n]*?\S)\*(?![\w*])/g, '$1<b>$2</b>').replace(/(^|[\s(])~(\S|\S[^~\n]*?\S)~(?![\w~])/g, '$1<s>$2</s>').replace(/(^|[\s(])_(\S|\S[^_\n]*?\S)_(?![\w_])/g, '$1<i>$2</i>');
  // Names are swapped for a private mark first so that styling cannot cut through them.
  const words = t => { const got = []; let out = '', at = 0; for (const m of t.matchAll(AT)) { const from = m.index + m[1].length, n = from >= at && find(t.slice(from + 1)); if (!n) continue; out += t.slice(at, from) + `\uE000${got.push(n) - 1}\uE001`; at = from + 1 + n.length; } return style(out + t.slice(at)).replace(/\uE000(\d+)\uE001/g, (x, i) => got[i] ? `<mark class="${got[i] === me || got[i] === ALL ? 'me' : ''}">@${esc(got[i])}</mark>` : ''); };
  const link = u => { const end = u.match(/[.,!?)\]'"]*$/)[0], v = esc(u.slice(0, u.length - end.length)); return `<a href="${v}" target="_blank" rel="noopener noreferrer">${v}</a>${esc(end)}`; };
  const line = l => l.split(/`([^`\n]+)`/).map((p, i) => i % 2 ? `<code>${esc(p)}</code>` : p.split(/(https?:\/\/[^\s<]+)/).map((q, j) => j % 2 ? link(q) : words(q)).join('')).join('');
  return text => String(text ?? '').replace(/[\uE000\uE001]/g, '').split(/```\n?([\s\S]*?)\n?```\n?/).map((b, i) => i % 2 ? `<pre>${esc(b)}</pre>` : b.split('\n').map(l => /^>\s?\S/.test(l) ? `<blockquote>${line(l.replace(/^>\s?/, ''))}</blockquote>` : line(l)).join('\n').replaceAll('</blockquote>\n', '</blockquote>')).join('');
}
