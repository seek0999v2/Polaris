// Release notes and policy pages are written in Markdown. This turns the small part of it they use into safe HTML:
// headings, paragraphs, bullets, simple tables, bold, inline code and links. Every character is escaped first; a link only stays a
// link when it points at Polaris's own sites (anything else keeps its text), so notes can never send anyone elsewhere.
import { esc } from '../app.js';

const OWN = /^https:\/\/(fortnite\.)?polaris\.fm(\/|$)/;
function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^)\s]*)\)/g, (m, text, url) => {
      const u = url.replace(/&amp;/g, '&');
      return OWN.test(u) ? `<a href="${esc(u)}">${text}</a>` : text;
    });
}

// levels: the heading tag to use for "##" (and one below it for "###")
export function markdown(md, { h = 3 } = {}) {
  let out = '', list = false, para = [], table = null;
  const flush = () => { if (para.length) { out += `<p>${inline(para.join(' '))}</p>`; para = []; } };
  const cells = (l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const endTable = () => { if (!table) return; const [head, ...rows] = table; out += `<div class="md-table"><table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; table = null; };
  for (const raw of String(md || '').split(/\r?\n/)) {
    const line = raw.trim(), li = /^[-*] (.*)/.exec(line);
    if (line.startsWith('|')) { flush(); if (/^\|[\s:|-]+\|$/.test(line)) continue; (table ||= []).push(line); continue; }
    endTable();
    if (li) { flush(); if (!list) { out += '<ul>'; list = true; } out += `<li>${inline(li[1])}</li>`; continue; }
    if (list && /^\s{2,}\S/.test(raw)) { out = out.replace(/<\/li>$/, ` ${inline(line)}</li>`); continue; }
    if (list) { out += '</ul>'; list = false; }
    const hd = /^(#{1,4}) (.*)/.exec(line);
    if (hd) { flush(); const lvl = Math.min(6, h + Math.max(0, hd[1].length - 2)); out += `<h${lvl}>${inline(hd[2])}</h${lvl}>`; continue; }
    if (!line) { flush(); continue; }
    para.push(line);
  }
  flush(); endTable();
  return out + (list ? '</ul>' : '');
}
