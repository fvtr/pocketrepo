// node tests/against-git.mjs REPO [commits] [files] [blames]
// Writes REPO into one file, reads it back with the code of the page and
// compares contents, history, changes and blame with what git says.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { open } from './open.mjs';

const [repo, nc = '300', nf = '100', nb = '30'] = process.argv.slice(2);
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'core.quotePath=false', '-c', 'diff.renameLimit=2000', ...a], { maxBuffer: 1 << 30, encoding: 'latin1', stdio: ['ignore', 'pipe', 'ignore'] });
const u8 = s => Buffer.from(s, 'latin1').toString('utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketrepo-test-'));
const file = path.join(dir, 'x.html');
const bin = fileURLToPath(new URL('../target/release/pocketrepo', import.meta.url));
execFileSync(bin, [repo, '--anyway', '-q', '-o', file], { stdio: ['ignore', 'inherit', 'ignore'] });
let t = performance.now();
const c = open(file), tick = () => {};
const r = { repo: path.basename(repo), size: fs.statSync(file).size, objects: c.meta.objects };
const pick = (l, n) => l.length <= n ? l : Array.from({ length: n }, (_, i) => l[Math.floor(i * l.length / n)]);
const ok = (k, good, what) => { r[k] ||= [0, 0]; r[k][1]++; if (good) r[k][0]++; else if (process.env.V) console.log('  differs:', k, what); };

// the whole history, in git's order
t = performance.now();
const want = git('log', '--format=%H', 'HEAD').trim().split('\n');
t = performance.now();
const got = (await c.log({ rev: 'HEAD', n: 1e9 }, tick)).commits.map(x => x.id);
r.logMs = Math.round(performance.now() - t);
ok('log', want.join() === got.join(), want.findIndex((x, i) => x !== got[i]));

const commits = pick(want, +nc);
for (const id of commits) {
  const [name, mail, time, body] = u8(git('log', '-1', '--format=%an%x00%ae%x00%at%x00%B', '--encoding=UTF-8', id)).split('\0'), k = c.commit(id);
  ok('commit', k.author.name === name.trim() && k.author.mail === mail && k.author.time === +time && k.text.trim() === body.trim(), id);
  // against the first parent, with renames
  const p = c.commit(id).parents[0];
  const o = u8(git('diff-tree', '-r', '-M', '-z', '--numstat', '--no-ext-diff', '--no-textconv', '--root', '--no-commit-id', ...(p ? [p, id] : [id]))).split('\0');
  const g = [];
  for (let i = 0; i < o.length - 1; i++) { const [add, del, f] = o[i].split('\t'); if (f) g.push(`${add} ${del} ${f}`); else { g.push(`${add} ${del} ${o[i + 1]} => ${o[i + 2]}`); i += 2; } }
  const m = (await c.changes({ id }, tick)).list.flatMap(x => {
    const n = x.binary ? '- -' : `${x.add} ${x.del}`;
    return [x.from ? `${n} ${x.from} => ${x.path}` : `${n} ${x.path}`];
  });
  const names = l => l.map(s => s.replace(/^\S+ \S+ /, '')).sort().join('\n');
  ok('changed files', names(g) === names(m), id);
  const gs = new Set(g); let min;
  for (const x of m) {
    ok('line counts', gs.has(x), id + ' ' + x); if (gs.has(x)) continue;
    // git stops looking for the shortest way when that takes long, unless it is told not to
    const path = x.replace(/^\S+ \S+ (.* => )?/, '');
    min ??= u8(git('diff-tree', '-r', '-M', '--minimal', '-z', '--numstat', '--root', '--no-commit-id', ...(p ? [p, id] : [id])));
    ok('of these, same as git --minimal', min.includes(x.split(' ').slice(0, 2).join('\t') + '\t') && min.includes(path), id + ' ' + x);
  }
}
// every file of HEAD
const ls = git('ls-tree', '-r', '-z', 'HEAD').split('\0').filter(Boolean).map(l => { const [a, p] = l.split('\t'), [mode, type, id] = a.split(' '); return { mode, type, id, path: u8(p) }; });
ok('file list', ls.map(x => x.path + x.id + parseInt(x.mode, 8)).join('\n') === c.files('HEAD').map(x => x.path + x.id + x.mode).join('\n'));
const blobs = pick(ls.filter(x => x.type === 'blob'), +nf);
for (const x of blobs) ok('contents', Buffer.compare(execFileSync('git', ['-C', repo, 'cat-file', 'blob', x.id], { maxBuffer: 1 << 30 }), c.raw(x.id)) === 0, x.path);
for (const x of pick(blobs, 20)) {
  const g = git('log', '--format=%H', 'HEAD', '--', ':(literal)' + Buffer.from(x.path).toString()).trim();
  ok('file history', g === (await c.log({ rev: 'HEAD', path: x.path, n: 1e9 }, tick)).commits.map(x => x.id).join('\n'), x.path);
}
// blame, line by line
const texts = blobs.filter(x => { const b = c.raw(x.id); return b.length && b.length < 3e5 && !c.isBinary(b); });
let bms = 0;
for (const x of pick(texts, +nb)) {
  const g = git('blame', '--porcelain', 'HEAD', '--', x.path).split('\n').filter(l => /^[0-9a-f]{40,64} \d+ \d+/.test(l)).map(l => l.split(' ').slice(0, 2).join(' '));
  t = performance.now();
  const m = (await c.blame({ rev: 'HEAD', path: x.path }, tick)).runs.flatMap(w => Array.from({ length: w.n }, (_, i) => `${w.id} ${w.line + i}`));
  bms = Math.max(bms, performance.now() - t);
  r['blamed lines'] ||= [0, 0]; r['blamed lines'][1] += g.length;
  let bad = 0; g.forEach((l, i) => { if (l === m[i]) r['blamed lines'][0]++; else bad++; });
  if (bad && process.env.V) console.log('  blame', x.path, bad, 'of', g.length);
  if (m.length !== g.length) ok('blame length', false, x.path);
}
r.slowestBlameMs = Math.round(bms);
console.log(JSON.stringify(r));
fs.rmSync(dir, { recursive: true });
