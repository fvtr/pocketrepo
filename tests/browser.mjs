// PLAYWRIGHT=path/to/playwright-core node tests/browser.mjs FILE [chromium|firefox|webkit] [file|http|frame|srcdoc] [folder for pictures]
// Opens a pocketrepo the way people do and says what it finds.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const [file, name = 'chromium', way = 'file', shots] = process.argv.slice(2);
export const server = (file, type) => new Promise(done => {
  const s = http.createServer((q, r) => {
    if (q.url.startsWith('/x.html')) { r.setHeader('content-type', type); r.end(fs.readFileSync(file)); } 
    else { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><iframe id=f sandbox="allow-scripts" src="/x.html" style="width:1200px;height:760px"></iframe>'); }
  }).listen(0, '127.0.0.1', () => done(s));
});
const b = await pw[name].launch({ args: name === 'chromium' ? ['--mute-audio'] : [] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: process.env.DARK ? 'dark' : 'light' }), errors = [], loads = [];
p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); p.on('pageerror', e => errors.push(String(e)));
p.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().includes('127.0.0.1')) loads.push(r.url()); });
let s, f = p; const t = Date.now();
if (way === 'file') await p.goto(pathToFileURL(path.resolve(file)).href);
else if (way === 'srcdoc') { await p.setContent('<iframe id=f sandbox="allow-scripts" style="width:1200px;height:760px"></iframe>'); await p.evaluate(b64 => { document.getElementById('f').srcdoc = atob(b64); }, fs.readFileSync(file).toString('base64')); f = await (await p.$('#f')).contentFrame(); }
else { s = await server(file, way === 'http' ? 'text/html; charset=utf-8' : 'text/html'); await p.goto(`http://127.0.0.1:${s.address().port}/${way === 'http' ? 'x.html' : ''}`); if (way === 'frame') f = await (await p.$('#f')).contentFrame(); }
try {
  await f.waitForFunction(() => document.documentElement.dataset.ready, null, { timeout: 30000 });
  const ms = Date.now() - t, r = await f.evaluate(() => ({ ready: +document.documentElement.dataset.ready, tree: document.querySelectorAll('#side a').length, text: document.querySelector('.pad').innerText.slice(0, 90).replace(/\s+/g, ' '), origin: self.origin, set: document.characterSet }));
  console.log(name, way, ms + ' ms', JSON.stringify(r));
} catch (e) { console.log(name, way, 'FAILED', String(e).split('\n')[0], await f.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => '')); process.exitCode = 1; }
// from a server the file has to be saved first: the command on top must not be copied alone, it leads to both lines
if (way === 'http' && !process.exitCode) {
  await p.locator('#strip button').first().click(); const lines = await p.locator('.sheet pre').allInnerTexts();
  if (!lines[0]?.startsWith('curl -o ') || !lines[0].endsWith(p.url().split('#')[0]) || !lines[1]?.startsWith('git clone ')) { console.log(name, way, 'FAILED', 'the lines to save and clone it:', lines); process.exitCode = 1; }
}
if (shots) await p.screenshot({ path: path.join(shots, `${name}-${way}.png`) });
if (errors.length) console.log('  errors:', errors.slice(0, 5)); if (loads.length) console.log('  loaded from elsewhere:', loads);
await b.close(); s && s.close();
