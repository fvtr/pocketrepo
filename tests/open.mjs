// Opens a pocketrepo in node: the same steps the page takes, on both of its ways in.
import fs from 'node:fs';
import vm from 'node:vm';
const here = new URL('../page/', import.meta.url);
export const load = f => fs.readFileSync(new URL(f, here), 'utf8');
export function page(files = ['core.js', 'lang.js', 'text.js'], names = 'Core, Lang, Text, restoreText, restoreBytes') {
  return vm.runInThisContext(`(function(){${files.map(load).join('\n')}\nreturn {${names}}})()`);
}
// what an html parser makes of the bytes
export function asBrowser(buf) {
  let s = new TextDecoder('windows-1252').decode(buf);
  s = s.replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd');
  const i = s.indexOf('<plaintext hidden>');
  return s.slice(i + 18);
}
export function open(file, way = 'bytes') {
  const p = page(), buf = fs.readFileSync(file);
  const region = way === 'text' ? p.restoreText([asBrowser(buf)]) : p.restoreBytes(new Uint8Array(buf));
  const core = p.Core(); core.open(region);
  return Object.assign(core, { Lang: p.Lang, Text: p.Text, region });
}
