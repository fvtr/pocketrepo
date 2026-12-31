// node tests/installed.mjs FILE BROWSER OUT [PATH]   opens FILE from the disk in an installed Chrome or Edge, hidden,
// with an empty profile of its own, walks through it and takes pictures. Needs nothing but node.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [file, browser, out, known] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketrepo-profile-'));
const p = spawn(browser, ['--headless=new', '--mute-audio', '--no-first-run', '--window-size=1400,900', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore', windowsHide: true });
let bad = 0;
try {
  const portFile = path.join(profile, 'DevToolsActivePort'); for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) await sleep(50); await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const about = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const wait = new Map(), said = [], asked = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)(m); wait.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') said.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Network.requestWillBeSent' && !/^(blob|data):/.test(m.params.request.url)) asked.push(m.params.request.url); };
  const send = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async x => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value;
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  const until = async (x, what) => { const t = performance.now(); while (performance.now() - t < 30000) { if (await js(x)) return Math.round(performance.now() - t); await sleep(20); } bad++; return `NOT WITHIN 30 s: ${what}`; };
  const shot = async name => fs.writeFileSync(path.join(out, name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  const url = pathToFileURL(file).href; console.log(about.Browser, `${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${url.slice(0, 8)}`);
  await send('Page.navigate', { url });
  console.log('open, ms:', await until(`!!document.querySelector('#side a') && !/opening the repository/.test(document.body.innerText)`, 'open')); await sleep(300); await shot('1-open');
  const first = known ? '#/HEAD/' + known : await js(`(()=>{const a=[...document.querySelectorAll('a')].map(a=>a.getAttribute('href')).filter(h=>/^#\\/[^/]+\\/[^?]+\\.(rs|c|js|cpp|md|toml)$/.test(h||''));return a[0]})()`); console.log('a file:', first);
  for (const [name, view, want] of [['2-blame', '?blame', 'blame'], ['3-history', '?log', 'log']]) if (first) { await js(`location.hash=${JSON.stringify(first + view)}`); await sleep(150); console.log(name, 'ms:', await until(`!/\\bworking|opening the repository/.test(document.body.innerText)&&document.querySelectorAll('#main *').length>30`, want)); await sleep(1500); await shot(name); }
  console.log('errors:', said.length ? said : 'none', ' requests besides the file:', asked.filter(u => u.split('#')[0] !== url).length ? asked : 'none');
  if (said.length) bad++;
  await send('Browser.close');
} finally { p.kill(); await sleep(400); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
process.exitCode = bad ? 1 : 0;
