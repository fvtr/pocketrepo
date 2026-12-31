/* What html does to bytes, undone. The text behind the plaintext tag begins with
   blocks of 5 + 32768 characters: how many there are, then one symbol for every
   line feed that follows (0 LF, 1 CR, 2 CR LF), three to a letter. */
function restoreText(texts) {
  'use strict';
  const EOL = 32773, back = new Uint8Array(65536).fill(63);
  for (let i = 0; i < 256; i++) back[i] = i;
  const w = new TextDecoder('latin1');
  for (let i = 128; i < 160; i++) back[w.decode(new Uint8Array([i])).charCodeAt(0)] = i;
  back[0xfffd] = 0;
  let head = '', k = 0;
  while (head.length < 17 && k < texts.length) head += texts[k++];
  const count = parseInt(head.slice(5, 13), 16), skip = count * EOL;
  if (!count) throw Error('this is not the whole file');
  while (head.length < skip && k < texts.length) head += texts[k++];
  let table = '';
  for (let i = 0; i < count; i++) table += head.slice(i * EOL + 5, (i + 1) * EOL);
  const abc = new Uint8Array(128);
  for (let i = 0; i < 64; i++) abc['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.charCodeAt(i)] = i;
  const rest = [head.slice(skip), ...texts.slice(k)];
  let n = 0; for (const t of rest) n += t.length;
  let out = new Uint8Array(n + 1024), o = 0, e = 0;
  for (const t of rest) {
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (c !== 10) { out[o++] = back[c]; continue; }
      const s = abc[table.charCodeAt(12 + (e / 3 | 0))] >> 2 * (e % 3) & 3; e++;
      if (s === 2) {
        if (o + 2 + (n - o) + 1024 > out.length) { const b = new Uint8Array(out.length + 65536); b.set(out); out = b; }
        out[o++] = 13; out[o++] = 10;
      } else out[o++] = s ? 13 : 10;
    }
  }
  return out.subarray(0, o);
}
function restoreBytes(b) {
  'use strict';
  const tag = '<plain' + 'text hidden>', first = 60;
  for (let i = b.indexOf(first); i >= 0; i = b.indexOf(first, i + 1)) {
    let j = 0; while (j < tag.length && b[i + j] === tag.charCodeAt(j)) j++;
    if (j < tag.length) continue;
    const at = i + j; let n = 0;
    for (let k = 5; k < 13; k++) n = n * 16 + parseInt(String.fromCharCode(b[at + k]), 16);
    return b.slice(at + n * 32773);
  }
  throw Error('this is not a pocketrepo');
}
/*@@*/

/* Markdown to html, the parts people use. What comes out is not trusted: the
   page takes it apart and builds only the elements it knows (see `clean`). */
