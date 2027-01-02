(function () {
  'use strict';
  const doc = document, body = doc.body, root = doc.documentElement;
  /* the head of the bundle was read as text; nobody has to see it */
  for (const n of [...body.childNodes]) if (n.nodeType !== 1) n.remove();
  body.hidden = false;

  /* ---- small things ---- */
  const h = (tag, at, ...kids) => {
    const e = doc.createElement(tag);
    for (const k in at || {}) { const v = at[k]; if (v === undefined || v === null || v === false) continue; if (k === 'on') for (const n in v) e.addEventListener(n, v[n]); else if (k === 'css') for (const n in v) e.style.setProperty(n, v[n]); else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
    e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false)); return e;
  };
  /* names and messages can hold orders to a terminal, or turn the text around */
  const t = s => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, c => c === '\r' ? '' : String.fromCharCode(c === '\x7f' ? 0x2421 : 0x2400 + c.charCodeAt(0))).replace(/[\u202a-\u202e\u2066-\u2069]/g, c => '[U+' + c.charCodeAt(0).toString(16).toUpperCase() + ']');
  const big = n => n.toLocaleString('en');
  const size = n => n < 1000 ? n + ' bytes' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + ' kB' : (n / 1e6).toFixed(1) + ' MB';
  const many = (n, one, more) => big(n) + ' ' + (n === 1 ? one : more || one + 's');
  const ago = s => { const d = Date.now() / 1000 - s; for (const [n, w] of [[31557600, 'year'], [2629800, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) if (d >= n) { const k = Math.floor(d / n); return k + ' ' + w + (k > 1 ? 's' : '') + ' ago'; } return d < -60 ? 'in the future' : 'just now'; };
  const when = p => { const z = p.zone, m = (z[0] === '-' ? -1 : 1) * (+z.slice(1, 3) * 60 + +z.slice(3)), d = new Date((p.time + m * 60) * 1000); return isNaN(d) ? 'no date' : d.toISOString().slice(0, 16).replace('T', ' ') + ' ' + z; };
  const age = (s, p) => h('span', { class: 'age', title: p ? when(p) : new Date(s * 1000).toString() }, ago(s));
  const sid = id => id.slice(0, 8), last = p => p.slice(p.lastIndexOf('/') + 1), up = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
  const phone = matchMedia('(max-width:760px)'), LH = () => phone.matches ? 21 : 20;
  /*@@*/

  /* ---- the frame ---- */
  const fileName = (() => { try { const n = decodeURIComponent(last(location.pathname)); return /\.html?$/i.test(n) && location.protocol !== 'about:' ? n : ''; } catch (e) { return ''; } })();
  const title = doc.title || 'repository', q = s => /^[\w./~-]+$/.test(s) ? s : '"' + s.replace(/"/g, '') + '"';
  /* from a server it has to be saved before git can clone it, so the command alone is no use yet */
  const onWeb = /^https?:$/.test(location.protocol);
  const file = () => fileName || title + '.html', cloneLine = () => 'git clone ' + q(file()) + ' ' + q(title.replace(/[\/\\:*?"<>|]/g, '-'));
  const strip = h('div', { id: 'strip' }), bar = h('i', { id: 'bar' }), nav = h('nav'), revB = h('button', { id: 'rev', title: 'branches and tags', on: { click: () => pickRev() } }, '...');
  const side = h('div', { id: 'side', role: 'navigation', 'aria-label': 'files' }), main = h('div', { id: 'main', tabIndex: -1 }), pad = h('div', { class: 'pad' });
  const pop = h('div', { id: 'pop', role: 'dialog', 'aria-modal': 'true' }), veil = h('div', { id: 'veil', on: { mousedown: e => { if (e.target === veil) close(); } } }, pop);
  const app = h('div', { id: 'app' }, strip,
    h('div', { id: 'top' }, h('button', { id: 'menu', 'aria-label': 'files', on: { click: () => app.classList.toggle('drawer') } }, '\u2630'), h('a', { id: 'name', href: '#/' }, t(title)), revB, nav,
      h('button', { id: 'find', on: { click: () => finder() } }, h('span', {}, 'find a file'), h('kbd', {}, 't')), bar), side, main);
  main.append(pad); body.append(app, veil);
  side.addEventListener('click', e => { if (e.target === side && phone.matches) app.classList.remove('drawer'); });
  doc.addEventListener('mousedown', e => { if (app.classList.contains('drawer') && !side.contains(e.target) && e.target.id !== 'menu') app.classList.remove('drawer'); });
  const setDark = on => root.classList.toggle('dark', on), dark = matchMedia('(prefers-color-scheme:dark)');
  setDark(dark.matches); dark.addEventListener('change', () => setDark(dark.matches));
  pad.append(h('p', { class: 'note' }, 'opening the repository\u2026'));

  /* ---- questions to the worker ---- */
  const open = new Map(); let count = 0, send, busy = 0;
  const got = m => {
    const w = open.get(m.id); if (!w) return;
    if (m.some) { if (w.some) w.some(m.some); return; }
    open.delete(m.id); if (w.show && !--busy) bar.classList.remove('on');
    if (m.error) w.no(Error(m.error)); else w.yes(m.ok);
  };
  function ask(what, given, some, quiet) {
    const id = ++count; let w;
    const p = new Promise((yes, no) => { open.set(id, w = { yes, no, some, show: !quiet }); });
    if (!quiet) { busy++; setTimeout(() => { if (open.has(id)) bar.classList.add('on'); }, 150); }
    send({ id, do: what, with: given }, given && given.region ? [given.region.buffer] : []);
    p.stop = () => { if (open.has(id)) { send({ cancel: id }); got({ id, error: 'cancelled' }); } };
    p.catch(() => {}); return p;
  }
  function start() {
    return new Promise(done => {
      const here = () => { if (send) return; const s = Serve(Core, Lang, Desk, m => got(m)); send = m => { s(m); }; done(); };
      try {
        const src = '"use strict";' + Core + Lang + Desk + Serve + ';const s=Serve(Core,Lang,Desk,(m,t)=>postMessage(m,t||[]));onmessage=e=>s(e.data);postMessage({hello:1});';
        const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        w.onmessage = e => { if (e.data.hello) { if (!send) { send = (m, x) => w.postMessage(m, x || []); done(); } } else got(e.data); };
        w.onerror = e => { e.preventDefault(); here(); };
        setTimeout(here, 4000);
      } catch (e) { here(); }
    });
  }
  /*@@*/

  /* ---- where we are: #/revision/path:12-20?view ---- */
  let meta, now = {}, turn = 0, tip = 'HEAD', running = [];
  const seg = s => encodeURIComponent(s).replace(/%2B/g, '+').replace(/%40/g, '@');
  const make = (rev, path, view, line) => '#/' + seg(rev || 'HEAD') + (path ? '/' + path.split('/').map(seg).join('/') : '') + (line ? ':' + line : '') + (view ? '?' + view : '');
  function parse(s) {
    let [p, v = ''] = s.replace(/^#\/?/, '').split(/\?([\s\S]*)/); let line = null;
    p = p.replace(/:(\d+)(?:-(\d+))?$/, (_, a, b) => { line = [+a, +(b || a)].sort((x, y) => x - y); return ''; });
    const parts = p.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } }), o = {};
    for (const x of v.split('&').filter(Boolean)) { const i = x.indexOf('='); let y = i < 0 ? '1' : x.slice(i + 1); try { y = decodeURIComponent(y); } catch (e) { /* as it is */ } o[i < 0 ? x : x.slice(0, i)] = y; }
    return { rev: parts[0] || 'HEAD', path: parts.slice(1).join('/'), line, view: o };
  }
  let hash = '';
  function go(to, instead) {
    if (to === hash && !instead) { show(); return; }
    hash = to;
    try { if (instead) history.replaceState(null, '', to); else history.pushState(null, '', to); } catch (e) { past.length = instead ? past.length : at + 1; if (instead) past[at] = to; else { past.push(to); at++; } }
    show();
  }
  /* in a frame without an address the page keeps its own history */
  const past = []; let at = -1;
  function back(n) { if (at >= 0) { if (past[at + n]) { at += n; hash = past[at]; show(); } } else history.go(n); }
  addEventListener('popstate', () => { if (location.hash !== hash) { hash = location.hash; show(); } });
  addEventListener('hashchange', () => { if (location.hash !== hash) { hash = location.hash; show(); } });
  doc.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a'); if (!a || e.defaultPrevented) return;
    const to = a.getAttribute('href') || '';
    if (to[0] === '#') { if ((e.metaKey || e.ctrlKey) && location.protocol !== 'about:') return; e.preventDefault(); if (veil.contains(a)) close(); app.classList.remove('drawer'); if (to.startsWith('#/')) go(to); else { const x = doc.getElementById('md-' + decodeURIComponent(to.slice(1)).toLowerCase()); if (x) x.scrollIntoView(); } }
  });
  const isId = r => /^[0-9a-f]{7,64}$/.test(r) && !meta.refs.some(x => last(x[1]) === r);
  const revName = r => r === 'HEAD' ? (meta.head ? meta.head.replace('refs/heads/', '') : 'HEAD') : isId(r) ? sid(r) : r;

  async function show() {
    const me = ++turn, r = parse(hash), stay = now.path === r.path && now.kind === 'file' && !r.view.log && !r.view.commit && !('find' in r.view);
    running.forEach(p => p.stop()); running = []; pad.onclick = null;
    if (!isId(r.rev)) tip = r.rev;
    const v = r.view, tab = v.commit || v.log ? 'log' : 'find' in v ? 'find' : 'code';
    revB.textContent = t(revName(r.rev));
    nav.replaceChildren(...[['code', 'Code', make(r.rev, v.commit ? '' : r.path)], ['log', 'History', make(v.commit ? tip : r.rev, '', 'log')], ['find', 'Search', make(r.rev, '', 'find')]].map(([k, n, to]) => h('a', { href: to, class: tab === k ? 'on' : null }, n)));
    const put = (...k) => { if (me !== turn) return false; if (!stay || !timeBar) { dropTime(); } pad.replaceChildren(...k.flat().filter(Boolean)); if (!stay) main.scrollTop = 0; return true; };
    const wait = (...a) => { const p = ask(...a); running.push(p); return p; };
    const c = { r, me, put, wait, live: () => me === turn };
    const was = now; now = { ...r, kind: '' };
    try {
      if (!meta.refs.length) { put(h('div', { class: 'err' }, h('h1', {}, 'nothing in here yet'), h('p', { class: 'soft' }, 'this repository has no commits.'))); return; }
      app.classList.toggle('wide', tab !== 'code' || !phone.matches && innerWidth < 900);
      if (v.commit) await commitView(c); else if (v.log) await logView(c); else if ('find' in v) await findView(c);
      else { tree(c); await codeView(c, was); }
      doc.title = (now.kind === 'commit' ? now.title : (r.path ? last(r.path) + ' \u00b7 ' : '') + title);
    } catch (e) {
      if (me !== turn || e.message === 'cancelled') return;
      dropTime(); pad.replaceChildren(h('div', { class: 'err' }, h('h1', {}, 'that did not work'), h('p', { class: 'soft' }, t(e.message)), h('p', {}, h('a', { class: 'btn', href: '#/' }, 'back to the start'))));
    }
  }
  /*@@*/

  /* ---- the files on the left ---- */
  let treeRev = null; const opened = new Set(['']);
  async function branch(rev, path, deep) {
    const d = await ask('dir', { rev, path }, null, true), out = [];
    if (!d.list) return out;
    for (const e of d.list) {
      const p = path ? path + '/' + e.name : e.name, a = h('a', { href: make(rev, p), class: e.kind === 'dir' ? 'dir' : null, css: { '--d': deep }, 'data-p': p, title: t(p) }, t(e.name));
      out.push(a);
      if (e.kind === 'dir') {
        const box = h('div', {}), fill = async () => { a.classList.add('open'); opened.add(p); if (!box.firstChild) box.append(...await branch(rev, p, deep + 1)); box.hidden = false; mark(); };
        a.addEventListener('click', ev => { if (ev.metaKey || ev.ctrlKey) return; if (a.classList.contains('open')) { a.classList.remove('open'); opened.delete(p); box.hidden = true; } else fill(); if (phone.matches || now.path === p) { ev.preventDefault(); ev.stopPropagation(); } });
        a.fill = fill; out.push(box); if (opened.has(p)) await fill();
      }
    }
    return out;
  }
  const mark = () => { for (const a of side.querySelectorAll('a')) a.classList.toggle('on', a.dataset.p === now.path); };
  async function tree(c) {
    const { rev, path } = c.r; let p = '';
    for (const s of up(path) ? up(path).split('/') : []) { p = p ? p + '/' + s : s; opened.add(p); }
    if (treeRev !== rev) {
      treeRev = rev; let k; try { k = await branch(rev, '', 0); } catch (e) { treeRev = null; return; }
      if (treeRev === rev) { const y = side.scrollTop; side.replaceChildren(...k); side.scrollTop = y; }
    } else for (const a of [...side.querySelectorAll('a.dir:not(.open)')]) if (opened.has(a.dataset.p) && path.startsWith(a.dataset.p + '/')) await a.fill();
    mark(); const on = side.querySelector('.on'); if (on && c.live()) { const y = on.offsetTop; if (y < side.scrollTop || y > side.scrollTop + side.clientHeight - 40) side.scrollTop = y - side.clientHeight / 2; }
  }

  const crumb = (r, view) => { const o = [h('a', { href: make(r.rev, '', view) }, t(title))]; let p = ''; const s = r.path ? r.path.split('/') : []; s.forEach((x, i) => { p = p ? p + '/' + x : x; o.push(h('i', {}, ' / '), i < s.length - 1 ? h('a', { href: make(r.rev, p, view) }, t(x)) : h('bdi', {}, t(x))); }); return h('div', { class: 'crumb' }, o); };
  const lastLine = x => h('div', { class: 'lastc' }, h('a', { href: make(x.id, '', 'commit') }, h('bdi', {}, t(x.title) || 'no message')), h('span', { class: 'soft' }, t(x.author.name)), age(x.time, x.author));

  async function codeView(c, was) {
    const { rev, path, line, view } = c.r;
    const d = path ? null : await c.wait('dir', { rev, path });
    if (d) return dirView(c, d);
    const older = isId(rev) && timeBar && timeBar.path === path ? timeBar.before(rev) : undefined;
    const f = await c.wait('file', { rev, path, older });
    if (f.dir) return dirView(c, await c.wait('dir', { rev, path }));
    const top = main.scrollTop, same = was.path === path && was.kind === 'file'; now.kind = 'file'; now.file = f; now.id = f.id;
    const isMd = f.text !== undefined, asText = !isMd || view.source || line || view.blame;
    const facts = f.module ? 'a submodule' : f.link !== undefined ? 'a symbolic link' : [f.lines !== undefined ? many(f.lines, 'line') : '', size(f.size), f.mode === 33261 ? 'executable' : '', f.crlf ? 'CRLF' : ''].filter(Boolean).join(', ');
    const act = (n, v, on, key) => h('a', { href: make(rev, path, v), class: on ? 'on' : null, title: key ? 'key: ' + key : null }, n);
    const acts = h('div', { class: 'acts' }, h('span', { class: 'soft', css: { padding: '3px 9px' } }, facts),
      isMd ? [act('Page', '', !asText), act('Source', 'source', asText && !view.blame)] : f.chunks ? act('Source', '', !view.blame) : null,
      f.chunks && f.lines ? act('Blame', 'blame', !!view.blame, 'b') : null, act('History', 'log', false, 'h'),
      f.module ? null : h('button', { on: { click: () => save(rev, path) } }, 'Download'));
    const head = h('div', { class: 'path' }, crumb(c.r), acts); let box;
    if (f.module) box = h('p', { class: 'note' }, 'a link to commit ', h('span', { class: 'mono' }, f.module), ' of another repository. its files are not in here.');
    else if (f.link !== undefined) box = h('p', { class: 'note' }, 'points to ', h('span', { class: 'mono' }, t(f.link)));
    else if (/^image/.test(f.kind) && (f.binary || !view.source)) { box = h('div', { class: 'img' }); picture(box, { rev, path }, f.kind); if (f.chunks) acts.insertBefore(act('Text', 'source', false), acts.children[1]); }
    else if (/^(audio|video)/.test(f.kind) && f.binary) { box = h('div', { class: 'img' }); picture(box, { rev, path }, f.kind); }
    else if (f.binary) box = h('div', { class: 'note' }, 'not a text file. it starts like this:', h('pre', { class: 'mono', css: { 'font-size': '12px', overflow: 'auto' } }, dump(f.head)));
    else if (!f.lines) box = h('p', { class: 'note' }, 'an empty file');
    else if (isMd && !asText) box = page(f.text, c.r);
    else box = code(f, c);
    if (!c.put(head, f.lfs ? h('p', { class: 'note' }, 'this is a Git LFS pointer. the big file itself is not in the repository, so it is not in here.') : null, box)) return;
    if (line && box.pick) { box.pick(line); if (!same || !was.line || was.line.join() !== line.join()) main.scrollTop = box.offsetTop + (line[0] - 1) * LH() - main.clientHeight / 3; } else if (same) main.scrollTop = top;
    timeline(c, f);
    if (view.blame && box.blame) await box.blame();
  }
  const dump = b => { let o = ''; for (let i = 0; i < b.length; i += 16) { const r = [...b.slice(i, i + 16)]; o += i.toString(16).padStart(6, '0') + '  ' + r.map(x => x.toString(16).padStart(2, '0')).join(' ').padEnd(50) + r.map(x => x > 31 && x < 127 ? String.fromCharCode(x) : '.').join('') + '\n'; } return o; };
  /*@@*/

  async function dirView(c, d) {
    const { rev, path } = c.r; now.kind = 'dir'; now.id = d.id; dropTime();
    const cells = new Map(), rows = d.list.map(e => {
      const p = path ? path + '/' + e.name : e.name, a = h('td'), b = h('td'); cells.set(e.name, [a, b]);
      return h('tr', {}, h('td', {}, h('a', { href: make(rev, p), class: e.kind === 'dir' ? 'd' : null }, h('bdi', {}, t(e.name)), e.kind === 'dir' ? '/' : ''), e.kind === 'link' ? h('small', {}, ' link') : e.kind === 'module' ? h('small', {}, ' @ ' + sid(e.id)) : null), a, b);
    });
    const slot = h('div', { class: 'lastc' }, '\u2026'), all = h('div', { class: 'acts' }, path ? h('a', { href: make(rev, path, 'log') }, 'History') : null, h('button', { on: { click: () => zip(rev, path) } }, 'Download zip'));
    const isShort = path === '' && phone.matches, body = h('table', { class: 'list' }, h('tbody', {}, isShort && rows.length > 14 ? rows.slice(0, 12) : rows));
    if (isShort && rows.length > 14) { const m = h('button', { class: 'btn', css: { 'margin-top': '10px' }, on: { click: () => { body.tBodies[0].append(...rows.slice(12)); m.remove(); } } }, 'all ' + rows.length + ' files'); body.more = m; }
    if (!c.put(h('div', { class: 'path' }, crumb(c.r), all), slot, body, body.more || null, d.readme ? /\.(md|markdown)$/i.test(d.readme.name) ? page(d.readme.text, { rev, path: (path ? path + '/' : '') + d.readme.name }) : h('div', { class: 'md' }, h('pre', {}, t(d.readme.text))) : null)) return;
    c.wait('log', { rev, path, n: 1 }).then(l => { if (c.live() && l.commits[0]) slot.replaceWith(lastLine(l.commits[0])); }).catch(() => {});
    const fill = m => { if (c.live()) for (const n in m) { const x = cells.get(n); if (x) { x[0].replaceChildren(h('a', { href: make(m[n].id, '', 'commit') }, h('bdi', {}, t(m[n].title)))); x[1].replaceChildren(age(m[n].time, m[n].author)); } } };
    c.wait('last', { rev, path }, fill, true).then(fill).catch(() => {});
  }

  /* ---- a file with numbers, and blame beside it ---- */
  function code(f, c) {
    const lh = LH(), { rev, path } = c.r, ch = h('div', { css: { flex: '1', 'min-width': '0' } }), el = h('div', { class: 'code', css: { display: 'flex' } }, ch);
    const wide = String(f.lines).length;
    f.chunks.forEach((x, i) => {
      const n = Math.min(f.chunk, f.lines - i * f.chunk); let no = ''; for (let k = 1; k <= n; k++) no += (i * f.chunk + k) + '\n';
      const tx = h('pre', { class: 'tx' }); tx.innerHTML = x + '\n';
      ch.append(h('div', { class: 'ch', css: { height: n * lh + 'px', 'contain-intrinsic-size': 'auto ' + n * lh + 'px' } }, h('pre', { class: 'no', css: { 'min-width': wide + 4 + 'ch' } }, no), tx));
    });
    /* pieces out of sight are not laid out, so the longest line sets the width */
    ch.style.minWidth = Math.min(f.wide, 40000) + wide + 8 + 'ch';
    const box = h('div', { css: { position: 'absolute', left: 0, right: 0, top: '6px', 'pointer-events': 'none' } }); el.append(box);
    for (const [a, n] of f.fresh || []) if (n) box.append(h('i', { class: 'fresh', css: { top: (a - 1) * lh + 'px', height: n * lh + 'px' } }));
    let band; el.pick = l => { if (band) band.remove(); el.classList.toggle('sel', !!l); if (l) el.prepend(band = h('div', { class: 'pickd', css: { top: 6 + (l[0] - 1) * lh + 'px', height: (l[1] - l[0] + 1) * lh + 'px', 'min-width': '100%' } })); };
    el.addEventListener('click', e => {
      if (!e.target.classList.contains('no')) return;
      const n = Math.max(1, Math.min(f.lines, Math.floor((e.clientY - ch.getBoundingClientRect().top) / lh) + 1)), o = now.line, l = e.shiftKey && o ? [Math.min(o[0], n), Math.max(o[1], n)] : [n, n];
      now.line = l; el.pick(l); hash = make(rev, path, c.r.view.blame ? 'blame' : '', l[0] === l[1] ? l[0] : l.join('-')); try { history.replaceState(null, '', hash); } catch (x) { if (at >= 0) past[at] = hash; }
    });
    el.blame = async () => {
      const col = h('div', { class: 'who' }, h('span', { class: 'soft', css: { padding: '0 10px' } }, 'reading history\u2026')); el.insertBefore(col, ch);
      /* lines get their commit as the history is read, newest first, so they are shown on the way */
      let shown = 0;
      const b = await c.wait('blame', { rev, path }, s => {
        if (!c.live()) return;
        if (!s.runs.length) col.firstChild.textContent = big(s.looked) + ' commits read, ' + big(s.left) + ' lines to go';
        else if (performance.now() - shown > 400) {
          shown = performance.now();
          paint(s, s.runs[0].at > 1 ? h('span', { class: 'soft', css: { padding: '0 10px' } }, big(s.left) + ' lines to go') : null);
        }
      });
      if (c.live()) paint(b);
    };
    function paint(b, note) {
      const col = el.querySelector('.who');
      const ts = Object.values(b.about).map(x => x.time), lo = Math.min(...ts), hi = Math.max(...ts);
      const merged = []; for (const x of b.runs) { const p = merged[merged.length - 1]; if (p && p.id === x.id) p.n += x.n; else merged.push({ ...x }); }
      col.replaceChildren(...(note ? [note] : []), ...merged.map(x => { const a = b.about[x.id], hot = hi > lo ? (a.time - lo) / (hi - lo) : 1; return h('div', { css: { top: (x.at - 1) * lh + 'px', '--n': x.n, '--heat': 'color-mix(in srgb,var(--mark) ' + Math.round(8 + hot * 92) + '%,var(--line))' } }, h('a', { class: 't', href: make(x.id, '', 'commit'), title: t(a.title) + '\n' + t(a.author.name) + ', ' + when(a.author) }, t(a.title)), h('a', { class: 'w', href: make(x.id, '', 'commit') }, ago(a.time).replace(' ago', '')), a.older ? h('button', { class: 'b', title: 'blame as it was before this commit', 'aria-label': 'blame before this commit', on: { click: async () => { const o = await ask('before', { id: x.id, path: x.path, line: x.line }); if (o) go(make(sid(o.rev), o.path, 'blame', o.line)); else say('the file starts with this commit'); } } }, '\u21a4') : null); }));
      col.style.minHeight = f.lines * lh + 'px';
    };
    return el;
  }
  /*@@*/

  /* ---- time: every version of the open file ---- */
  let timeBar = null;
  function dropTime() { if (timeBar) { timeBar.el.remove(); timeBar = null; } }
  async function timeline(c, f) {
    const { rev, path } = c.r;
    if (timeBar && timeBar.path === path && timeBar.set(rev, f.id)) return;
    dropTime();
    let list, more;
    try {
      const l = await ask('log', { rev: tip, path, n: 400 }, null, true), mine = await ask('log', { rev, path, n: 1 }, null, true); list = l.commits; more = l.more;
      if (!mine.commits.length) return;
      if (!list.some(x => x.id === mine.commits[0].id)) { const o = await ask('log', { rev, path, n: 400 }, null, true); list = o.commits; more = o.more; }
      list = list.filter(x => !x.gone); if (!c.live() || list.length < 1) return;
      const b = {}, n = list.length; let i = Math.max(0, list.findIndex(x => x.id === mine.commits[0].id));
      const older = h('button', { title: 'key: [', on: { click: () => b.step(1) } }, '\u2039 older'), newer = h('button', { title: 'key: ]', on: { click: () => b.step(-1) } }, 'newer \u203a'), no = h('span', { class: 'no' }), say = h('span', { class: 'say' });
      const range = h('input', { type: 'range', min: '0', max: String(n - 1), value: String(n - 1 - i), 'aria-label': 'version of this file', on: { input: () => { i = n - 1 - range.value; draw(); clearTimeout(b.wait); b.wait = setTimeout(to, 40); } } });
      const v = () => now.view && now.view.blame ? 'blame' : now.view && now.view.source ? 'source' : '';
      const to = () => go(make(sid(list[i].id), path, v()), true);
      const draw = () => { const x = list[i]; no.textContent = (n - i) + ' of ' + n + (more ? '+' : ''); say.replaceChildren(h('a', { href: make(x.id, '', 'commit') }, h('bdi', {}, t(x.title))), h('span', { class: 'soft' }, ' \u00b7 ' + t(x.author.name) + ', ' + ago(x.time))); const was = i === n - 1 && b.was; older.textContent = was ? '\u2039 was ' + t(last(b.was.path)) : '\u2039 older'; older.title = was ? t(b.was.path) : 'key: ['; older.disabled = i >= n - 1 && !was; newer.disabled = i <= 0; range.value = n - 1 - i; };
      b.path = path; b.step = d => { if (d > 0 && i === n - 1 && b.was) go(make(sid(b.was.rev), b.was.path, v())); else if (i + d >= 0 && i + d < n) { i += d; draw(); to(); } };
      b.set = (rev, id) => { if (!isId(rev)) { if (list[0].id !== mine.commits[0].id && rev !== c.r.rev) return false; i = 0; draw(); return true; } const k = list.findIndex(x => x.id === id); if (k < 0) return false; i = k; draw(); return true; };
      b.before = rev => { const k = list.findIndex(x => x.id.startsWith(rev)); return k >= 0 && k < n - 1 ? list[k + 1].id : undefined; };
      b.el = h('div', { id: 'time' }, older, range, newer, no, say); draw(); timeBar = b; if (n > 1) main.append(b.el);
      if (!more) formerly(list[n - 1].id, path).then(o => { b.was = o; if (o && timeBar === b) { draw(); main.append(b.el); } });
    } catch (e) { /* the file is still there to read */ }
  }

  /* the name a file had before the commit it starts with */
  const formerly = async (id, path) => { try { const o = await ask('before', { id, path, line: 1 }, null, true); return o && o.path !== path ? o : null; } catch (e) { return null; } };

  /* ---- history, with its lines ---- */
  const HUES = ['var(--mark)', '#3b82c4', '#3f9a5a', '#b0823a', '#8a63b8', '#c05a86'];
  function Lanes() {
    let on = []; const W = 12, X = i => 8 + Math.min(i, 14) * W;
    return c => {
      const H = phone.matches ? 52 : 32, m = H / 2; let k = on.indexOf(c.id); const start = k < 0; if (k < 0) { k = on.indexOf(null); if (k < 0) k = on.length; on[k] = c.id; }
      const bits = [], line = (a, y, b, z, col) => bits.push([a === b ? 'M' + X(a) + ' ' + y + 'V' + z : 'M' + X(a) + ' ' + y + 'C' + X(a) + ' ' + (y + z) / 2 + ' ' + X(b) + ' ' + (y + z) / 2 + ' ' + X(b) + ' ' + z, HUES[col % 6]]);
      on.forEach((id, i) => { if (id === c.id) { if (!(start && i === k)) line(i, 0, k, m, i); } else if (id) line(i, 0, i, H, i); });
      on = on.map(id => id === c.id ? null : id);
      c.parents.forEach((p, j) => { let i = on.indexOf(p); if (i < 0) { i = j === 0 ? k : on.indexOf(null); if (i < 0) i = on.length; on[i] = p; } line(k, m, i, H, j ? i : k); });
      while (on.length && on[on.length - 1] === null) on.pop();
      const n = Math.max(k + 1, on.length, 1), S = 'http://www.w3.org/2000/svg', g = doc.createElementNS(S, 'svg'), w = Math.min(n, 15) * W + 6; g.setAttribute('width', w); g.setAttribute('height', H); g.setAttribute('aria-hidden', 'true'); g.style.minWidth = w + 'px';
      for (const [d, col] of bits) { const p = doc.createElementNS(S, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.style.stroke = col; p.setAttribute('stroke-width', '1.6'); g.append(p); }
      const o = doc.createElementNS(S, 'circle'); o.setAttribute('cx', X(k)); o.setAttribute('cy', m); o.setAttribute('r', c.parents.length > 1 ? 3 : 4); o.style.fill = c.parents.length > 1 ? 'var(--bg)' : HUES[k % 6]; o.style.stroke = HUES[k % 6]; o.setAttribute('stroke-width', '1.6'); g.append(o); g.w = w; return g;
    };
  }
  const nameRef = r => r.replace(/^refs\/(heads|tags|remotes)\//, '');
  const refTags = () => { const m = new Map(); for (const [id, n] of meta.peeled) { if (n === 'HEAD') continue; if (!m.has(id)) m.set(id, []); m.get(id).push(n); } return m; };
  const chip = n => h('span', { class: 'ref' + (n === meta.head ? ' head' : '') }, t(nameRef(n)));
  async function logView(c) {
    const { rev, path } = c.r, tags = refTags(), box = h('div', { class: 'log' }), lanes = path ? null : Lanes(); let skip = 0, end = h('p', { class: 'note' }, '\u2026'), rows = [];
    now.kind = 'log'; now.rows = rows; now.cur = -1;
    const more = async () => {
      const l = await c.wait('log', { rev, path, skip, n: 200 }); if (!c.live()) return;
      const f = doc.createDocumentFragment();
      for (const x of l.commits) {
        const g = lanes ? lanes(x) : null; const tg = tags.get(x.id) || [];
        const r = h('div', { class: 'row', css: { '--gw': (g ? g.w : 0) + 'px' } }, g || h('span'), h('a', { class: 't', href: make(x.id, '', 'commit') }, tg.slice(0, 4).map(chip), h('bdi', {}, t(x.title) || 'no message')), h('span', { class: 'a' }, t(x.author.name)), path ? x.gone ? h('span', { class: 'id' }, 'removed') : h('a', { class: 'id', href: make(sid(x.id), path) }, 'file then') : h('a', { class: 'id', href: make(sid(x.id)), title: 'the files at this commit' }, sid(x.id)), age(x.time, x.author));
        rows.push(r); f.append(r);
      }
      box.append(f); skip += l.commits.length;
      if (l.more) { if (!end.parentNode) box.after(end); look.observe(end); } else { look.disconnect(); end.textContent = many(skip, 'commit') + (path ? ' changed this' : '') + (meta.shallow ? '. older ones were left out of this file' : ''); if (!end.parentNode) box.after(end); if (path && rows.length) formerly(l.commits.length ? l.commits[l.commits.length - 1].id : '', path).then(o => { if (o) end.append('. before that it was ', h('a', { href: make(sid(o.rev), o.path, 'log'), css: { 'text-decoration': 'underline' } }, t(o.path))); }); }
    };
    const look = new IntersectionObserver(e => { if (e[0].isIntersecting) { look.unobserve(end); more().catch(() => {}); } }, { root: main, rootMargin: '1200px' });
    c.put(h('div', { class: 'path' }, path ? crumb(c.r, 'log') : h('div', { class: 'crumb' }, 'history of ' + t(revName(rev))), path ? h('div', { class: 'acts' }, h('a', { href: make(rev, path) }, 'Open')) : null), box); await more();
  }
  /*@@*/

  /* ---- one commit ---- */
  async function commitView(c) {
    const against = +(c.r.view.parent || 1) - 1, d = await c.wait('changes', { id: c.r.rev, against }), k = d.commit; if (!c.live()) return;
    now.kind = 'commit'; now.title = t(k.text.split('\n', 1)[0]); now.commit = k; const [first, ...rest] = k.text.replace(/\s+$/, '').split('\n'), tail = rest.join('\n').trim();
    let add = 0, del = 0; for (const f of d.list) { add += f.add; del += f.del; }
    const who = k.author, by = k.committer, facts = h('div', { class: 'facts' }, h('span', { title: t(who.mail) }, h('b', {}, t(who.name))), h('span', { title: when(who) }, ago(who.time) + ', ' + when(who)), by.name !== who.name && by.name !== 'GitHub' ? h('span', {}, 'committed by ' + t(by.name)) : null, k.signed ? h('span', { title: 'the page does not check signatures' }, 'signed (not checked)') : null, h('button', { class: 'id', title: 'copy the id', on: { click: () => copy(k.id) } }, k.id));
    const ps = h('div', { class: 'facts' }, d.titles.length ? [h('span', {}, d.titles.length > 1 ? 'a merge. shown against parent ' : 'parent '), d.titles.map((p, i) => h('span', {}, h('a', { class: 'id', href: make(p.id, '', 'commit'), title: t(p.title) }, sid(p.id)), d.titles.length > 1 ? i === against ? ' (this one)' : h('a', { href: make(c.r.rev, '', 'commit&parent=' + (i + 1)), css: { 'margin-left': '5px', 'text-decoration': 'underline' } }, 'show') : null))] : h('span', {}, k.missing ? 'its parent was left out of this file, so everything looks new' : 'the first commit'), h('a', { href: make(sid(k.id)), css: { 'text-decoration': 'underline', 'text-underline-offset': '3px' } }, 'files at this commit'));
    const cards = [], sum = h('div', { class: 'sum' }, d.list.slice(0, 2000).map((f, i) => { const n = f.add + f.del, y = n ? Math.max(f.add ? 1 : 0, Math.min(f.del ? 4 : 5, Math.round(5 * Math.min(1, .2 + n / 60) * f.add / n))) : 0, x = n ? Math.min(5 - y, Math.max(f.del ? 1 : 0, Math.round(5 * Math.min(1, .2 + n / 60) * f.del / n))) : 0; return h('a', { href: '#', on: { click: e => { e.preventDefault(); cards[i].scrollIntoView(); } } }, h('span', { class: !f.a ? 'plus' : !f.b ? 'minus' : 'soft' }, !f.a ? 'A' : !f.b ? 'D' : f.from ? 'R' : 'M'), h('span', { class: 'mono', title: t(f.path) }, h('bdi', {}, (f.from ? t(f.from) + ' \u2192 ' : '') + t(f.path))), h('span', { class: 'nums' }, f.binary ? 'binary' : [f.add ? h('span', { class: 'plus' }, '+' + big(f.add)) : '', ' ', f.del ? h('span', { class: 'minus' }, '-' + big(f.del)) : '']), h('span', { class: 'sq' }, Array.from({ length: 5 }, (_, j) => h('i', { class: j < y ? 'y' : j < y + x ? 'x' : null })))); }));
    const eye = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { eye.unobserve(e.target); e.target.fill(); } }), { root: main, rootMargin: '900px' });
    for (const f of d.list) {
      const n = f.add + f.del, box = h('div', { class: 'dl' }), el = h('div', { class: 'df' }, h('header', {}, h('span', { class: 'mono' }, h('a', { href: make(sid(f.b ? k.id : (k.parents[against] || k.id)), f.path) }, h('bdi', {}, (f.from ? t(f.from) + ' \u2192 ' : '') + t(f.path)))), h('span', { class: 'soft' }, [!f.a ? 'new' : !f.b ? 'deleted' : '', f.a && f.b && f.a.mode !== f.b.mode ? f.a.mode.toString(8) + ' \u2192 ' + f.b.mode.toString(8) : ''].filter(Boolean).join(', '))), box);
      const load = async () => { try { await diffBody(box, f, c, k, against); } catch (e) { if (e.message !== 'cancelled') box.replaceChildren(h('div', { class: 'note' }, t(e.message))); } };
      if (n > 1500) box.append(h('div', { class: 'note' }, many(n, 'changed line') + '. ', h('button', { class: 'btn', on: { click: load } }, 'show'))); else { box.style.minHeight = Math.min(n + 6, 1500) * LH() + 'px'; el.fill = () => load().then(() => { box.style.minHeight = ''; }); eye.observe(el); }
      cards.push(el);
    }
    c.put(h('div', {}, d.refs.map(chip)), h('h1', { class: 'msg' }, h('bdi', {}, t(first) || 'no message')), tail ? h('div', { class: 'body' }, t(tail)) : null, facts, ps, h('p', { class: 'soft', css: { margin: '0 0 8px' } }, many(d.list.length, 'file') + ' changed, ', h('span', { class: 'plus' }, big(add) + ' added'), ', ', h('span', { class: 'minus' }, big(del) + ' removed')), sum, cards);
  }
  const EOL = ['', '\u23ce missing', '\u240d', '\u240d \u23ce missing'];
  async function diffBody(box, f, c, k, against) {
    if (f.module) { box.replaceChildren(h('div', { class: 'note mono' }, (f.a ? sid(f.a.id) : 'nothing') + ' \u2192 ' + (f.b ? sid(f.b.id) : 'nothing') + ' (submodule)')); return; }
    if (f.binary || (/\.svg$/i.test(f.path))) {
      const kind = /\.(png|jpe?g|gif|webp|svg|avif|ico|bmp)$/i.test(f.path);
      if (kind) { const two = h('div', { class: 'two' }); for (const s of [f.a, f.b]) if (s) { const b = h('div', { class: 'img' }); picture(b, { id: s.id, path: f.path }, 'image'); two.append(b); } box.replaceChildren(two); if (f.binary) return; }
      else { box.replaceChildren(h('div', { class: 'note' }, 'a binary file: ' + size(f.was) + ' before, ' + size(f.now) + ' after')); return; }
    }
    const d = await c.wait('diff', { a: f.a && f.a.id, b: f.b && f.b.id, from: f.from, path: f.path }); if (!c.live()) return;
    const inn = h('div', { class: 'in' }); let from = 0;
    if (!d.hunks.length) inn.append(h('div', { class: 'gap' }, f.add || f.del ? '' : 'the text is the same'));
    for (const x of d.hunks) {
      if (x.a0 > from) inn.append(h('div', { class: 'gap' }, many(x.a0 - from, 'line') + ' not changed'));
      for (const [s, a, b, html, eol, hint] of x.lines) {
        const pre = h('pre'); pre.innerHTML = html || ' '; if (hint) glow(pre, hint);
        if (eol && (eol & 1 || d.crlf)) pre.append(h('span', { class: 'eol' }, ' ' + EOL[d.crlf ? eol : eol & 1]));
        inn.append(h('div', { class: s === '+' ? 'l y' : s === '-' ? 'l x' : 'l' }, h('i', { 'data-n': a || '' }), h('i', { 'data-n': b || '' }), h('i', { class: 'g', 'data-n': s }), pre));
      }
      from = x.a1;
    }
    if (d.na > from && f.a && f.b) inn.append(h('div', { class: 'gap' }, many(d.na - from, 'line') + ' not changed'));
    if (f.binary || !box.querySelector('.two')) box.replaceChildren(inn); else box.append(inn);
  }
  function glow(el, [a, b]) {
    const w = doc.createTreeWalker(el, 4), l = []; let n, p = 0; while ((n = w.nextNode())) { l.push([n, p]); p += n.data.length; }
    for (const [n, p] of l) { const s = Math.max(0, a - p), e = Math.min(n.data.length, b - p); if (s < e) { const x = n.splitText(s); x.splitText(e - s); const m = h('mark'); x.replaceWith(m); m.append(x); } }
  }
  /*@@*/

  /* ---- search ---- */
  async function findView(c) {
    const { rev, view } = c.r, q = view.find === '1' ? '' : view.find, inp = h('input', { type: 'search', value: q, placeholder: 'text in the files, or in commit messages', 'aria-label': 'search', autocomplete: 'off', spellcheck: 'false' });
    const ex = h('input', { type: 'checkbox', checked: !!view.case }), wd = h('input', { type: 'checkbox', checked: !!view.word }); let timer; now.kind = 'find';
    const run = () => { clearTimeout(timer); go(make(rev, '', 'find=' + encodeURIComponent(inp.value) + (ex.checked ? '&case' : '') + (wd.checked ? '&word' : '')), true); };
    inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 220); }); inp.addEventListener('keydown', e => { if (e.key === 'Enter') run(); }); ex.addEventListener('change', run); wd.addEventListener('change', run);
    const msgs = h('div', { class: 'hits' }), hits = h('div', { class: 'hits' }), info = h('p', { class: 'soft', css: { margin: '0 0 6px' } });
    const old = pad.querySelector('input[type=search]'), typed = old && doc.activeElement === old ? [old.value, old.selectionStart] : null;
    if (!c.put(h('div', { class: 'field' }, inp, h('label', {}, ex, 'match case'), h('label', {}, wd, 'whole word')), info, msgs, hits)) return;
    if (typed) { inp.value = typed[0]; inp.focus(); try { inp.setSelectionRange(typed[1], typed[1]); } catch (e) { /* fine */ } } else if (!phone.matches || !q) { inp.focus(); inp.select(); }
    if (q.length < 2) { info.textContent = q ? 'one more letter, please' : 'every file of ' + t(revName(rev)) + ', and every commit message in here'; return; }
    let n = 0, nf = 0, least = '';
    const add = s => { if (!c.live()) return; for (const f of s.files) { nf++; if (f.more) least = 'at least '; hits.append(h('h3', {}, h('a', { href: make(rev, f.path) }, h('bdi', {}, t(f.path)))), ...f.hits.map(x => { n++; const o = []; let p = 0; for (const [a, l] of x.at) { const s = a - x.cut; if (s < p || s >= x.text.length) continue; o.push(t(x.text.slice(p, s)), h('mark', {}, t(x.text.slice(s, s + l)))); p = s + l; } o.push(t(x.text.slice(p))); return h('a', { class: 'hit', href: make(rev, f.path, '', x.line) }, h('i', {}, x.line), h('span', {}, o)); }), f.more ? h('p', { class: 'soft' }, 'and more in this file') : ''); } info.textContent = least + many(n, 'line') + ' in ' + many(nf, 'file') + (s.done < s.of ? s.full ? ' (stopped there, that is a lot)' : ', ' + big(s.done) + ' of ' + big(s.of) + ' files read' : ''); };
    const a = c.wait('grep', { rev, q, exact: ex.checked, word: wd.checked }, add).then(add);
    c.wait('messages', { q, max: 100 }, null, true).then(l => { if (c.live() && l.length) msgs.append(h('h3', {}, many(l.length, 'commit') + (l.length === 100 ? ' or more' : '')), h('div', { class: 'log' }, l.slice(0, 8).map(x => h('div', { class: 'row' }, h('span'), h('a', { class: 't', href: make(x.id, '', 'commit') }, h('bdi', {}, t(x.title))), h('span', { class: 'a' }, t(x.author.name)), h('span', { class: 'id' }, sid(x.id)), age(x.time)))), l.length > 8 ? h('button', { class: 'btn', on: { click: e => { e.target.replaceWith(h('div', { class: 'log' }, l.slice(8).map(x => h('div', { class: 'row' }, h('span'), h('a', { class: 't', href: make(x.id, '', 'commit') }, h('bdi', {}, t(x.title))), h('span', { class: 'a' }, t(x.author.name)), h('span', { class: 'id' }, sid(x.id)), age(x.time))))); } } }, 'all ' + l.length) : ''); }).catch(() => {});
    await a;
  }

  /* ---- windows on top ---- */
  let backTo;
  function over(...k) { backTo = backTo || doc.activeElement; pop.replaceChildren(...k); veil.classList.add('on'); const i = pop.querySelector('input,button'); if (i) i.focus(); }
  function close() { veil.classList.remove('on'); pop.replaceChildren(); if (backTo) backTo.focus(); backTo = null; }
  function chooser(hint, fill) {
    const inp = h('input', { type: 'search', placeholder: hint, 'aria-label': hint, autocomplete: 'off', spellcheck: 'false' }), res = h('div', { class: 'res' }); let cur = 0, no = 0;
    const paint = () => { const l = res.querySelectorAll('a'); l.forEach((a, i) => a.classList.toggle('cur', i === cur)); if (l[cur]) l[cur].scrollIntoView({ block: 'nearest' }); };
    const run = async () => { const me = ++no, l = await fill(inp.value.trim()); if (me === no) { res.replaceChildren(...l); cur = 0; paint(); } };
    inp.addEventListener('input', run);
    inp.addEventListener('keydown', e => { const n = res.querySelectorAll('a').length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (n) cur = (cur + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; paint(); } else if (e.key === 'Enter') { const a = res.querySelectorAll('a')[cur]; if (a) a.click(); } });
    over(h('div', { class: 'ask' }, inp, h('button', { class: 'close', on: { click: close } }, 'close')), res); run();
  }
  function finder() {
    const rev = now.rev || 'HEAD';
    chooser('find a file', async q => { const l = await ask('names', { rev, q }, null, true); return l.list.length ? l.list.map(f => { const o = [], on = new Set(f.at || []); [...f.path].length === f.path.length && on.size ? [...f.path].forEach((ch, i) => o.push(on.has(i) ? h('mark', {}, t(ch)) : t(ch))) : o.push(t(f.path)); return h('a', { href: make(rev, f.path) }, h('span', { class: 'mono' }, o)); }) : [h('p', { class: 'note' }, 'no file is called that')]; });
  }
  function pickRev() {
    const keep = now.kind === 'log' ? 'log' : now.kind === 'file' && now.view.blame ? 'blame' : '', path = now.kind === 'file' || now.kind === 'dir' || now.kind === 'log' ? now.path : '';
    chooser('a branch, a tag or the start of a commit id', async q => {
      const out = [], w = q.toLowerCase(), part = (n, pre) => { const l = meta.refs.filter(r => r[1].startsWith(pre) && r[1].toLowerCase().includes(w)).map(r => r[1]); if (pre === 'refs/tags/') l.sort((a, b) => b.localeCompare(a, 'en', { numeric: true })); if (l.length) out.push(h('h4', {}, n + (l.length > 1 ? ' (' + l.length + ')' : '')), ...l.slice(0, 200).map(r => h('a', { href: make(nameRef(r), path, keep) }, h('span', { class: 'mono' }, t(nameRef(r))), r === meta.head ? h('span', { class: 'soft' }, 'default') : null))); };
      part('branches', 'refs/heads/'); part('tags', 'refs/tags/'); part('remote branches', 'refs/remotes/');
      if (/^[0-9a-f]{4,64}$/.test(w)) try { const x = await ask('at', { rev: w }, null, true); out.unshift(h('a', { href: make(x.id, '', 'commit') }, h('span', {}, t(x.title)), h('span', { class: 'id' }, sid(x.id)))); } catch (e) { /* no such commit */ }
      return out.length ? out : [h('p', { class: 'note' }, 'nothing by that name')];
    });
  }
  const line = s => h('pre', { tabIndex: 0, title: 'click to copy', on: { click: () => copy(s) } }, s);
  function cloneSheet() {
    const web = onWeb ? location.href.split('#')[0] : '', n = h('span', {}, '\u2026');
    ask('count', {}, null, true).then(x => { n.textContent = many(x, 'commit') + ', '; }).catch(() => {});
    over(h('div', { class: 'sheet' }, h('h2', {}, 'this page is a git repository'), h('p', {}, n, many(meta.objects, 'object') + ', ' + size(meta.whole) + ' in one file. it needs no server and it loads nothing.'),
      meta.shallow ? h('p', {}, 'only a part of the history is in here, so git can not clone it. it is for reading.') : [h('p', {}, web ? 'save it, then clone it like any other repository:' : 'clone it like any other, from the folder it is in:'), web ? line('curl -o ' + q(file()) + ' ' + web) : null, line(cloneLine()), h('p', {}, 'or take what is new in it into a clone you already have:'), line('git pull ' + q(file()) + ' ' + q(meta.head ? nameRef(meta.head) : 'HEAD'))],
      h('div', { class: 'field' }, h('button', { class: 'btn', on: { click: () => zip(now.rev || 'HEAD', '') } }, 'zip of the files at ' + t(revName(now.rev || 'HEAD'))), h('button', { class: 'btn', on: { click: () => setDark(!root.classList.contains('dark')) } }, 'light or dark'), h('button', { class: 'btn', on: { click: help } }, 'keys'), h('button', { class: 'btn close', on: { click: close } }, 'close')), h('p', { css: { margin: '16px 0 0' } }, 'made with ' + t(meta.by))));
  }
  function help() {
    const k = [['t', 'find a file'], ['/', 'search in the text'], ['r', 'branches and tags'], ['[  ]', 'older, newer version of the file. in a commit: parent'], ['b', 'blame, on and off'], ['h', 'history of this file'], ['y', 'put the commit id into the address'], ['j  k', 'down and up in the history, Enter opens'], ['c', 'how to clone'], ['d', 'light or dark'], ['Esc', 'close, go up']];
    over(h('div', { class: 'sheet' }, h('h2', {}, 'keys'), h('div', { class: 'keys' }, k.map(([a, b]) => [h('kbd', {}, a), h('span', {}, b)])), h('div', { class: 'field', css: { 'margin-top': '18px' } }, h('button', { class: 'btn', on: { click: close } }, 'close'))));
  }
  let sayT; function say(s) { const o = strip.querySelector('span'); if (!o) return; o.textContent = s; o.style.display = 'inline'; o.style.color = 'var(--strip-ink)'; clearTimeout(sayT); sayT = setTimeout(stripText, 2200); }
  async function copy(s) {
    try { await navigator.clipboard.writeText(s); say('copied'); return; } catch (e) { /* not allowed here */ }
    const x = h('textarea', { css: { position: 'fixed', opacity: 0 } }, s); body.append(x); x.select(); let ok = false; try { ok = doc.execCommand('copy'); } catch (e) { /* no */ } x.remove(); say(ok ? 'copied' : 'could not copy, please select it');
  }
  function stripText() { strip.replaceChildren(h('span', {}, 'this page is a git repository:'), h('button', { title: meta && meta.shallow || onWeb ? null : 'copy', on: { click: () => meta.shallow || onWeb ? cloneSheet() : copy(cloneLine()) } }, meta && meta.shallow ? 'part of the history, for reading only' : cloneLine()), h('button', { class: 'more', on: { click: cloneSheet } }, 'about this file')); }
  /*@@*/

  /* ---- pictures, pages, downloads ---- */
  const urls = [];
  const blobUrl = (d, kind) => { const u = URL.createObjectURL(new Blob([d], { type: kind || 'application/octet-stream' })); urls.push(u); if (urls.length > 60) URL.revokeObjectURL(urls.shift()); return u; };
  async function picture(box, what, kind) {
    try {
      const d = await ask('raw', what, null, true), u = blobUrl(d.data, d.kind);
      const e = /^audio/.test(kind) ? h('audio', { controls: true, src: u }) : /^video/.test(kind) ? h('video', { controls: true, src: u }) : h('img', { src: u, alt: t(what.path || '') });
      e.addEventListener('error', () => box.replaceChildren('the browser can not show this one')); box.replaceChildren(e);
    } catch (e) { box.replaceChildren(t(e.message)); }
  }
  const OK = new Set('A ABBR B BLOCKQUOTE BR CENTER CODE DD DEL DETAILS DIV DL DT EM H1 H2 H3 H4 H5 H6 HR I INS KBD LI OL P PRE Q S SAMP SMALL SPAN STRONG SUB SUMMARY SUP TABLE TBODY TD TFOOT TH THEAD TR U UL VAR'.split(' '));
  const OUT = new Set('SCRIPT STYLE IFRAME OBJECT EMBED TEMPLATE TITLE NOSCRIPT SVG MATH LINK META BASE FORM INPUT BUTTON SELECT TEXTAREA AUDIO SOURCE'.split(' '));
  /* builds the page again out of the elements it knows; nothing else gets through */
  function page(text, r) {
    const dir = up(r.path), into = u => { const o = u.startsWith('/') ? [] : dir ? dir.split('/') : []; for (const x of u.split('/')) { if (x === '..') o.pop(); else if (x && x !== '.') { try { o.push(decodeURIComponent(x)); } catch (e) { o.push(x); } } } return o.join('/'); };
    /* not `.body`: a picture called body would answer to that name */
    const src = Document.prototype.querySelector.call(new DOMParser().parseFromString(Text(Lang().esc).md(text), 'text/html'), 'body'), paint = Lang();
    const walk = (from, to) => {
      for (const n of from.childNodes) {
        if (n.nodeType === 3) { to.append(t(n.data.replace(/\n/g, '\u0000')).replace(/\u2400/g, '\n')); continue; }
        if (n.nodeType !== 1 || OUT.has(n.nodeName.toUpperCase())) continue;
        const name = n.nodeName.toUpperCase();
        if (name === 'IMG') { to.append(image(n)); continue; }
        if (name === 'VIDEO') { const u = n.getAttribute('src'); if (u && !/^[a-z]+:/i.test(u)) { const b = h('span'); picture(b, { rev: r.rev, path: into(u) }, 'video'); to.append(b); } continue; }
        if (!OK.has(name)) { walk(n, to); continue; }
        const e = doc.createElement(name); for (const a of ['align', 'colspan', 'rowspan', 'start', 'open', 'title', 'width']) if (n.hasAttribute(a)) e.setAttribute(a, n.getAttribute(a)); if (n.id) e.id = 'md-' + n.id.toLowerCase();
        if (name === 'A' && n.hasAttribute('href')) {
          const u = n.getAttribute('href').trim();
          if (/^(https?:|mailto:)/i.test(u)) { e.setAttribute('href', u); e.target = '_blank'; e.rel = 'noopener noreferrer'; e.title = u; } else if (u[0] === '#') e.setAttribute('href', u); else if (!/^[a-z][\w+.-]*:|^\/\//i.test(u.replace(/[\s\u0000-\u001f]/g, ''))) { const m = /^([^?#]*)(?:\?[^#]*)?(?:#L(\d+))?/.exec(u); e.setAttribute('href', make(r.rev, into(m[1]), '', m[2])); }
        }
        const lang = name === 'PRE' && n.dataset.lang; if (lang && /^[\w+#.-]+$/.test(lang)) { const c = h('code'); c.innerHTML = paint.paint(n.textContent, 'x.' + ({ rust: 'rs', python: 'py', javascript: 'js', typescript: 'ts', ruby: 'rb', bash: 'sh', shell: 'sh', console: 'sh', golang: 'go', kotlin: 'kt', csharp: 'cs', 'c++': 'cpp', haskell: 'hs', powershell: 'ps1' }[lang.toLowerCase()] || lang)).join('\n'); e.append(c); } else walk(n, e);
        to.append(e);
      }
    };
    const image = n => {
      const u = (n.getAttribute('src') || '').trim(), alt = n.getAttribute('alt') || last(u);
      if (/^[a-z][\w+.-]*:|^\/\//i.test(u)) return h('span', { class: 'away', title: 'a picture on another server, not loaded: ' + t(u) }, t(alt.slice(0, 80)));
      const i = h('img', { alt: t(alt) }), p = into(u.split(/[?#]/)[0]); for (const a of ['width', 'height']) { const v = parseInt(n.getAttribute(a), 10); if (v > 0) { if (a === 'width' && /%$/.test(n.getAttribute(a))) i.style.width = v + '%'; else i.setAttribute(a, v); } }
      ask('raw', { rev: r.rev, path: p }, null, true).then(d => { i.src = blobUrl(d.data, d.kind); }).catch(() => i.replaceWith(h('span', { class: 'away', title: t(p) }, t(alt)))); return i;
    };
    const out = h('div', { class: 'md' }); walk(src, out); return out;
  }
  function give(name, data, kind) { const a = h('a', { href: blobUrl(data, kind), download: name }); body.append(a); a.click(); a.remove(); }
  async function save(rev, path) { const d = await ask('raw', { rev, path }); give(last(path), d.data); }

  /* a zip, with what the browser has to make it small */
  let CRC;
  function crc(b) { if (!CRC) { CRC = new Int32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; CRC[i] = c; } } let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; }
  async function deflate(b) { if (b.length < 60 || typeof CompressionStream === 'undefined') return null; try { const r = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); return r.length < b.length ? r : null; } catch (e) { return null; } }
  async function zip(rev, path) {
    const p = await ask('pack', { rev, path }, s => say(many(s.files, 'file'))), top = (path ? last(path) : title).replace(/[\/\\:*?"<>|]/g, '-'), parts = [], dir = [], d = new Date(p.time * 1000), dos = ((Math.max(1980, d.getFullYear()) - 1980) << 25 | (d.getMonth() + 1) << 21 | d.getDate() << 16 | d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1) >>> 0; let at = 0, dl = 0;
    for (const f of p.files) {
      const name = new TextEncoder().encode(top + '/' + f.path), z = await deflate(f.data), data = z || f.data, c = crc(f.data);
      const rec = (sig, n, w) => { const v = new DataView(new ArrayBuffer(n)); let o = 0; v.setUint32(o, sig, true); o = 4; for (const [s, x] of w) { if (s === 2) v.setUint16(o, x, true); else v.setUint32(o, x, true); o += s; } return new Uint8Array(v.buffer); };
      const same = [[2, 0x800], [2, z ? 8 : 0], [4, dos], [4, c], [4, data.length], [4, f.data.length], [2, name.length], [2, 0]];
      parts.push(rec(0x04034b50, 30, [[2, 20], ...same]), name, data); const e = rec(0x02014b50, 46, [[2, 0x314], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, f.mode * 65536], [4, at]]); dir.push(e, name); dl += e.length + name.length; at += 30 + name.length + data.length;
    }
    const v = new DataView(new ArrayBuffer(22)); v.setUint32(0, 0x06054b50, true); const n = Math.min(65535, p.files.length); v.setUint16(8, n, true); v.setUint16(10, n, true); v.setUint32(12, dl, true); v.setUint32(16, at, true);
    if (p.files.length > 65535) { say('too many files for a plain zip'); return; }
    give(top + '-' + revName(rev).replace(/[^\w.-]/g, '-') + '.zip', new Blob([...parts, ...dir, v.buffer]), 'application/zip');
  }
  /*@@*/

  /* ---- keys ---- */
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (veil.classList.contains('on')) close(); else if (app.classList.contains('drawer')) app.classList.remove('drawer'); else if (/INPUT/.test(e.target.nodeName)) e.target.blur(); else if (now.path && now.kind === 'file' || now.path && now.kind === 'dir') go(make(now.rev, up(now.path))); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || !meta || !meta.refs.length || veil.classList.contains('on') || (/INPUT|TEXTAREA/.test(e.target.nodeName) && e.target.type !== 'range' && e.target.type !== 'checkbox')) return;
    const file = now.kind === 'file', k = e.key; let hit = true;
    if (k === 't') finder(); else if (k === '/' || k === 's') go(make(now.kind === 'commit' ? tip : now.rev, '', 'find')); else if (k === 'r') pickRev(); else if (k === '?') help(); else if (k === 'c') cloneSheet(); else if (k === 'd') setDark(!root.classList.contains('dark'));
    else if (k === '[' || k === ']') { if (file && timeBar) timeBar.step(k === '[' ? 1 : -1); else if (now.kind === 'commit' && k === '[' && now.commit.parents[0]) go(make(now.commit.parents[0], '', 'commit')); else if (now.kind === 'commit' && k === ']') back(-1); }
    else if (k === 'b' && file && now.file.chunks) go(make(now.rev, now.path, now.view.blame ? '' : 'blame', now.line ? now.line.join('-') : '')); else if (k === 'h' && (file || now.kind === 'dir')) go(make(now.rev, now.path, 'log')); else if (k === 'y' && now.id) { go(make(sid(now.id), now.path, now.view.blame ? 'blame' : '', now.line ? now.line.join('-') : ''), true); say('the address now names the commit'); }
    else if ((k === 'j' || k === 'k') && now.kind === 'log') { const r = now.rows; if (r[now.cur]) r[now.cur].classList.remove('cur'); now.cur = Math.max(0, Math.min(r.length - 1, now.cur + (k === 'j' ? 1 : -1))); r[now.cur].classList.add('cur'); r[now.cur].scrollIntoView({ block: 'nearest' }); }
    else if (k === 'Enter' && now.kind === 'log' && now.rows[now.cur] && e.target.nodeName !== 'A') now.rows[now.cur].querySelector('.t').click(); else hit = false;
    if (hit) e.preventDefault();
  });

  /* ---- reading ourselves ---- */
  const TAG = 'plain' + 'text', texts = [];
  /* chrome gets slow when one piece of text grows to hundreds of megabytes, so the text is taken out of the page
     while it is still coming in */
  const take = () => { const el = doc.querySelector(TAG); while (el && el.firstChild) { texts.push(el.firstChild.data || ''); el.firstChild.remove(); } };
  const taking = new MutationObserver(take);
  taking.observe(doc, { childList: true, subtree: true });
  async function region() {
    if (doc.readyState === 'loading') await new Promise(f => doc.addEventListener('DOMContentLoaded', f));
    take(); taking.disconnect();
    const el = doc.querySelector(TAG); if (el) el.remove();
    let head = ''; for (let i = 0; head.length < 3 && i < texts.length; i++) head += texts[i].slice(0, 3);
    const c = head.charCodeAt(2);
    if (c === 0x20ac || c === 0x80) { const out = restoreText(texts); texts.length = 0; return [out, 0]; }
    /* served as utf-8: the text is no use, get the bytes */
    const b = new Uint8Array(await (await fetch(location.href)).arrayBuffer()); return [restoreBytes(b), b.length];
  }
  async function begin([r, whole]) {
    await start();
    /* from here on nothing may run or load that is not ours already */
    doc.head.append(h('meta', { 'http-equiv': 'Content-Security-Policy', content: "default-src 'none';script-src 'none';style-src 'unsafe-inline';img-src blob:;media-src blob:;worker-src 'none';base-uri 'none';form-action 'none'" }));
    meta = await ask('open', { region: r }); meta.whole = whole || r.length + meta.page; meta.peeled = meta.refs.length ? await ask('peeled') : [];
    try { hash = location.hash || '#/'; } catch (e) { hash = '#/'; }
    stripText(); await show(); root.dataset.ready = Math.round(performance.now());
  }
  function sorry(e) {
    const f = h('input', { type: 'file', accept: '.html,.htm', on: { change: async () => { try { const b = new Uint8Array(await f.files[0].arrayBuffer()); await begin([restoreBytes(b), b.length]); } catch (x) { sorry(x); } } } });
    pad.replaceChildren(h('div', { class: 'err' }, h('h1', {}, 'the page could not read its own file'), h('p', { class: 'soft' }, 'something between the disk and this window changed its bytes (' + t(e && e.message || e) + '). if you have the file, choose it here, or open it by double click.'), f));
  }
  region().then(begin).catch(sorry);
})();
