// PLAYWRIGHT=... node tests/hostile.mjs   nothing that is in a repository may run in the page
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
import { odd } from './round-trip.mjs';
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketrepo-h-')), repo = odd(tmp).find(d => d.endsWith('hostile')), file = path.join(tmp, 'h.html');
console.log(execFileSync(fileURLToPath(new URL('../target/release/pocketrepo', import.meta.url)), [repo, '--name', '</title><script>window.HIT=1</script>', '-o', file], { encoding: 'utf8' }));
for (const name of (process.argv[2] || 'chromium firefox webkit').split(' ')) {
  const b = await pw[name].launch({ args: name === 'chromium' ? ['--mute-audio'] : [] }), p = await b.newPage({ viewport: { width: 1200, height: 900 } }); let dialogs = 0, out = 0, views = 0, frames = 0;
  p.on('dialog', d => { dialogs++; d.dismiss(); }); p.on('request', r => { if (/^https?:/.test(r.url())) out++; });
  await p.goto(pathToFileURL(file).href); await p.waitForFunction(() => document.documentElement.dataset.ready);
  const links = await p.evaluate(() => [...document.querySelectorAll('#side a')].map(a => a.getAttribute('href')));
  const go = async h => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(160); views++; frames += p.frames().length - 1;
    for (const a of await p.$$eval('.pad a', l => l.map(a => a.getAttribute('href') || ''))) if (!/^(#|https?:|mailto:|$)/.test(a)) throw Error('a link that is not a link: ' + a); };
  for (const l of links) for (const v of ['', '?source', '?blame', '?log']) await go(l + v);
  for (const h of ['#/HEAD?commit', '#/HEAD?log', '#/HEAD?find=script', '#/HEAD?find=img', '#/%3Cscript%3EHIT%3D1%3C%2Fscript%3E', '#/nope%3Cimg%20src%3Dx%20onerror%3DHIT%3D1%3E', '#/HEAD?commit&parent=9']) await go(h);
  await go('#/'); if (!(await p.innerText('.md h1')).startsWith('hi')) throw Error('the readme is gone');
  await p.keyboard.press('Escape'); await go('#/HEAD?commit'); await p.keyboard.press('r'); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.keyboard.press('t'); await p.waitForTimeout(200);
  // and if one got through: does the page still refuse to run it?
  const wall = await p.evaluate(async () => { const d = document.createElement('div'); d.innerHTML = '<img src=x onerror="window.WALL=1">'; document.body.append(d); const s = document.createElement('script'); s.textContent = 'window.WALL=2'; document.body.append(s); await new Promise(f => setTimeout(f, 300)); return window.WALL || 0; });
  const hit = await p.evaluate(() => window.HIT || 0); const ok = !hit && !dialogs && !out && !frames && !wall;
  console.log(ok ? 'safe  ' : 'BROKEN', name, `${views} views, ran ${hit}, dialogs ${dialogs}, requests ${out}, frames ${frames}, second wall ${wall ? 'has a hole' : 'holds'}`); if (!ok) process.exitCode = 1;
  if (process.env.SHOT) { await p.keyboard.press('Escape'); await go('#/'); await p.screenshot({ path: process.env.SHOT }); }
  await b.close();
}
fs.rmSync(tmp, { recursive: true, force: true });
