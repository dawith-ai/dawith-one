// Small, safe text formatting: the text is escaped first, so only the tags written here can appear.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
export function rich(text) {
  const out = []; let mode = ''; const L = String(text ?? '').split(/\r?\n/), close = () => { if (mode) out.push({ ul: '</ul>', ol: '</ol>', table: '</tbody></table>', p: '</p>' }[mode]); mode = ''; }, open = m => { if (mode !== m) { close(); out.push({ ul: '<ul>', ol: '<ol>', table: '<table><tbody>', p: '<p>' }[m]); mode = m; return true; } return false; };
  for (const l of L) {
    let x; if (!l.trim()) close(); else if (x = l.match(/^(#{1,3})\s+(.+)/)) { close(); out.push(`<h${x[1].length + 2}>${inline(x[2])}</h${x[1].length + 2}>`); }
    else if (/^-{3,}$/.test(l.trim())) { close(); out.push('<hr>'); } else if (x = l.match(/^\s*[-•]\s+(.+)/)) { open('ul'); out.push(`<li>${inline(x[1])}</li>`); } else if (x = l.match(/^\s*\d+[.)]\s+(.+)/)) { open('ol'); out.push(`<li>${inline(x[1])}</li>`); }
    else if (/^\s*\|.*\|\s*$/.test(l)) { const c = l.trim().slice(1, -1).split('|').map(z => z.trim()); if (c.every(z => /^:?-+:?$/.test(z))) continue; const first = open('table'); out.push(`<tr>${c.map(z => first ? `<th>${inline(z)}</th>` : `<td>${inline(z)}</td>`).join('')}</tr>`); }
    else { const first = open('p'); out.push((first ? '' : '<br>') + inline(l)); }
  } close(); return `<div class="rich">${out.join('')}</div>`;
}