function Text(esc) {
  'use strict';
  const slug = s => s.toLowerCase().replace(/<[^>]*>/g, '').replace(/&\w+;/g, '').replace(/[^\w\- \u0080-\uffff]/g, '').trim().replace(/ /g, '-');
  function md(src) {
    const refs = {}, used = {};
    const lines = src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n').filter(l => {
      const m = /^ {0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?(?:\s+["'(](.*)["')])?\s*$/.exec(l); if (m) refs[m[1].toLowerCase()] = m[2]; return !m;
    });
    const inline = s => {
      const kept = [], keep = h => '\u0001' + (kept.push(h) - 1) + '\u0002';
      s = s.replace(/[\u0001\u0002]/g, '')
        .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, t, c) => keep('<code>' + esc(c.replace(/\n/g, ' ').replace(/^ (.*[^ ].*) $/, '$1')) + '</code>'))
        .replace(/\\([!-\/:-@[-`{-~])/g, (_, c) => keep(esc(c)))
        .replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/g, (_, u) => keep('<a href="' + esc(u) + '">' + esc(u.replace(/^mailto:/, '')) + '</a>'))
        .replace(/<\/?[a-zA-Z][^<>]*>|\x3c!--[\s\S]*?-->/g, t => keep(t))
        .replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
      const url = u => esc(u.replace(/&amp;/g, '&').replace(/^<|>$/g, ''));
      const img = /!\[([^\]]*)\]\(\s*([^\s)]+)(?:\s+&quot;[^)]*&quot;)?\s*\)/g, link = /\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*((?:[^\s()]|\([^\s()]*\))*)(?:\s+(?:&quot;|')[^)]*(?:&quot;|'))?\s*\)/g;
      s = s.replace(img, (_, a, u) => keep('<img alt="' + a + '" src="' + url(u) + '">'))
        .replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, (t, a, r) => { const u = refs[(r || a).toLowerCase()]; return u ? keep('<img alt="' + a + '" src="' + url(u) + '">') : t; })
        .replace(link, (_, t, u) => keep('<a href="' + url(u) + '">') + t + keep('</a>'))
        .replace(/\[((?:[^\[\]]|\[[^\]]*\])+)\]\[([^\]]*)\]/g, (t, a, r) => { const u = refs[(r || a).toLowerCase()]; return u ? keep('<a href="' + url(u) + '">') + a + keep('</a>') : t; })
        .replace(/\[([^\[\]]+)\](?![\[(])/g, (t, a) => { const u = refs[a.toLowerCase()]; return u ? keep('<a href="' + url(u) + '">') + a + keep('</a>') : t; })
        .replace(/(^|[\s(])(https?:\/\/[^\s<>\u0001]*[^\s<>\u0001.,:;!?)'"])/g, (_, p, u) => p + keep('<a href="' + url(u) + '">' + u + '</a>'))
        .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
        .replace(/\*(?=[^\s*])([^*]*?[^\s*])\*/g, '<em>$1</em>').replace(/(^|[^\w\u0002])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>')
        .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>').replace(/(?: {2,}|\\)\n/g, '<br>\n');
      for (let i = 0; i < 4 && s.includes('\u0001'); i++) s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]);
      return s;
    };
    const ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/, HR = /^ {0,3}([-*_])(?: *\1){2,} *$/, FENCE = /^( {0,3})(`{3,}|~{3,}) *([^\s`]*)/;
    function blocks(ls, tight, deep) {
      let out = '', i = 0; if (deep > 12) return esc(ls.join('\n'));
      while (i < ls.length) {
        const l = ls[i]; let m;
        if (!l.trim()) { i++; continue; }
        if ((m = FENCE.exec(l))) {
          const body = [], ind = m[1].length; i++;
          while (i < ls.length && !(ls[i].trim().startsWith(m[2]) && !ls[i].trim().slice(m[2].length).replace(new RegExp('\\' + m[2][0], 'g'), '').trim())) body.push(ls[i++].replace(new RegExp('^ {0,' + ind + '}'), ''));
          i++; out += '<pre data-lang="' + esc(m[3]) + '"><code>' + esc(body.join('\n')) + '</code></pre>\n'; continue;
        }
        if ((m = /^ {0,3}(#{1,6})(?: +(.*?))?(?: +#+)? *$/.exec(l))) { out += head(m[1].length, m[2] || ''); i++; continue; }
        if (HR.test(l)) { out += '<hr>\n'; i++; continue; }
        if (/^ {0,3}>/.test(l)) { const q = []; while (i < ls.length && ls[i].trim() && (/^ {0,3}>/.test(ls[i]) || q.length)) q.push(ls[i++].replace(/^ {0,3}> ?/, '')); out += '<blockquote>' + blocks(q, false, deep + 1) + '</blockquote>\n'; continue; }
        if (/^ {4}/.test(l)) { const c = []; while (i < ls.length && (/^ {4}/.test(ls[i]) || !ls[i].trim())) c.push(ls[i++].slice(4)); out += '<pre><code>' + esc(c.join('\n').replace(/\n+$/, '')) + '</code></pre>\n'; continue; }
        if ((m = ITEM.exec(l))) {
          const sorted = /\d/.test(m[2]), mark = m[2].slice(-1), items = []; let loose = false;
          while (i < ls.length && (m = ITEM.exec(ls[i])) && m[2].slice(-1) === mark && !HR.test(ls[i])) {
            const w = m[1].length + m[2].length + Math.min(Math.max(m[3].length, 1), 4), it = [m[4]]; i++;
            while (i < ls.length) {
              if (!ls[i].trim()) { let j = i; while (j < ls.length && !ls[j].trim()) j++; if (j < ls.length && /^ */.exec(ls[j])[0].length >= w) { loose = true; it.push(''); i = j; continue; } break; }
              const ind = /^ */.exec(ls[i])[0].length;
              if (ind >= w) it.push(ls[i].slice(w)); else if (ITEM.test(ls[i]) && ind > m[1].length) it.push(ls[i].trim()); else if (ITEM.test(ls[i]) || FENCE.test(ls[i]) || /^ {0,3}(#|>)/.test(ls[i]) || !ls[i - 1].trim()) break; else it.push(ls[i].trim());
              i++;
            }
            items.push(it); let j = i; while (j < ls.length && !ls[j].trim()) j++;
            if (j > i && j < ls.length && ITEM.test(ls[j])) { loose = true; i = j; }
          }
          out += (sorted ? '<ol' + (parseInt(l.trim(), 10) !== 1 ? ' start="' + parseInt(l.trim(), 10) + '"' : '') + '>' : '<ul>') + items.map(it => {
            const t = /^\[([ xX])\] /.exec(it[0]); if (t) it[0] = (t[1] === ' ' ? '\u2610 ' : '\u2611 ') + it[0].slice(4);
            return '<li>' + blocks(it, !loose, deep + 1) + '</li>\n';
          }).join('') + (sorted ? '</ol>\n' : '</ul>\n'); continue;
        }
        if (/^ {0,3}<(?:\/?[a-zA-Z][\w-]*(?=[\s\/>])|!--)/.test(l)) {
          const h = []; const note = /^ {0,3}\x3c!--/.test(l);
          while (i < ls.length && (ls[i].trim() || (note && !h.join('').includes('-->')))) h.push(ls[i++]); out += h.join('\n') + '\n'; continue;
        }
        if (l.includes('|') && i + 1 < ls.length && /^ {0,3}\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/.test(ls[i + 1]) && ls[i + 1].includes('-')) {
          const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
          const al = cells(ls[i + 1]).map(c => /^:.*:$/.test(c) ? 'center' : /:$/.test(c) ? 'right' : ''), row = (r, t) => '<tr>' + al.map((a, k) => '<' + t + (a ? ' align="' + a + '"' : '') + '>' + inline(cells(r)[k] || '') + '</' + t + '>').join('') + '</tr>';
          out += '<table><thead>' + row(l, 'th') + '</thead><tbody>'; i += 2;
          while (i < ls.length && ls[i].trim() && ls[i].includes('|')) out += row(ls[i++], 'td');
          out += '</tbody></table>\n'; continue;
        }
        const p = [];
        while (i < ls.length && ls[i].trim() && !FENCE.test(ls[i]) && !/^ {0,3}(#{1,6} |>)/.test(ls[i]) && !(p.length && HR.test(ls[i]) && !/^ {0,3}-+ *$/.test(ls[i])) && !(p.length && /^ {0,3}(?:[-*+]|1[.)]) +\S/.test(ls[i]))) {
          if (p.length && (m = /^ {0,3}(=+|-+) *$/.exec(ls[i]))) break; p.push(ls[i++].replace(/^ +/, ''));
        }
        if (!p.length) p.push(ls[i++].trim());
        if (i < ls.length && (m = /^ {0,3}(=+|-{2,}) *$/.exec(ls[i])) && p.length) { out += head(m[1][0] === '=' ? 1 : 2, p.join('\n')); i++; continue; }
        const t = inline(p.join('\n')); out += tight ? t + '\n' : '<p>' + t + '</p>\n';
      }
      return out;
    }
    function head(n, t) { const h = inline(t); let id = slug(h); if (used[id] !== undefined) id += '-' + ++used[id]; else used[id] = 0; return '<h' + n + ' id="' + esc(id) + '">' + h + '</h' + n + '>\n'; }
    return blocks(lines, false, 0);
  }
  return { md };
}
/*@@*/
