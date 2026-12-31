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
function Text() { return {}; }
