// node tests/round-trip.mjs REPO...   writes each into a file, clones the file, compares every object and ref.
// Without a repository it makes the odd ones itself: see `odd`.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
const bin = fileURLToPath(new URL('../target/release/pocketrepo', import.meta.url)) + (process.platform === 'win32' ? '.exe' : '');
const main = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const tmp = main ? fs.mkdtempSync(path.join(os.tmpdir(), 'pocketrepo-rt-')) : '', keep = process.env.KEEP;
const git = (d, ...a) => execFileSync('git', ['-C', d, ...a], { maxBuffer: 1 << 30, encoding: 'latin1', stdio: ['ignore', 'pipe', 'pipe'] });
const closed = (d, mode) => { const o = path.join(d, '.git', 'objects'); for (const f of ['', 'pack']) fs.chmodSync(path.join(o, f), mode); };
// git can't move a file from one drive to another. OTHER names a folder on a second one, Linux has one in memory
function elsewhere() {
  const dir = process.env.OTHER || (process.platform === 'linux' ? '/dev/shm' : ''); if (!dir || fs.statSync(dir).dev === fs.statSync(os.tmpdir()).dev) return null;
  const d = fs.mkdtempSync(path.join(dir, 'another-drive-')), g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=Z', '-c', 'user.email=z@example.org', ...a]);
  g('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(d, 'a.txt'), 'hello\n'); g('add', '.'); g('commit', '-qm', 'one'); return d;
}
export function odd(root, only) {
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Zo\u00eb <b>', GIT_AUTHOR_EMAIL: 'z@example.org', GIT_COMMITTER_NAME: 'Zo\u00eb', GIT_COMMITTER_EMAIL: 'z@example.org', GIT_AUTHOR_DATE: '1700000000 +0130', GIT_COMMITTER_DATE: '1700000000 +0130' };
  const make = (name, f, ...init) => { if (only && name !== only) return ''; const d = path.join(root, name); fs.mkdirSync(d, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main', ...init, d]); const g = (a, input) => execFileSync('git', ['-C', d, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'core.protectNTFS=false', ...a], { env, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim(); f(d, g, (p, s) => { fs.mkdirSync(path.dirname(path.join(d, p)), { recursive: true }); fs.writeFileSync(path.join(d, p), s); }); return d; };
  // files whose names a disk may refuse go in through the index
  const put = (g, p, s, mode = '100644') => g(['update-index', '--add', '--cacheinfo', `${mode},${g(['hash-object', '-w', '--stdin'], s)},${p}`]);
  // git on Windows takes no names that Windows couldn't store
  const maybe = (...a) => { try { put(...a); } catch (e) { if (process.platform !== 'win32') throw e; console.log('git on Windows refuses the name', JSON.stringify(a[1])); } };
  // a loose ref is a file, so names no disk there can hold go into packed-refs by hand
  const ref = (g, n) => { const f = path.join(g(['rev-parse', '--absolute-git-dir']), 'packed-refs'); fs.appendFileSync(f, `${g(['rev-parse', 'HEAD'])} ${n}\n`); };
  return [
    make('empty', () => {}),
    make('one-commit', (d, g, w) => { w('a.txt', 'hello\n'); g(['add', '.']); g(['commit', '-qm', 'one']); }),
    make('line-ends', (d, g, w) => { w('crlf.txt', 'a\r\nb\r\n'); w('cr.txt', '\r\r\r\n\n\r'.repeat(5000)); w('nul.bin', Buffer.from(Array.from({ length: 70000 }, (_, i) => [13, 10, 0, 255, 13, 13, 10][i % 7]))); w('none', 'no line end'); g(['add', '.']); g(['commit', '-qm', 'line ends']); w('crlf.txt', 'a\nb\n'); g(['add', '.']); g(['commit', '-qm', 'to LF']); }),
    make('names', (d, g) => { for (const n of ['\u00fcber/stra\u00dfe.md', '\u65e5\u672c\u8a9e/\u6587.txt', '\ud83d\udd14.txt', 'with space/a b.txt', 'percent%20#?.txt', 'a:12', 'quote".txt']) maybe(g, n, n + '\n'); put(g, 'link', '\u00fcber/stra\u00dfe.md', '120000'); g(['update-index', '--add', '--cacheinfo', '160000,1234567890123456789012345678901234567890,module']); put(g, '.gitmodules', '[submodule "module"]\n\tpath = module\n\turl = ../module\n'); g(['commit', '-qm', 'names \ud83d\udd14']); }),
    make('hostile', (d, g) => {
      const x = 'window.HIT=1'; const bad = `<img src=x onerror=${x}>`;
      maybe(g, `<img src=x onerror=${x}>.txt`, `</script><script>${x}</script></plaintext><!--\n--><b>\n`); maybe(g, '</script><script>alert(1)<', 'x\n'); maybe(g, '\u202egnp.exe', 'turned \u202eover\n'); maybe(g, '\u001b[31mred', 'ansi \u001b[31m\n');
      put(g, 'evil.svg', `<svg xmlns="http://www.w3.org/2000/svg" onload="${x}"><script>${x}</script><foreignObject><img src="x" onerror="${x}"/></foreignObject></svg>`); put(g, 'evil.html', `<script>${x}</script>`);
      put(g, 'README.md', `# hi ${bad}\n\n<script>${x}</script>\n\n<svg onload=${x}></svg>\n\n[a](javascript:${x}) [b]( java\tscript:${x}) <a href="jav&#x09;ascript:${x}">c</a> <a href=" javascript:${x}" onclick="${x}">d</a>\n\n![i](evil.svg) ![o](https://example.org/x.png)\n\n<iframe srcdoc="<script>parent.${x}</script>"></iframe><details open ontoggle="${x}">x</details>\n\n<form id=app><input name=x></form><img name=body src=x><a id=main>q</a>\n\n<math><mtext><table><mglyph><style><img src onerror=${x}></style>\n\n\`\`\`"><img src=x onerror=${x}>\n<b>\n\`\`\`\n`);
      g(['commit', '-qm', `</script><script>${x}</script> ${bad} \u202eover`, '-m', `body </plaintext> --> ${bad} \u001b[31mred\u001b[0m`]);
      ref(g, 'refs/heads/<script>HIT=1</script>'); ref(g, 'refs/heads/--><script>HIT=1</script>'); ref(g, 'refs/tags/<img/src=x/onerror=HIT=1>');
    }),
    make('many-refs', (d, g) => { put(g, 'a', 'a\n'); g(['commit', '-qm', 'one']); const id = g(['rev-parse', 'HEAD']); g(['update-ref', '--stdin'], Array.from({ length: 5000 }, (_, i) => `create refs/${i % 2 ? 'tags/v' : 'heads/topic/'}${i} ${id}\n`).join('')); g(['tag', '-am', 'annotated', 'noted']); g(['tag', 'of-a-blob', 'HEAD:a']); }),
    make('sha256', (d, g, w) => { w('a.txt', 'hello\r\n'); g(['add', '.']); g(['commit', '-qm', 'one']); w('a.txt', 'hello\nyou\n'); g(['commit', '-qam', 'two']); }, '--object-format=sha256'),
    // the sign between two entries of a list of folders, in the name of one
    make(process.platform === 'win32' ? 'semi;colon' : 'co:lon "q"', (d, g, w) => { w('a.txt', 'hello\n'); g(['add', '.']); g(['commit', '-qm', 'one']); }),
    // some people tell git to write several small packs
    make('small-packs', (d, g, w) => { let x = 7; for (let i = 0; i < 5; i++) w(`${i}.bin`, Buffer.from(Array.from({ length: 600000 }, () => (x = (x * 48271) % 2147483647) & 255))); g(['add', '.']); g(['commit', '-qm', 'one']); g(['config', 'pack.packSizeLimit', '1m']); }),
    // git may not write a single file into this one
    ...process.platform === 'win32' || process.getuid() === 0 ? [] : [make('read-only', (d, g, w) => { w('a.txt', 'hello\n'); g(['add', '.']); g(['commit', '-qm', 'one']); closed(d, 0o555); })],
  ].filter(Boolean);
}
if (main) {
  let repos = process.argv.slice(2), bad = 0; const other = repos.length ? null : elsewhere(); if (!repos.length) repos = odd(path.join(tmp, 'odd')); if (other) repos.push(other);
  for (const r of repos) {
    const name = path.basename(r).replace(/\.git$/, ''), file = path.join(tmp, name + '.html'), t = Date.now();
    const w = spawnSync(bin, [r, '--all', '--anyway', '-o', file], { encoding: 'utf8' }); if (w.status) { console.log(name, 'NOT WRITTEN', w.stderr); bad++; if (name === 'read-only') closed(r, 0o755); continue; }
    const ms = Date.now() - t, left = (w.stdout.match(/^left out/gm) || []).length;
    const refs = d => git(d, 'for-each-ref', '--format=%(objectname) %(refname)').split('\n').filter(l => l && !l.endsWith(' refs/stash'));
    const objects = d => new Set(refs(d).length ? git(d, 'rev-list', '--objects', '--no-object-names', '--all').trim().split('\n') : []);
    const c = path.join(tmp, name + '-mirror'), n = path.join(tmp, name + '-clone'); let e = [];
    const m = spawnSync('git', ['clone', '-q', '--mirror', file, c], { encoding: 'utf8' }); if (m.status) e.push('mirror clone: ' + m.stderr.trim());
    const p = spawnSync('git', ['clone', '-q', '--no-checkout', file, n], { encoding: 'utf8' }); if (p.status) e.push('clone: ' + p.stderr.trim());
    if (!e.length) {
      const a = refs(r), b = new Set(refs(c)), miss = a.filter(x => !b.has(x)); if (miss.length !== left || b.size + left !== a.length) e.push(`${miss.length} refs differ`);
      const x = objects(r), y = objects(c); let k = 0; for (const o of x) if (!y.has(o)) k++; if (k || x.size !== y.size) e.push(`${k} objects missing`);
      const f = spawnSync('git', ['-C', c, 'fsck', '--full', '--no-dangling'], { encoding: 'utf8' }), g = spawnSync('git', ['-C', r, 'fsck', '--full', '--no-dangling'], { encoding: 'utf8' });
      if (f.status !== g.status) e.push('fsck: ' + (f.stdout + f.stderr).trim().slice(0, 200));
      const h = d => spawnSync('git', ['-C', d, 'symbolic-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim(); const head = h(r) === h(n);
      console.log(e.length ? 'DIFFERS' : 'equal  ', name.padEnd(14), `${x.size} objects, ${a.length} refs${left ? ` (${left} left out, said so)` : ''}, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB, ${ms} ms${head ? '' : `, HEAD ${h(r)} became ${h(n)}`}`, e.join('; '));
    } else console.log('DIFFERS', name, e.join('; '));
    if (e.length) bad++; if (name === 'read-only') closed(r, 0o755);
    if (!keep) for (const x of [c, n, file]) fs.rmSync(x, { recursive: true, force: true });
  }
  if (other) fs.rmSync(other, { recursive: true, force: true });
  if (keep) console.log('kept in', tmp); else fs.rmSync(tmp, { recursive: true, force: true });
  process.exitCode = bad ? 1 : 0;
}
