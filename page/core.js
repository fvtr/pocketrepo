/* The git half of the page: finds objects in the pack, unpacks them, walks the
   history, compares files. It knows nothing about the page and runs in a worker,
   or in the page itself where workers are not allowed. */
function Core() {
  'use strict';
  let B, P, N, H, ids, first, offs, meta;
  const latin = new TextDecoder('latin1'), utf = new TextDecoder('utf-8', { fatal: true });
  const word = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;

  /* ---- the file ---- */

  /* `region` starts at the first stored block behind the table of line ends */
  function open(region) {
    const parts = []; let p = 0, n = 0;
    for (let last = 0; !last;) {
      last = region[p];
      const len = region[p + 1] | region[p + 2] << 8;
      if (last > 1 || (len ^ 0xffff) !== (region[p + 3] | region[p + 4] << 8)) throw Error('the file is damaged, or something rewrote it on the way');
      parts.push(region.subarray(p + 5, p + 5 + len)); n += len; p += 5 + len;
    }
    const d = new Uint8Array(n); n = 0;
    for (const x of parts) { d.set(x, n); n += x.length; }
    const m = word(d, 0);
    meta = JSON.parse(new TextDecoder().decode(d.subarray(4, 4 + m)));
    H = meta.hash === 'sha256' ? 32 : 20;
    B = region; P = p + 4 - 12;
    N = word(d, 4 + m);
    ids = d.subarray(8 + m, 8 + m + N * H);
    offs = new Uint32Array(N); first = new Uint32Array(N);
    const o = 8 + m + N * H;
    for (let i = 0; i < N; i++) { offs[i] = word(d, o + i * 4); first[i] = word(ids, i * H); }
    meta.objects = N; meta.bytes = region.length;
    return meta;
  }

  const HEX = []; for (let i = 0; i < 256; i++) HEX.push((i + 256).toString(16).slice(1));
  function hex(b, p) { let s = ''; for (let i = 0; i < H; i++) s += HEX[b[p + i]]; return s; }

  function find(id) {
    const w = parseInt(id.slice(0, 8), 16);
    let lo = 0, hi = N;
    while (lo < hi) { const m = (lo + hi) >> 1; if (first[m] < w) lo = m + 1; else hi = m; }
    for (; lo < N && first[lo] === w; lo++) if (hex(ids, lo * H) === id) return lo;
    return -1;
  }
  const has = id => find(id) >= 0;

  /* every object whose id starts like this */
  function prefix(s) {
    const out = [], w = parseInt((s + '00000000').slice(0, 8), 16);
    let lo = 0, hi = N;
    while (lo < hi) { const m = (lo + hi) >> 1; if (first[m] < w) lo = m + 1; else hi = m; }
    for (; lo < N && out.length < 20; lo++) { const h = hex(ids, lo * H); if (!h.startsWith(s)) break; out.push(h); }
    return out;
  }
  /*@@*/

  /* ---- inflate (RFC 1951) ---- */

  const FAST = 9, LB = [], LX = [], DB = [], DX = [];
  for (let i = 0, b = 3; i < 28; i++) { LX[i] = i < 8 ? 0 : (i >> 2) - 1; LB[i] = b; b += 1 << LX[i]; }
  LB[28] = 258; LX[28] = 0;
  for (let i = 0, b = 1; i < 30; i++) { DX[i] = i < 4 ? 0 : (i >> 1) - 1; DB[i] = b; b += 1 << DX[i]; }
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function Tree(n) { this.fast = new Uint16Array(1 << FAST); this.count = new Uint16Array(16); this.sym = new Uint16Array(n); }
  const codes = new Uint16Array(16), places = new Uint16Array(16);
  function build(t, lens, from, n) {
    const { fast, count, sym } = t;
    fast.fill(0); count.fill(0);
    for (let i = 0; i < n; i++) count[lens[from + i]]++;
    count[0] = 0;
    let c = 0, k = 0;
    for (let l = 1; l < 16; l++) { c = (c + count[l - 1]) << 1; codes[l] = c; places[l] = k; k += count[l]; }
    for (let i = 0; i < n; i++) {
      const l = lens[from + i]; if (!l) continue;
      sym[places[l]++] = i;
      let c = codes[l]++;
      if (l <= FAST) {
        let r = 0; for (let j = 0; j < l; j++) { r = r << 1 | c & 1; c >>= 1; }
        for (; r < 1 << FAST; r += 1 << l) fast[r] = i << 4 | l;
      }
    }
  }
  const fixedL = new Tree(288), fixedD = new Tree(30), dynL = new Tree(288), dynD = new Tree(32), lens = new Uint8Array(320);
  for (let i = 0; i < 288; i++) lens[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
  build(fixedL, lens, 0, 288); lens.fill(5, 0, 30); build(fixedD, lens, 0, 30);

  function inflate(p, size) {
    const s = B, out = new Uint8Array(size);
    let o = 0, bits = 0, n = 0, last = 0;
    p += 2;
    const slow = t => { /* codes longer than the fast table, a bit at a time */
      let c = 0, f = 0, k = 0;
      for (let l = 1; l < 16; l++) {
        c |= bits >>> (l - 1) & 1;
        const m = t.count[l];
        if (c - m < f) { bits >>>= l; n -= l; return t.sym[k + (c - f)]; }
        k += m; f += m; f <<= 1; c <<= 1;
      }
      throw Error('damaged object');
    };
    while (!last) {
      while (n < 25) { bits |= s[p++] << n; n += 8; }
      last = bits & 1; const type = bits >>> 1 & 3; bits >>>= 3; n -= 3;
      if (type === 0) {
        bits >>>= n & 7; n -= n & 7; p -= n >> 3; bits = n = 0;
        const len = s[p] | s[p + 1] << 8; p += 4;
        out.set(s.subarray(p, p + len), o); o += len; p += len;
        continue;
      }
      let L = fixedL, D = fixedD;
      if (type === 2) {
        const nl = (bits & 31) + 257, nd = (bits >>> 5 & 31) + 1, nc = (bits >>> 10 & 15) + 4; bits >>>= 14; n -= 14;
        lens.fill(0, 0, 19);
        for (let i = 0; i < nc; i++) { while (n < 25) { bits |= s[p++] << n; n += 8; } lens[ORDER[i]] = bits & 7; bits >>>= 3; n -= 3; }
        L = dynL; D = dynD;
        build(L, lens, 0, 19);
        for (let i = 0; i < nl + nd;) {
          while (n < 25) { bits |= s[p++] << n; n += 8; }
          const e = L.fast[bits & 511], y = e >> 4; bits >>>= e & 15; n -= e & 15;
          if (!e) throw Error('damaged object');
          if (y < 16) { lens[i++] = y; continue; }
          let v = 0, r;
          if (y === 16) { v = lens[i - 1]; r = 3 + (bits & 3); bits >>>= 2; n -= 2; }
          else if (y === 17) { r = 3 + (bits & 7); bits >>>= 3; n -= 3; }
          else { r = 11 + (bits & 127); bits >>>= 7; n -= 7; }
          while (r--) lens[i++] = v;
        }
        /* the distances first, building the lengths does not touch `lens` */
        build(D, lens, nl, nd); build(L, lens, 0, nl);
      } else if (type === 3) throw Error('damaged object');
      const lf = L.fast, df = D.fast;
      for (;;) {
        while (n < 25) { bits |= s[p++] << n; n += 8; }
        let e = lf[bits & 511], y;
        if (e) { y = e >> 4; bits >>>= e & 15; n -= e & 15; } else y = slow(L);
        if (y < 256) { out[o++] = y; continue; }
        if (y === 256) break;
        y -= 257;
        const len = LB[y] + (bits & (1 << LX[y]) - 1); bits >>>= LX[y]; n -= LX[y];
        while (n < 25) { bits |= s[p++] << n; n += 8; }
        e = df[bits & 511];
        if (e) { y = e >> 4; bits >>>= e & 15; n -= e & 15; } else y = slow(D);
        while (n < 25) { bits |= s[p++] << n; n += 8; }
        const dist = DB[y] + (bits & (1 << DX[y]) - 1); bits >>>= DX[y]; n -= DX[y];
        let f = o - dist;
        if (f < 0 || o + len > size) throw Error('damaged object');
        if (dist >= len && len > 24) { out.copyWithin(o, f, f + len); o += len; }
        else for (let e = o + len; o < e;) out[o++] = out[f++];
      }
    }
    if (o !== size) throw Error('damaged object');
    return out;
  }
  /*@@*/

  /* ---- objects ---- */

  const TYPE = ['', 'commit', 'tree', 'blob', 'tag'];
  let cache = new Map(), held = 0;
  const HOLD = 96e6;
  function keep(off, o) {
    cache.set(off, o); held += o.data.length + 200;
    for (const [k, v] of cache) { if (held < HOLD) break; cache.delete(k); held -= v.data.length + 200; }
  }

  function at(off) {
    const chain = []; let o;
    for (;;) {
      o = cache.get(off);
      if (o) { cache.delete(off); cache.set(off, o); break; }
      let p = P + off, c = B[p++], t = c >> 4 & 7, size = c & 15, m = 16;
      while (c & 128) { c = B[p++]; size += (c & 127) * m; m *= 128; }
      if (t === 6) {
        c = B[p++]; let r = c & 127;
        while (c & 128) { c = B[p++]; r = (r + 1) * 128 + (c & 127); }
        chain.push(off, p, size); off -= r;
      } else if (t === 7) {
        const i = find(hex(B, p)); if (i < 0) throw Error('a delta without its base');
        chain.push(off, p + H, size); off = offs[i];
      } else { o = { type: TYPE[t], data: inflate(p, size) }; keep(off, o); break; }
    }
    while (chain.length) {
      const size = chain.pop(), p = chain.pop(), off = chain.pop();
      o = { type: o.type, data: patch(o.data, inflate(p, size)) };
      keep(off, o);
    }
    return o;
  }

  function patch(a, d) {
    let p = 0;
    const num = () => { let v = 0, m = 1, c; do { c = d[p++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
    if (num() !== a.length) throw Error('damaged object');
    const out = new Uint8Array(num()); let o = 0;
    while (p < d.length) {
      const c = d[p++];
      if (c & 128) {
        let f = 0, n = 0;
        if (c & 1) f = d[p++]; if (c & 2) f |= d[p++] << 8; if (c & 4) f |= d[p++] << 16; if (c & 8) f += d[p++] * 16777216;
        if (c & 16) n = d[p++]; if (c & 32) n |= d[p++] << 8; if (c & 64) n |= d[p++] << 16;
        n = n || 65536;
        out.set(a.subarray(f, f + n), o); o += n;
      } else { out.set(d.subarray(p, p + c), o); o += c; p += c; }
    }
    return out;
  }

  function get(id, type) {
    const i = find(id);
    if (i < 0) throw Error('object ' + id.slice(0, 10) + ' is not in this file');
    const o = at(offs[i]);
    if (type && o.type !== type) throw Error(id.slice(0, 10) + ' is a ' + o.type + ', not a ' + type);
    return o;
  }
  const raw = id => get(id, 'blob').data;

  function decode(b, enc) {
    if (enc) try { return new TextDecoder(enc).decode(b); } catch (e) { /* unknown name */ }
    try { return utf.decode(b); } catch (e) { return latin.decode(b); }
  }

  function person(s) {
    const m = /^(.*?) ?<([^>]*)>.*? (-?\d+) ([+-]\d+)$/.exec(s) || /^(.*?) ?<([^>]*)/.exec(s) || [0, s, ''];
    return { name: m[1].trim(), mail: m[2], time: +(m[3] || 0), zone: m[4] || '+0000' };
  }
  function headers(b) {
    let p = 0; const h = { parent: [] }; let key;
    while (p < b.length) {
      let e = b.indexOf(10, p); if (e < 0) e = b.length;
      if (e === p) { p++; break; }
      if (b[p] === 32) { p = e + 1; continue; }
      const s = b.indexOf(32, p); key = latin.decode(b.subarray(p, s));
      const v = b.subarray(s + 1, e);
      if (key === 'parent') h.parent.push(latin.decode(v)); else if (!(key in h)) h[key] = v;
      p = e + 1;
    }
    h.body = b.subarray(p);
    h.encoding = h.encoding && latin.decode(h.encoding);
    return h;
  }

  const commits = new Map();
  function commit(id) {
    let c = commits.get(id); if (c) return c;
    const h = headers(get(id, 'commit').data), e = h.encoding;
    const a = person(decode(h.author || new Uint8Array(), e)), k = person(decode(h.committer || new Uint8Array(), e));
    c = { id, tree: latin.decode(h.tree), parents: h.parent, author: a, committer: k, text: decode(h.body, e), signed: !!h.gpgsig };
    commits.set(id, c);
    return c;
  }
  /* parents that are really there: the end of a shallow history has ids of others */
  const parents = c => meta.shallow ? c.parents.filter(has) : c.parents;

  function tag(id) {
    const h = headers(get(id, 'tag').data);
    return { id, object: latin.decode(h.object), type: latin.decode(h.type), name: decode(h.tag), tagger: h.tagger ? person(decode(h.tagger)) : null, text: decode(h.body) };
  }
  function peel(id) {
    for (let i = 0; i < 20; i++) { const o = get(id); if (o.type !== 'tag') return { id, type: o.type }; id = tag(id).object; }
    throw Error('a tag of a tag of a tag');
  }

  function entries(id) {
    const b = get(id, 'tree').data, out = [];
    for (let p = 0; p < b.length;) {
      let mode = 0; while (b[p] !== 32) mode = mode * 8 + b[p++] - 48;
      const s = ++p; p = b.indexOf(0, p);
      out.push({ name: decode(b.subarray(s, p)), mode, id: hex(b, p + 1) }); p += 1 + H;
    }
    return out;
  }
  const isDir = m => (m & 61440) === 16384, isMod = m => (m & 61440) === 57344;
  /*@@*/

  /* one step down a tree, without unpacking the names we don't want */
  function step(id, name) {
    const b = get(id, 'tree').data, n = name.length;
    for (let p = 0; p < b.length;) {
      const s = p; p = b.indexOf(32, p) + 1; const e = b.indexOf(0, p);
      if (e - p === n) {
        let i = 0; while (i < n && b[p + i] === name[i]) i++;
        if (i === n) return { mode: parseInt(latin.decode(b.subarray(s, p - 1)), 8), id: hex(b, e + 1) };
      }
      p = e + 1 + H;
    }
    return null;
  }
  const enc = new TextEncoder();
  function bytesOf(name) { return enc.encode(name); }
  /* names that are not utf-8 were shown as latin1, so look for them that way too */
  function stepName(id, name) {
    const r = step(id, bytesOf(name)); if (r || !/[\x80-\uffff]/.test(name)) return r;
    const hit = entries(id).find(e => e.name === name);
    return hit ? { mode: hit.mode, id: hit.id } : null;
  }
  function entry(tree, path) {
    let e = { mode: 16384, id: tree };
    if (!path) return e;
    for (const part of path.split('/')) {
      if (!isDir(e.mode)) return null;
      e = stepName(e.id, part); if (!e) return null;
    }
    return e;
  }

  function resolve(rev) {
    if (!rev || rev === 'HEAD') {
      const h = meta.refs.find(r => r[1] === 'HEAD') || meta.refs.find(r => r[1] === meta.head) || meta.refs[0];
      if (!h) throw Error('there are no commits yet');
      return peel(h[0]).id;
    }
    for (const pre of ['refs/heads/', 'refs/tags/', 'refs/remotes/', 'refs/', '']) {
      const r = meta.refs.find(r => r[1] === pre + rev); if (r) return peel(r[0]).id;
    }
    const m = /^([0-9a-f]{4,64})([~^]*)$/.exec(rev.toLowerCase());
    if (m) {
      const c = prefix(m[1]).map(id => { try { return peel(id); } catch (e) { return {}; } }).filter(o => o.type === 'commit');
      if (c.length === 1 || (c.length && c[0].id === m[1])) {
        let id = c[0].id;
        for (const x of m[2]) { void x; const p = parents(commit(id)); if (!p.length) throw Error(rev + ' has no parent'); id = p[0]; }
        return id;
      }
      if (c.length) throw Error(rev + ' could be several commits');
    }
    throw Error('there is no ' + rev + ' in this file');
  }

  /* ---- the order of history: newest first, a child always before its parents
     as long as the clocks were right. The same as plain `git log`. ---- */

  function Heap() { this.a = []; this.n = 0; }
  Heap.prototype.push = function (time, v) {
    const a = this.a, x = { time, n: this.n++, v }; let i = a.length; a.push(x);
    while (i) { const p = (i - 1) >> 1; if (!before(x, a[p])) break; a[i] = a[p]; i = p; }
    a[i] = x;
  };
  Heap.prototype.pop = function () {
    const a = this.a, top = a[0], x = a.pop(); if (!a.length) return top.v;
    let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && before(a[c + 1], a[c])) c++; if (!before(a[c], x)) break; a[i] = a[c]; i = c; }
    a[i] = x; return top.v;
  };
  const before = (x, y) => x.time > y.time || (x.time === y.time && x.n < y.n);

  function Walk(tips) {
    const h = new Heap(), seen = new Set();
    const add = id => { if (!seen.has(id)) { seen.add(id); h.push(commit(id).committer.time, id); } };
    tips.forEach(add);
    return { add, next() { return h.a.length ? h.pop() : null; } };
  }

  const same = (a, b) => a === b || (!!a && !!b && a.id === b.id && a.mode === b.mode);

  const short = c => ({ id: c.id, parents: parents(c), author: c.author, time: c.committer.time, title: c.text.split('\n', 1)[0] });

  const walks = new Map();
  /* commits number `skip` to `skip + n`; with a path only the ones that changed it */
  async function log({ rev, path, skip = 0, n = 200, all }, tick) {
    const tips = all ? [...new Set(meta.refs.map(r => peel(r[0])).filter(o => o.type === 'commit').map(o => o.id))] : [resolve(rev)];
    const key = tips.join() + ' ' + (path || '');
    let w = walks.get(key);
    if (!w) {
      if (walks.size > 6) walks.delete(walks.keys().next().value);
      walks.set(key, w = { walk: Walk(tips), list: [], done: false, busy: Promise.resolve() });
    }
    const run = async () => {
      let looked = 0;
      while (!w.done && w.list.length < skip + n + 1) {
        const id = w.walk.next(); if (!id) { w.done = true; break; }
        const c = commit(id), ps = parents(c);
        if (!path) { w.list.push(id); ps.forEach(w.walk.add); }
        else {
          const e = entry(c.tree, path); let on = null, differs = !ps.length ? !!e : false, all = ps.length > 0;
          for (const p of ps) {
            const q = commit(p);
            if (q.tree === c.tree || same(e, entry(q.tree, path))) { if (!on) on = p; all = false; } else differs = true;
          }
          if (on) w.walk.add(on); else ps.forEach(w.walk.add);
          if (!on && differs) { void all; w.list.push(id); }
        }
        if (!(++looked & 63)) await tick(() => ({ looked }));
      }
    };
    const mine = w.busy.catch(() => {}).then(run); w.busy = mine; await mine;
    return { commits: w.list.slice(skip, skip + n).map(id => { const c = commit(id), s = short(c); if (path && !entry(c.tree, path)) s.gone = true; return s; }), more: w.list.length > skip + n, total: w.done ? w.list.length : null };
  }

  /* how many commits there are; also fills the cache */
  async function countAll(_, tick) {
    const w = Walk([...new Set(meta.refs.map(r => peel(r[0])).filter(o => o.type === 'commit').map(o => o.id))]);
    let n = 0, id; while ((id = w.next())) { n++; parents(commit(id)).forEach(w.add); if (!(n & 127)) await tick(); }
    return n;
  }
  /*@@*/

  /* ---- comparing ---- */

  function isBinary(b) { const e = Math.min(b.length, 8000); for (let i = 0; i < e; i++) if (!b[i]) return true; return false; }

  /* a last line without a line end is another line than the same one with it */
  function split(b) {
    if (!b.length) return [];
    const l = latin.decode(b).split('\n');
    if (l[l.length - 1] === '') l.pop(); else l[l.length - 1] += '\n\n';
    return l;
  }

  /* Which lines went (da) and which came (db). Myers, in linear space: find the
     middle of the shortest path from both ends, then do both halves. */
  /* `la` and `lb` are lines, or their numbers with a way to ask for the text */
  function marks(la, lb, known) {
    const da = new Uint8Array(la.length), db = new Uint8Array(lb.length);
    /* most versions of a file differ in a few lines: look at nothing else */
    let p = 0, q = 0; const least = Math.min(la.length, lb.length);
    while (p < least && la[p] === lb[p]) p++;
    while (q < least - p && la[la.length - 1 - q] === lb[lb.length - 1 - q]) q++;
    const num = known ? known.num : new Map(), nums = (l, e) => { if (known) return l.subarray(p, e); const r = new Int32Array(e - p); for (let i = p; i < e; i++) { let k = num.get(l[i]); if (k === undefined) num.set(l[i], k = num.size); r[i - p] = k; } return r; };
    const a = nums(la, la.length - q), b = nums(lb, lb.length - q);
    /* lines the other side does not have can't be part of a match */
    const ina = new Uint8Array(num.size), inb = new Uint8Array(num.size);
    for (const x of a) ina[x] = 1; for (const x of b) inb[x] = 1;
    const ia = [], ib = [];
    a.forEach((x, i) => inb[x] ? ia.push(i + p) : da[i + p] = 1); b.forEach((x, i) => ina[x] ? ib.push(i + p) : db[i + p] = 1);
    const A = Int32Array.from(ia, i => a[i - p]), C = Int32Array.from(ib, i => b[i - p]);
    const max = A.length + C.length + 3, vf = new Int32Array(2 * max + 1), vb = new Int32Array(2 * max + 1);
    const todo = [[0, A.length, 0, C.length]];
    while (todo.length) {
      let [a0, a1, b0, b1] = todo.pop();
      while (a0 < a1 && b0 < b1 && A[a0] === C[b0]) { a0++; b0++; }
      while (a0 < a1 && b0 < b1 && A[a1 - 1] === C[b1 - 1]) { a1--; b1--; }
      if (a0 === a1) { while (b0 < b1) db[ib[b0++]] = 1; continue; }
      if (b0 === b1) { while (a0 < a1) da[ia[a0++]] = 1; continue; }
      const [x, y] = middle(A, C, a0, a1, b0, b1, vf, vb, max);
      todo.push([x, a1, y, b1], [a0, x, b0, y]);
    }
    tidy(la, da, db, known && known.a); tidy(lb, db, da, known && known.b);
    return { da, db };
  }

  function middle(A, C, a0, a1, b0, b1, vf, vb, z) {
    /* diagonals are x - y; both searches use the same numbers, moved by z */
    const n = a1 - a0, m = b1 - b0, delta = n - m, odd = delta & 1, limit = 3000;
    vf[z + 1] = 0; vb[z + 1] = 0;
    for (let d = 0; ; d++) {
      for (let k = -d + 2 * Math.max(0, d - m); k <= d - 2 * Math.max(0, d - n); k += 2) {
        let x = k === -d || (k !== d && vf[z + k - 1] < vf[z + k + 1]) ? vf[z + k + 1] : vf[z + k - 1] + 1, y = x - k;
        while (x < n && y < m && A[a0 + x] === C[b0 + y]) { x++; y++; }
        vf[z + k] = x;
        const r = delta - k;
        if (odd && r >= -(d - 1) && r <= d - 1 && x + vb[z + r] >= n) return clip(a0 + x, b0 + y, a0, a1, b0, b1);
      }
      for (let k = -d + 2 * Math.max(0, d - m); k <= d - 2 * Math.max(0, d - n); k += 2) {
        let x = k === -d || (k !== d && vb[z + k - 1] < vb[z + k + 1]) ? vb[z + k + 1] : vb[z + k - 1] + 1, y = x - k;
        while (x < n && y < m && A[a1 - 1 - x] === C[b1 - 1 - y]) { x++; y++; }
        vb[z + k] = x;
        const r = delta - k;
        if (!odd && r >= -d && r <= d && x + vf[z + r] >= n) return clip(a1 - x, b1 - y, a0, a1, b0, b1);
      }
      if (d > limit) { /* too different to be worth more time: take the path that got furthest */
        let best = -1, bx = 0, by = 0;
        for (let k = -d + 2 * Math.max(0, d - m); k <= d - 2 * Math.max(0, d - n); k += 2) { const x = vf[z + k], y = x - k; if (x <= n && y <= m && x + y > best) { best = x + y; bx = x; by = y; } }
        return clip(a0 + bx, b0 + by, a0, a1, b0, b1);
      }
    }
  }
  /* never hand back the whole box, or the search would not end */
  function clip(x, y, a0, a1, b0, b1) {
    x = Math.max(a0, Math.min(a1, x)); y = Math.max(b0, Math.min(b1, y));
    if (x === a0 && y === b0) return [a0 + 1, b0]; if (x === a1 && y === b1) return [a1 - 1, b1];
    return [x, y];
  }
  /*@@*/

  /* A run of new lines can often sit in several places: `}\n\nfn b() {` is as
     true as `fn b() {..}\n\n`. Move it to where a person would put it: next to a
     change on the other side, else to where the indentation says a block starts. */
  function tidy(l, d, other, ask) {
    const n = l.length; let text = null; let i = 0, j = 0;
    const white = s => /^\s*$/.test(s), depth = s => { let w = 0; for (let i = 0; i < s.length && i < 200; i++) { const c = s.charCodeAt(i); if (c === 32) w++; else if (c === 9) w += 8 - w % 8; else break; } return w; };
    const cost = p => { /* how bad is it to cut between line p-1 and p */
      text = text || (ask ? ask() : i => l[i]);
      if (p >= n) return -20;
      if (p <= 0) return -20;
      let q = p, blanks = 0; while (q < n && white(text(q))) { q++; blanks++; if (blanks > 20) break; }
      let r = p - 1, up = 0; while (r >= 0 && white(text(r))) { r--; up++; if (up > 20) break; }
      const ind = q < n ? depth(text(q)) : 0, prev = r >= 0 ? depth(text(r)) : 0;
      let c = ind * 60 - 30 * (blanks + up) + (blanks ? 6 * blanks : 0);
      if (ind > prev) c += up || blanks ? 10 : -4; else if (ind < prev) { let s = q + 1; while (s < n && white(text(s))) s++; const nx = s < n ? depth(text(s)) : 0; c += nx > ind ? 24 : 23; if (up || blanks) c -= 6; }
      return c;
    };
    for (;;) {
      while (i < n && !d[i]) { while (j < other.length && other[j]) j++; i++; j++; }
      if (i >= n) return;
      let s = i, e = i; while (e < n && d[e]) e++;
      /* j is the place in the other file; how many changed lines stand there? */
      let js = j, meets = -1, lowest, size;
      const gap = j => { let k = j; while (k < other.length && other[k]) k++; return k; };
      do {
        size = e - s;
        while (s > 0 && l[s - 1] === l[e - 1]) {
          d[--s] = 1; d[--e] = 0; js--; while (js > 0 && other[js - 1]) js--;
          while (s > 0 && d[s - 1]) s--;
        }
        lowest = e; meets = gap(js) > js ? e : -1;
        while (e < n && l[s] === l[e]) {
          d[s++] = 0; d[e++] = 1; js = gap(js) + 1; while (e < n && d[e]) e++;
          if (gap(js) > js) meets = e;
        }
      } while (size !== e - s);
      let to = e;
      if (meets >= 0) to = meets;
      else if (lowest !== e) {
        let best = Infinity, from = Math.max(lowest, e - size - 1, e - 100);
        for (let p = from; p <= e; p++) { const c = cost(p) + cost(p - size); if (c <= best) { best = c; to = p; } }
      }
      while (e > to) { d[--s] = 1; d[--e] = 0; js--; while (js > 0 && other[js - 1]) js--; }
      i = e; j = gap(js);
    }
  }

  /* [a0, a1, b0, b1] for each run of changes */
  function runs(da, db) {
    const out = []; let i = 0, j = 0;
    while (i < da.length || j < db.length) {
      if (da[i] || db[j]) { const a = i, b = j; while (da[i]) i++; while (db[j]) j++; out.push([a, i, b, j]); } else { i++; j++; }
    }
    return out;
  }
  /*@@*/

  /* ---- two trees ---- */

  function diffTrees(a, b, tickless) {
    const out = [];
    const all = (id, pre, side) => { for (const e of entries(id)) { if (isDir(e.mode)) all(e.id, pre + e.name + '/', side); else out.push(side ? { path: pre + e.name, a: null, b: e } : { path: pre + e.name, a: e, b: null }); } };
    const key = e => isDir(e.mode) ? e.name + '/' : e.name;
    const go = (x, y, pre) => {
      if (x === y) return;
      const p = x ? entries(x) : [], q = new Map((y ? entries(y) : []).map(e => [key(e), e]));
      for (const e of p) {
        const k = key(e), f = q.get(k); q.delete(k);
        if (!f) { if (isDir(e.mode)) all(e.id, pre + e.name + '/', 0); else out.push({ path: pre + e.name, a: e, b: null }); }
        else if (isDir(e.mode)) go(e.id, f.id, pre + e.name + '/');
        else if (e.id !== f.id || e.mode !== f.mode) out.push({ path: pre + e.name, a: e, b: f });
      }
      for (const f of q.values()) { if (isDir(f.mode)) all(f.id, pre + f.name + '/', 1); else out.push({ path: pre + f.name, a: null, b: f }); }
    };
    void tickless;
    go(a, b, '');
    /* a file that became a link, or a module, went and came */
    const kinds = [];
    for (const c of out) {
      if (c.a && c.b && (c.a.mode & 61440) !== (c.b.mode & 61440)) c.retyped = true;
      kinds.push(c);
    }
    return kinds.sort((x, y) => x.path < y.path ? -1 : x.path > y.path ? 1 : 0);
  }

  /* how much of one file is in the other, 0 to 1: the bytes of the lines they share */
  const bags = new Map();
  function bag(id) {
    let m = bags.get(id); if (m) return m;
    const b = raw(id); m = new Map(); m.size0 = b.length;
    let h = 5381, n = 0;
    for (let i = 0; i < b.length; i++) {
      h = Math.imul(h, 33) ^ b[i]; n++;
      if (b[i] === 10 || n === 64) { m.set(h, (m.get(h) || 0) + n); h = 5381; n = 0; }
    }
    if (n) m.set(h, (m.get(h) || 0) + n);
    if (bags.size > 400) bags.clear();
    bags.set(id, m); return m;
  }
  function likeness(a, b) {
    const x = bag(a), y = bag(b), big = Math.max(x.size0, y.size0);
    if (!big || Math.min(x.size0, y.size0) / big < 0.5) return 0;
    let s = 0; for (const [k, n] of x) { const m = y.get(k); if (m) s += Math.min(n, m); }
    return s / big;
  }

  /* pair what went with what came. `only`: just this new path */
  function renames(list, only) {
    const gone = list.filter(c => !c.b && !isMod(c.a.mode)), came = list.filter(c => !c.a && !isMod(c.b.mode) && (!only || c.path === only));
    if (!gone.length || !came.length) return list;
    const used = new Set(), base = p => p.slice(p.lastIndexOf('/') + 1), kind = e => e.mode & 61440;
    const join = (g, c, s) => { used.add(g); c.a = g.a; c.from = g.path; c.like = s; };
    const byId = new Map(); for (const g of gone) { const l = byId.get(g.a.id); if (l) l.push(g); else byId.set(g.a.id, [g]); }
    for (const c of came) {
      const l = (byId.get(c.b.id) || []).filter(g => !used.has(g) && kind(g.a) === kind(c.b)); if (!l.length) continue;
      if (get(c.b.id).data.length === 0) continue;
      join(l.find(g => base(g.path) === base(c.path)) || l[0], c, 1);
    }
    let g = gone.filter(x => !used.has(x)); const c = came.filter(x => !x.a);
    if (g.length * c.length <= 40000) {
      /* a file that kept its name and moved is tried first, as git does */
      const names = new Map(); for (const x of g) { const k = base(x.path); names.set(k, names.has(k) ? null : x); }
      const count = new Map(); for (const y of c) count.set(base(y.path), (count.get(base(y.path)) || 0) + 1);
      for (const y of c) { const x = names.get(base(y.path)); if (x && !used.has(x) && count.get(base(y.path)) === 1 && kind(x.a) === kind(y.b)) { const s = likeness(x.a.id, y.b.id); if (s >= 0.75) join(x, y, s); } }
      g = g.filter(x => !used.has(x));
      const pairs = [];
      for (const y of c) { if (y.a) continue; for (const x of g) { if (kind(x.a) !== kind(y.b)) continue; const s = likeness(x.a.id, y.b.id); if (s >= 0.5) pairs.push([s, base(x.path) === base(y.path), x, y]); } }
      pairs.sort((p, q) => q[0] - p[0] || q[1] - p[1]);
      for (const [s, , x, y] of pairs) if (!used.has(x) && !y.a) join(x, y, s);
    }
    return list.filter(c => !used.has(c));
  }
  /*@@*/

  function counts(c) {
    if ((c.a && isMod(c.a.mode)) || (c.b && isMod(c.b.mode))) return { module: true, add: c.b ? 1 : 0, del: c.a ? 1 : 0 };
    if (c.a && c.b && c.a.id === c.b.id) return { add: 0, del: 0 };
    const a = c.a ? raw(c.a.id) : new Uint8Array(), b = c.b ? raw(c.b.id) : new Uint8Array();
    if (isBinary(a) || isBinary(b)) return { binary: true, add: 0, del: 0, was: a.length, now: b.length };
    if (!a.length || !b.length) return { add: split(b).length, del: split(a).length };
    const m = marks(split(a), split(b)); let add = 0, del = 0;
    for (const x of m.da) del += x; for (const x of m.db) add += x;
    return { add, del };
  }

  /* what a commit did, against one of its parents */
  async function changes({ id, against = 0, to }, tick) {
    const c = commit(resolve(id)), ps = parents(c);
    const base = to !== undefined ? commit(resolve(to)).tree : ps[against] ? commit(ps[against]).tree : null;
    const list = renames(diffTrees(base, c.tree));
    await tick();
    for (const f of list) { Object.assign(f, counts(f)); await tick(); }
    return { commit: { ...c, parents: ps, missing: c.parents.length - ps.length }, list, titles: ps.map(p => short(commit(p))), refs: refsAt(c.id) };
  }
  function refsAt(id) { return meta.refs.filter(r => r[1] !== 'HEAD' && r[1] !== 'refs/heads/HEAD').filter(r => { try { return peel(r[0]).id === id; } catch (e) { return false; } }).map(r => r[1]); }

  /* ---- blame ---- */

  const NEAR = 64;
  let spare = null;   // room for the lines of one version, made at the first blame
  async function blame({ rev, path }, tick) {
    const top = resolve(rev), e = entry(commit(top).tree, path);
    if (!e || isDir(e.mode)) throw Error(path + ' is not a file in this commit');
    const n = split(raw(e.id)).length, who = new Array(n).fill(null), h = new Heap(), waiting = new Map();
    const give = (id, path, blob, lines) => {
      if (!lines.length) return;
      let w = waiting.get(id); if (!w) { waiting.set(id, w = new Map()); h.push(commit(id).committer.time, id); }
      const k = path + '\n' + blob, x = w.get(k); if (x) x.lines = x.lines.concat(lines); else w.set(k, { path, blob, lines });
    };
    const all = []; for (let i = 0; i < n; i++) all.push(i, i);
    give(top, path, e.id, all);
    /* a number for each line, from two hashes of its bytes, and where the line ends. A version next to one
       already read differs in a few places, so only the lines between those are hashed */
    const num = new Map(), seen = new Map(), [room, stops] = spare || (spare = [new Int32Array(1 << 21), new Int32Array(1 << 21)]);
    const numbers = (id, near) => {
      let r = seen.get(id); if (r) return r;
      const b = raw(id), e = b.length, o = near && seen.get(near);
      let k = 0, head = 0, rest = 0, cut = 0, tail = e;
      if (o) {
        const a = o.bytes, most = Math.min(e, a.length);
        const bw = new DataView(b.buffer, b.byteOffset, e), aw = new DataView(a.buffer, a.byteOffset, a.length);
        let s = 0; while (s + 4 <= most && bw.getInt32(s) === aw.getInt32(s)) s += 4; while (s < most && b[s] === a[s]) s++;
        /* whole lines that both begin with */
        for (let lo = 0, hi = o.num.length; ;) { if (lo === hi) { head = lo; break; } const m = (lo + hi) >> 1; if (o.ends[m] <= s && a[o.ends[m] - 1] === 10) lo = m + 1; else hi = m; }
        cut = head ? o.ends[head - 1] : 0;
        let t = 0; const end = most - cut; while (t + 4 <= end && bw.getInt32(e - 4 - t) === aw.getInt32(a.length - 4 - t)) t += 4; while (t < end && b[e - 1 - t] === a[a.length - 1 - t]) t++;
        /* and that both end with: from the first line that starts inside the common end */
        let lo = head, hi = o.num.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if ((m ? o.ends[m - 1] : 0) > a.length - t) hi = m; else lo = m + 1; }
        if (lo < o.num.length) { rest = o.num.length - lo; tail = e - (a.length - o.ends[lo - 1]); }
        room.set(o.num.subarray(0, head)); stops.set(o.ends.subarray(0, head)); k = head;
      }
      let x = 5381, y = 52711, any = false;
      for (let i = cut; i <= tail; i++) {
        const c = i < tail ? b[i] : -1;
        if (c >= 0) { x = Math.imul(x, 33) ^ c; y = Math.imul(y ^ c, 0x01000193); any = true; }
        if (c === 10 || (c < 0 && any)) { const h = (x >>> 0) * 2097152 + (y >>> 11); let v = num.get(h); if (v === undefined) num.set(h, v = num.size); if (k === room.length) throw Error('too many lines'); room[k] = v; stops[k++] = c < 0 ? i : i + 1; x = 5381; y = 52711; any = false; }
      }
      if (rest) {
        if (k + rest > room.length) throw Error('too many lines');
        const from = o.num.length - rest, by = e - o.bytes.length;
        room.set(o.num.subarray(from), k);
        for (let i = from; i < o.num.length; i++) stops[k++] = o.ends[i] + by;
      }
      if (seen.size > 24) seen.delete(seen.keys().next().value);
      seen.set(id, r = { bytes: b, num: room.slice(0, k), ends: stops.slice(0, k) }); return r;
    };
    /* the text of single lines, for the few places where a diff asks how they look */
    const text = v => () => i => latin.decode(v.bytes.subarray(i ? v.ends[i - 1] : 0, v.ends[i]));
    let left = n, looked = 0;
    /* runs of lines with the same commit, of those that have one so far */
    const answer = () => {
      const out = [], about = {};
      for (let i = 0; i < n; i++) {
        const w = who[i], l = out[out.length - 1];
        if (!w) continue;
        if (l && l.at + l.n === i + 1 && l.id === w.id && l.path === w.path && l.line + l.n === w.line) l.n++; else out.push({ at: i + 1, n: 1, ...w });
        if (!about[w.id]) { const c = commit(w.id); about[w.id] = { ...short(c), older: parents(c).length > 0 }; }
      }
      return { runs: out, about };
    };
    while (h.a.length && left) {
      const id = h.pop(), c = commit(id), ps = parents(c), jobs = waiting.get(id); waiting.delete(id);
      for (const job of jobs.values()) {
        let { path, blob, lines } = job;
        /* a parent with the very same file takes it all */
        let whole = false; const from = [];
        for (const p of ps) {
          const q = commit(p).tree, x = q === c.tree ? { id: blob, mode: 33188 } : entry(q, path);
          if (x && x.id === blob) { give(p, path, blob, lines); whole = true; break; }
          from.push(x && !isDir(x.mode) && !isMod(x.mode) ? { p, path, id: x.id } : { p });
        }
        if (whole) continue;
        for (const f of from) {
          if (f.id || !lines.length) continue;
          const r = renames(diffTrees(commit(f.p).tree, c.tree), path).find(x => x.path === path);
          if (r && r.from) { f.path = r.from; f.id = r.a.id; }
        }
        const twin = from.find(f => f.id === blob);
        if (twin) { give(twin.p, twin.path, blob, lines); continue; }
        for (const f of from) {
          if (!f.id || !lines.length) continue;
          const v = numbers(blob), u = numbers(f.id, blob), a = u.num, b = v.num;
          /* no line that is left stands near what changed: they only move up or down, no diff needed */
          let head = 0, tail = 0; const least = Math.min(a.length, b.length);
          while (head < least && a[head] === b[head]) head++;
          while (tail < least - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
          const from = head - NEAR, to = b.length - tail + NEAR;
          let far = true; for (let i = 1; far && i < lines.length; i += 2) far = lines[i] < from || lines[i] >= to;
          if (far) {
            for (let i = 1; i < lines.length; i += 2) if (lines[i] >= to) lines[i] += a.length - b.length;
            give(f.p, f.path, f.id, lines); lines = []; continue;
          }
          const m = marks(a, b, { num, a: text(u), b: text(v) }), back = new Int32Array(b.length).fill(-1);
          for (let i = 0, j = 0; j < b.length;) { if (m.db[j]) j++; else if (m.da[i]) i++; else back[j++] = i++; }
          const pass = [], stay = [];
          for (let i = 0; i < lines.length; i += 2) { const o = back[lines[i + 1]]; if (o >= 0) pass.push(lines[i], o); else stay.push(lines[i], lines[i + 1]); }
          give(f.p, f.path, f.id, pass); lines = stay;
        }
        for (let i = 0; i < lines.length; i += 2) { who[lines[i]] = { id, path, line: lines[i + 1] + 1 }; left--; }
      }
      if (!(++looked & 15)) await tick(() => ({ looked, left, n, ...answer() }));
    }
    return answer();
  }
  /*@@*/

  function walkFiles(tree, pre, out) {
    for (const e of entries(tree)) { if (isDir(e.mode)) walkFiles(e.id, pre + e.name + '/', out); else out.push({ path: pre + e.name, mode: e.mode, id: e.id }); }
    return out;
  }
  const lists = new Map();
  function files(rev) {
    const t = commit(resolve(rev)).tree; let l = lists.get(t);
    if (!l) { if (lists.size > 8) lists.clear(); lists.set(t, l = walkFiles(t, '', [])); }
    return l;
  }

  return {
    open, resolve, commit, tag, peel, entry, entries, files, log, countAll, changes, blame, raw, decode, isBinary, split, marks, runs,
    diffTrees, renames, counts, refsAt, parents, isDir, isMod, has, prefix, short, get, get meta() { return meta; }, HEX,
  };
}
/*@@*/
