/* Colours for code. One pattern per family of languages, found from the file
   name. It guesses, as every small one does: it is here to help the eye. */
function Lang() {
  'use strict';
  const set = s => new Set(s.split(' '));
  const esc = s => s.replace(/[&<>"]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;');
  const DQ = '"[^"\\\\\\n]*(?:\\\\[\\s\\S][^"\\\\\\n]*)*"?', SQ = "'[^'\\\\\\n]*(?:\\\\[\\s\\S][^'\\\\\\n]*)*'?", BQ = '`[^`\\\\]*(?:\\\\[\\s\\S][^`\\\\]*)*`?';
  const CH = "'(?:\\\\[^\\n']+|[^\\\\'\\n])'", T3 = '"""[\\s\\S]*?(?:"""|$)|\'\'\'[\\s\\S]*?(?:\'\'\'|$)';
  const NUM = '\\b(?:0[xXbBoO][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)\\w*', WORD = '[A-Za-z_$][\\w$]*';
  const SL = '\\/\\/[^\\n]*', BL = '\\/\\*[\\s\\S]*?(?:\\*\\/|$)', HA = '#[^\\n]*';
  /* groups: 1 comment, 2 string, 3 number, 4 word, 5 mark, 6 name of a property */
  const lang = (comment, string, words, mark, prop) => ({
    re: new RegExp('(' + comment + ')|(' + string + ')|(' + NUM + ')|(' + WORD + ')|(' + (mark || '(?!)') + ')|(' + (prop || '(?!)') + ')', 'gm'), words: set(words) });
  const JS = 'as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface keyof let namespace new null of private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while yield';
  const RUST = 'Self as async await break const continue crate dyn else enum extern false fn for if impl in let loop macro_rules match mod move mut pub ref return self static struct super trait true type union unsafe use where while';
  const CC = 'alignas alignof auto bool break case catch char class const constexpr const_cast continue decltype default delete do double dynamic_cast else enum explicit export extern false final float for friend goto if inline int long mutable namespace new noexcept nullptr NULL operator override private protected public register reinterpret_cast return short signed sizeof static static_assert static_cast struct switch template this throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while in out inout uniform varying precision highp mediump lowp vec2 vec3 vec4 mat3 mat4 sampler2D';
  const GO = 'break case chan const continue default defer else fallthrough false for func go goto if import interface iota map nil package range return select struct switch true type var';
  const JV = 'abstract actor as assert async await base bool boolean break by byte case catch char checked class companion const constructor continue data def default defer deinit delegate do double dynamic else enum event explicit extends extension external false final finally float for foreach func fun function get guard if implements implicit import in init inline inner instanceof int interface internal is lateinit lazy let lock long namespace native new nil null object open operator out override package params private protected protocol public readonly record ref required rethrows return sealed self set short sizeof static string struct suspend super switch synchronized this throw throws trait transient true try type typealias typeof uint using val var virtual void volatile weak when where while with yield echo elseif endif endforeach require require_once include use';
  const PY = 'False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield';
  const RB = 'BEGIN END alias and begin break case class def defined? do else elsif end ensure extend false for if in include module next nil not or private protected public raise redo require require_relative rescue retry return self super then true undef unless until when while yield attr_accessor attr_reader attr_writer defmodule defp fn use';
  const SH = 'if then else elif fi for while until do done case esac in function return exit local export readonly declare unset shift set source alias eval exec trap break continue true false echo cd FROM RUN COPY ADD CMD ENTRYPOINT ENV ARG WORKDIR EXPOSE VOLUME USER ifeq ifneq ifdef ifndef endif include define endef param foreach process begin end switch throw try catch finally';
  const LU = 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while';
  const SQL = 'add all alter and as asc begin between by case check column commit constraint create cross database default delete desc distinct drop else end exists foreign from full function grant group having if in index inner insert into is join key left like limit not null offset on or order outer primary references replace returning right rollback select set table then transaction trigger union unique update using values view when where with';
  const HS = 'case class data default deriving do else forall if import in infix infixl infixr instance let module newtype of qualified then type where match with fun rec val open end begin function try raise and or not true false let! if! def theorem';
  const LS = 'def defn defmacro defun defvar defmethod fn lambda let if cond case when unless do loop recur ns require import quote nil true false setq progn set define begin';
  const D = {
    js: lang(SL + '|' + BL, DQ + '|' + SQ + '|' + BQ, JS, '@\\w+'),
    rust: lang(SL + '|' + BL, 'b?r#+"[\\s\\S]*?(?:"#+|$)|"[^"\\\\]*(?:\\\\[\\s\\S][^"\\\\]*)*"?|' + CH, RUST, "'[a-z_]\\w*|#!?\\[[^\\]\\n]*\\]"),
    c: lang(SL + '|' + BL, DQ + '|' + CH, CC, '^[ \\t]*#[ \\t]*\\w+(?:[ \\t]*<[^>\\n]*>)?'),
    go: lang(SL + '|' + BL, DQ + '|`[^`]*`?|' + CH, GO),
    jv: lang(SL + '|' + BL, T3 + '|' + DQ + '|' + SQ, JV, '@\\w+|<\\?(?:php)?|\\?>'),
    zig: lang(SL, DQ + '|\\\\\\\\[^\\n]*|' + CH, RUST + ' var comptime defer errdefer try catch orelse error null undefined switch and or usingnamespace test export inline noalias packed threadlocal volatile', '@\\w+'),
    py: lang(HA, T3 + '|' + DQ + '|' + SQ, PY, '@[\\w.]+'),
    rb: lang(HA, DQ + '|' + SQ, RB, ':[a-z_]\\w*|@{1,2}\\w+'),
    sh: lang('(?:^|(?<=[\\s;]))#[^\\n]*', '"[^"\\\\]*(?:\\\\[\\s\\S][^"\\\\]*)*"?|\'[^\']*\'?', SH, '\\$(?:\\w+|\\{[^}\\n]*\\}|\\([\\w-]+\\)|[@*#?$!])', '^[\\w.-]+(?=\\s*[:?+]?=)'),
    lua: lang('--\\[\\[[\\s\\S]*?(?:\\]\\]|$)|--[^\\n]*', DQ + '|' + SQ + '|\\[\\[[\\s\\S]*?(?:\\]\\]|$)', LU),
    sql: lang('--[^\\n]*|' + BL, DQ + '|' + SQ, SQL + ' ' + SQL.toUpperCase()),
    hs: lang('\\{-[\\s\\S]*?(?:-\\}|$)|--[^\\n]*|\\(\\*[\\s\\S]*?(?:\\*\\)|$)', DQ + '|' + CH, HS),
    lisp: lang(';[^\\n]*', '"[^"\\\\]*(?:\\\\[\\s\\S][^"\\\\]*)*"?', LS, ':[\\w-]+'),
    ini: lang('(?:^|(?<=\\s))[#;][^\\n]*', T3 + '|' + DQ + '|' + SQ, 'true false yes no on off null', '^\\s*\\[[^\\n]*\\]', '^\\s*[\\w."-]+(?=\\s*=)'),
    yaml: lang('(?:^|(?<=\\s))#[^\\n]*', DQ + '|(?<=[\\s\\[,{:])' + SQ, 'true false null yes no on off', '^---|[&*][\\w-]+(?=\\s)', '^[ \\t]*(?:- +)*[\\w./ $-]+(?=:(?:\\s|$))'),
    json: lang(SL + '|' + BL, '(?!"[^"\\\\\\n]*"\\s*:)' + DQ, 'true false null', '', '"[^"\\\\\\n]*"(?=\\s*:)'),
    css: lang(BL + '|' + SL, DQ + '|' + SQ, 'important', '@[\\w-]+|#[\\da-fA-F]{3,8}\\b|\\$[\\w-]+', '(?:--)?[\\w-]+(?=\\s*:[^\\n{]*(?:[;}]|$))'),
    html: lang('\x3c!--[\\s\\S]*?(?:-->|$)', '(?<==\\s*)(?:"[^"]*"?|\'[^\']*\'?)', '', '<[/!?]?[\\w:.-]+|\\/?>|&[#\\w]+;'),
    md: lang('^>[^\\n]*', '```[\\s\\S]*?(?:```|$)|`[^`\\n]+`', '', '^#{1,6} [^\\n]*|^\\s*(?:[-*+]|\\d+[.)]) ', '\\[[^\\]\\n]*\\]\\([^)\\n]*\\)|\\*\\*[^*\\n]+\\*\\*'),
    bat: lang('^\\s*(?:rem\\b|::)[^\\n]*|;[^\\n]*', DQ, SH + ' set goto call setlocal endlocal', '%\\w+%|:\\w+'),
    tex: lang('%[^\\n]*', '\\$[^$\\n]*\\$', '', '\\\\[a-zA-Z]+'),
  };
  D.html.plain = D.md.plain = D.tex.plain = true;
  const EXT = {};
  for (const [k, l] of Object.entries({
    js: 'js mjs cjs jsx ts tsx mts cts vue svelte', rust: 'rs ron', c: 'c h cc cpp cxx hpp hh hxx m mm ino glsl vert frag wgsl hlsl metal cu l y', go: 'go mod',
    jv: 'java kt kts scala cs swift dart groovy gradle php proto sol v sv vala fs fsx', zig: 'zig', py: 'py pyi pyw gyp bzl star', rb: 'rb rake gemspec ex exs cr podspec', sh: 'sh bash zsh fish mk cmake ps1 psm1 awk nix r pl pm tcl',
    lua: 'lua luau', sql: 'sql', hs: 'hs elm ml mli purs lean', lisp: 'lisp el clj cljs edn scm rkt', ini: 'toml ini cfg conf properties editorconfig gitconfig gitmodules desktop service lock', yaml: 'yml yaml',
    json: 'json jsonc json5 webmanifest map ipynb', css: 'css scss less', html: 'html htm xml svg xhtml plist csproj vcxproj xaml rss xsl', md: 'md markdown mdx', bat: 'bat cmd asm s ahk ah1 ah2', tex: 'tex sty cls',
  })) for (const e of l.split(' ')) EXT[e] = k;
  const NAME = { makefile: 'sh', dockerfile: 'sh', gnumakefile: 'sh', 'cmakelists.txt': 'sh', gemfile: 'rb', rakefile: 'rb', '.gitignore': 'sh', '.bashrc': 'sh', '.zshrc': 'sh', '.gitattributes': 'sh', build: 'py', workspace: 'py', configure: 'sh' };
  function of(path, text) {
    const n = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
    if (NAME[n]) return NAME[n];
    const e = n.includes('.') ? EXT[n.slice(n.lastIndexOf('.') + 1)] : null; if (e) return e;
    const m = /^#!.*?\b(python|ruby|node|bash|sh|zsh|perl|lua)/.exec((text || '').slice(0, 100));
    return m ? { python: 'py', ruby: 'rb', node: 'js', lua: 'lua' }[m[1]] || 'sh' : null;
  }
  const LONG = 4000;
  /* one piece of html per line */
  function paint(text, path) {
    const ls = text.split('\n'); if (ls[ls.length - 1] === '') ls.pop();
    const k = of(path, text), plain = !k || text.length > 3e6 || ls.some(l => l.length > LONG);
    const tidy = s => esc(s).replace(/\r$/, '').replace(/[\u202a-\u202e\u2066-\u2069]/g, c => '<i class=eol>[U+' + c.charCodeAt(0).toString(16).toUpperCase() + ']</i>');
    if (plain) return ls.map(l => l.length > LONG ? esc(l.slice(0, LONG)) + '<i class=cut> +' + (l.length - LONG).toLocaleString('en') + ' more characters</i>' : tidy(l));
    const L = D[k], re = L.re; re.lastIndex = 0;
    const out = []; let cur = '', at = 0, m;
    const put = (s, c) => {
      const p = s.split('\n');
      for (let i = 0; i < p.length; i++) {
        if (i) { out.push(cur); cur = ''; }
        const t = tidy(p[i]); if (t) cur += c ? '<b class=' + c + '>' + t + '</b>' : t;
      }
    };
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      let c = m[1] !== undefined ? 'c' : m[2] !== undefined ? 's' : m[3] !== undefined ? 'n' : m[5] !== undefined ? 'm' : m[6] !== undefined ? 'p' : '';
      if (!c) {
        if (L.plain) continue;
        const w = m[4];
        if (L.words.has(w)) c = 'k'; else { const n = text.charCodeAt(m.index + w.length); c = n === 40 || (n === 33 && k === 'rust') ? 'f' : w.length > 1 && w.charCodeAt(0) > 64 && w.charCodeAt(0) < 91 && k !== 'sh' ? 't' : ''; }
        if (!c) continue;
      }
      if (m.index > at) put(text.slice(at, m.index));
      put(m[0], c); at = m.index + m[0].length;
    }
    put(text.slice(at)); out.push(cur);
    out.length = ls.length;
    return out;
  }
  return { paint, of, esc };
}
/*@@*/

/* What the page may ask for. Answers are plain data; long questions are answered
   in slices, so that a newer one can stop them. */
function Desk(Core, Lang) {
  'use strict';
  const core = Core(), lang = Lang();
  const KIND = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/mp4' };
  const kind = p => KIND[p.slice(p.lastIndexOf('.') + 1).toLowerCase()] || '';
  const CHUNK = 200;
  const chunks = l => { const o = []; for (let i = 0; i < l.length; i += CHUNK) o.push(l.slice(i, i + CHUNK).join('\n')); return o; };
  const need = (rev, path) => { const id = core.resolve(rev), e = core.entry(core.commit(id).tree, path); if (!e) throw Error(path + ' is not in this commit'); return { id, e }; };
  return {
    open: ({ region }) => core.open(region),
    count: (_, tick) => core.countAll(_, tick),
    peeled: () => core.meta.refs.map(r => { try { return [core.peel(r[0]).id, r[1]]; } catch (e) { return [r[0], r[1]]; } }),
    log: core.log, changes: core.changes, blame: core.blame,
    at({ rev }) { const c = core.commit(core.resolve(rev)); return { ...core.short(c), refs: core.refsAt(c.id) }; },
    dir({ rev, path }) {
      const { id, e } = need(rev, path); if (!core.isDir(e.mode)) return { file: true, id };
      const list = core.entries(e.id).map(x => ({ name: x.name, id: x.id, mode: x.mode, kind: core.isDir(x.mode) ? 'dir' : core.isMod(x.mode) ? 'module' : x.mode === 40960 ? 'link' : 'file' }));
      const rank = x => x.kind === 'dir' ? 0 : 1;
      list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { numeric: true }));
      const r = list.find(x => /^readme\.(md|markdown)$/i.test(x.name) && x.kind === 'file') || list.find(x => /^readme(\.\w+)?$/i.test(x.name) && x.kind === 'file');
      return { id, list, readme: r ? { name: r.name, text: core.decode(core.raw(r.id)) } : null };
    },
    /* which commit touched each thing in a folder last */
    async last({ rev, path }, tick, post) {
      const { id, e } = need(rev, path), wait = new Map(core.entries(e.id).map(x => [x.name, x.id])), heap = [id], seen = new Set(heap);
      let looked = 0, found = {}, any = false;
      const treeAt = c => { const t = core.entry(core.commit(c).tree, path); return t && core.isDir(t.mode) ? t.id : null; };
      while (heap.length && wait.size) {
        let k = 0; for (let i = 1; i < heap.length; i++) if (core.commit(heap[i]).committer.time > core.commit(heap[k]).committer.time) k = i;
        const x = heap.splice(k, 1)[0], c = core.commit(x), ps = core.parents(c), mine = treeAt(x);
        const same = ps.find(p => core.commit(p).tree === c.tree || treeAt(p) === mine);
        if (!same && mine) {
          const old = ps.map(p => { const t = treeAt(p); return new Map(t ? core.entries(t).map(y => [y.name, y.id]) : []); });
          for (const y of core.entries(mine)) if (wait.get(y.name) === y.id && old.every(o => o.get(y.name) !== y.id)) { found[y.name] = core.short(c); wait.delete(y.name); any = true; }
        }
        for (const p of same ? [same] : ps) if (!seen.has(p)) { seen.add(p); heap.push(p); }
        if (!(++looked & 31)) await tick(any ? () => { const f = found; found = {}; any = false; return f; } : null);
      }
      return found;
    },
    file({ rev, path, older }) {
      const { id, e } = need(rev, path), o = older && core.entry(core.commit(core.resolve(older)).tree, path), was = o && !core.isDir(o.mode) && !core.isMod(o.mode) ? o.id : null;
      if (core.isDir(e.mode)) return { dir: true, id };
      if (core.isMod(e.mode)) return { module: e.id, id };
      const b = core.raw(e.id), out = { id, blob: e.id, mode: e.mode, size: b.length, kind: kind(path) };
      if (e.mode === 40960) return { ...out, link: core.decode(b) };
      if (core.isBinary(b)) return { ...out, binary: true, head: b.slice(0, 512) };
      const text = core.decode(b), l = lang.paint(text, path);
      if (/^version https:\/\/git-lfs/.test(text)) out.lfs = true;
      if (/\.(md|markdown)$/i.test(path)) out.text = text;
      if (was && was !== e.id && core.has(was)) { const o = core.raw(was); if (!core.isBinary(o)) { const m = core.marks(core.split(o), core.split(b)); out.fresh = core.runs(m.da, m.db).map(r => [r[2] + 1, r[3] - r[2]]); } }
      return { ...out, crlf: text.includes('\r\n'), lines: l.length, chunk: CHUNK, chunks: chunks(l), wide: l.reduce((m, x) => Math.max(m, x.length), 0) };
    },
    raw({ rev, path, id }) { return { data: core.raw(id || need(rev, path).e.id).slice(), kind: kind(path) }; },
    /* one file of a commit, as runs of lines */
    diff({ a, b, from, path, context = 3 }) {
      const A = a ? core.raw(a) : new Uint8Array(), Z = b ? core.raw(b) : new Uint8Array();
      if (core.isBinary(A) || core.isBinary(Z)) return { binary: true, kind: kind(path) };
      const sa = core.split(A), sb = core.split(Z), m = core.marks(sa, sb), rs = core.runs(m.da, m.db);
      const pa = lang.paint(core.decode(A), from || path), pb = lang.paint(core.decode(Z), path), hunks = [];
      const end = (l, i) => (l[i].endsWith('\n\n') ? 1 : 0) | (l[i].endsWith('\r') ? 2 : 0);
      for (const r of rs) {
        let h = hunks[hunks.length - 1];
        if (!h || r[0] - h.a1 > 2 * context) { const c = Math.min(context, r[0]); h = { a0: r[0] - c, b0: r[2] - c, a1: r[0] - c, lines: [] }; hunks.push(h); }
        for (let i = h.a1, j = r[2] - (r[0] - h.a1); i < r[0]; i++, j++) h.lines.push([' ', i + 1, j + 1, pb[j], 0]);
        const words = r[1] - r[0] === r[3] - r[2];
        for (let i = r[0]; i < r[1]; i++) h.lines.push(['-', i + 1, 0, pa[i], end(sa, i), words ? hint(sa[i], sb[r[2] + i - r[0]]) : null]);
        for (let j = r[2]; j < r[3]; j++) h.lines.push(['+', 0, j + 1, pb[j], end(sb, j), words ? hint(sb[j], sa[r[0] + j - r[2]]) : null]);
        h.a1 = r[1]; h.b1 = r[3];
      }
      for (const h of hunks) for (let k = 0; k < context && h.a1 < sa.length; k++) { h.lines.push([' ', h.a1 + 1, h.b1 + 1, pb[h.b1], 0]); h.a1++; h.b1++; }
      return { hunks, na: sa.length, nb: sb.length, crlf: sa.some(l => l.endsWith('\r')) !== sb.some(l => l.endsWith('\r')) };
      /* the part of a line that really changed, when the rest stayed */
      function hint(x, y) {
        if (x.length > 400 || y.length > 400) return null;
        const enc = s => { let l = s; try { l = decodeURIComponent(escape(s)); } catch (e) { /* not utf-8 */ } return l; };
        x = enc(x); y = enc(y);
        let p = 0, q = 0; const n = Math.min(x.length, y.length);
        while (p < n && x[p] === y[p]) p++; while (q < n - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++;
        const w = /\w/; while (p > 0 && w.test(x[p - 1])) p--; while (q > 0 && w.test(x[x.length - q])) q--;
        return x.length - p - q > 0 && (p + q) * 3 > x.length ? [p, x.length - q] : null;
      }
    },
    /* where a line was before the commit that last changed it */
    before({ id, path, line }) {
      const c = core.commit(id), ps = core.parents(c); if (!ps.length) return null;
      for (const p of ps) {
        let old = path, e = core.entry(core.commit(p).tree, path);
        if (!e) { const r = core.renames(core.diffTrees(core.commit(p).tree, c.tree), path).find(x => x.path === path); if (r && r.from) { old = r.from; e = r.a; } }
        if (!e || core.isDir(e.mode)) continue;
        const m = core.marks(core.split(core.raw(e.id)), core.split(core.raw(core.entry(c.tree, path).id)));
        const r = core.runs(m.da, m.db).filter(r => r[2] < line).pop();
        const n = !r ? line : line > r[3] ? line - r[3] + r[1] : Math.min(r[0] + line - r[2], Math.max(r[1], r[0] + 1));
        return { rev: p, path: old, line: Math.max(1, n) };
      }
      return null;
    },
    names({ rev, q, n = 60 }) {
      const all = core.files(rev); if (!q) return { list: all.slice(0, n).map(f => ({ path: f.path })), total: all.length };
      const w = q.toLowerCase().replace(/\s+/g, ''), hits = [];
      for (const f of all) {
        const p = f.path.toLowerCase(), base = p.lastIndexOf('/') + 1; let s = 0, at = [];
        const k = p.indexOf(w, base), g = k < 0 ? p.indexOf(w) : k;
        if (g >= 0) { s = (k >= 0 ? 1000 : 600) - (g === base ? 0 : 60) - p.length * .5; for (let i = 0; i < w.length; i++) at.push(g + i); }
        else { let i = p.length, j = w.length, run = 0; while (i-- && j) if (p[i] === w[j - 1]) { at.unshift(i); j--; s += (at[1] === i + 1 ? 12 : 0) + (i >= base ? 3 : 0) + (i === base || /[\/_.-]/.test(p[i - 1] || '/') ? 8 : 0); } void run; if (j) continue; s -= p.length * .3; }
        hits.push({ path: f.path, s, at });
      }
      hits.sort((a, b) => b.s - a.s); return { list: hits.slice(0, n), total: hits.length };
    },
    async grep({ rev, q, exact, word, max = 1000 }, tick) {
      const src = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), re = new RegExp(word ? '\\b' + src + '\\b' : src, exact ? 'g' : 'gi'), all = core.files(rev);
      let done = 0, total = 0, some = [];
      for (const f of all) {
        done++; if (core.isMod(f.mode) || f.mode === 40960) continue;
        const b = core.raw(f.id); if (b.length > 4e6 || core.isBinary(b)) continue;
        const t = core.decode(b), hits = []; let cut200 = false; re.lastIndex = 0; let m, line = 1, from = 0, n = 0;
        while ((m = re.exec(t))) {
          n++; for (let i = t.indexOf('\n', from); i >= 0 && i < m.index; i = t.indexOf('\n', from)) { line++; from = i + 1; }
          if (hits.length && hits[hits.length - 1].line === line) { hits[hits.length - 1].at.push([m.index - from, m[0].length]); continue; }
          if (hits.length >= 200) { cut200 = true; break; }
          let e = t.indexOf('\n', from); if (e < 0) e = t.length;
          const cut = Math.max(0, m.index - from - 80); hits.push({ line, text: t.slice(from + cut, Math.min(e, from + cut + 240)), cut, at: [[m.index - from, m[0].length]] });
        }
        if (n) { total += hits.length; some.push({ path: f.path, hits, more: cut200 }); }
        if (total >= max) break;
        await tick(() => { const s = some; some = []; return { files: s, done, of: all.length }; });
      }
      return { files: some, done, of: all.length, total, full: total >= max };
    },
    /* commits whose message, author or id has the words */
    async messages({ q, max = 200 }, tick) {
      const w = q.toLowerCase(), out = []; let skip = 0;
      for (;;) {
        const r = await core.log({ all: true, skip, n: 500 }, tick);
        for (const c of r.commits) if ((core.commit(c.id).text + '\n' + c.author.name + '\n' + c.author.mail + '\n' + c.id).toLowerCase().includes(w)) out.push(c);
        skip += 500; if (!r.more || out.length >= max) return out.slice(0, max);
      }
    },
    async pack({ rev, path }, tick) {
      const { e } = need(rev, path || ''), pre = path ? path + '/' : '', out = [];
      void e; for (const f of core.files(rev)) if (f.path.startsWith(pre) && !core.isMod(f.mode)) { out.push({ path: f.path.slice(pre.length), mode: f.mode, data: core.raw(f.id).slice() }); await tick(() => ({ files: out.length })); }
      return { files: out, time: core.commit(core.resolve(rev)).committer.time };
    },
  };
}
/*@@*/

/* Answers questions one slice at a time. `post` sends a message to the page. */
function Serve(Core, Lang, Desk, post) {
  'use strict';
  const desk = Desk(Core, Lang), gone = new Set(), ch = new MessageChannel(); let wake = null;
  ch.port1.onmessage = () => { const w = wake; wake = null; w.forEach(f => f()); };
  const rest = () => new Promise(f => { if (wake) wake.push(f); else { wake = [f]; ch.port2.postMessage(0); } });
  return async m => {
    if (m.cancel) { gone.add(m.cancel); return; }
    let t = performance.now(), told = t;
    const tick = async some => {
      const now = performance.now(); if (now - t < 12) return;
      if (some && now - told > 90) { told = now; post({ id: m.id, some: some() }); }
      await rest(); t = performance.now();
      if (gone.has(m.id)) throw Error('cancelled');
    };
    try {
      const r = await desk[m.do](m.with || {}, tick);
      post({ id: m.id, ok: r }, r && r.data ? [r.data.buffer] : []);
    } catch (e) { post({ id: m.id, error: String(e && e.message || e) }); }
    gone.delete(m.id);
  };
}
/*@@*/
