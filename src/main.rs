//! your whole git repo in one html file.

mod hash;
mod keys;
mod page;

use std::ffi::{OsStr, OsString};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

const HELP: &str = "\
pocketrepo: your whole git repo in one html file

  pocketrepo                     this repository, into NAME.html
  pocketrepo path/to/repo        another one
  pocketrepo -o handover.html    choose the file

  --branch NAME    only this branch (and the tags on it). may be repeated
  --all            every ref: remote branches and notes too, not the stash
  --depth N        only the last N commits of each branch
  --since DATE     only commits after DATE, like 2024-01-01 or \"2 years ago\"
  --name NAME      the name on the page
  --anyway         write the file although something in it looks like a key
  --quiet          print nothing but errors
  --version, --help

double-click the file to read it. to work on it:

  git clone NAME.html NAME
";

#[derive(Default)]
struct Opt {
    dir: PathBuf,
    out: Option<PathBuf>,
    branches: Vec<String>,
    all: bool,
    depth: Option<u32>,
    since: Option<String>,
    name: Option<String>,
    anyway: bool,
    quiet: bool,
}

fn args() -> Result<Option<Opt>, String> {
    let mut o = Opt { dir: PathBuf::from("."), ..Default::default() };
    let mut dirs = 0;
    let mut it = std::env::args_os().skip(1);
    while let Some(a) = it.next() {
        let Some(s) = a.to_str().map(str::to_owned) else {
            o.dir = PathBuf::from(a);
            dirs += 1;
            continue;
        };
        let (flag, mut inline) = match s.split_once('=') {
            Some((f, v)) if f.starts_with("--") => (f.to_string(), Some(v.to_string())),
            _ => (s.clone(), None),
        };
        let mut value = || {
            inline.take().or_else(|| it.next().and_then(|v| v.into_string().ok())).ok_or(format!("{flag} needs a value"))
        };
        match flag.as_str() {
            "-h" | "--help" => {
                let _ = write!(std::io::stdout(), "{HELP}");
                return Ok(None);
            }
            "-V" | "--version" => {
                let _ = writeln!(std::io::stdout(), "pocketrepo {}", env!("CARGO_PKG_VERSION"));
                return Ok(None);
            }
            "-o" | "--output" => o.out = Some(PathBuf::from(value()?)),
            "-b" | "--branch" => o.branches.push(value()?),
            "--name" => o.name = Some(value()?),
            "--since" => o.since = Some(value()?),
            "--depth" => {
                let v = value()?;
                o.depth = Some(v.parse().ok().filter(|n| *n > 0).ok_or(format!("--depth takes a number, not {v}"))?)
            }
            "--all" => o.all = true,
            "--anyway" => o.anyway = true,
            "-q" | "--quiet" => o.quiet = true,
            f if f.starts_with('-') && f.len() > 1 => return Err(format!("unknown option {f}. try --help")),
            _ => {
                o.dir = PathBuf::from(a);
                dirs += 1
            }
        }
    }
    if dirs > 1 {
        return Err("one repository at a time".into());
    }
    if o.all && !o.branches.is_empty() {
        return Err("--all and --branch don't go together".into());
    }
    if o.depth.is_some() && o.since.is_some() {
        return Err("--depth and --since don't go together".into());
    }
    Ok(Some(o))
}

fn git(dir: &Path) -> Command {
    let mut c = Command::new("git");
    c.arg("-C").arg(dir).env("LC_ALL", "C").env("GIT_OPTIONAL_LOCKS", "0").env("GIT_NO_REPLACE_OBJECTS", "1");
    c
}

fn run<S: AsRef<OsStr>>(dir: &Path, a: &[S]) -> Result<Vec<u8>, String> {
    let out = git(dir).args(a).stdin(Stdio::null()).output().map_err(no_git)?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        Err(git_said(&out.stderr))
    }
}

fn no_git(e: std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::NotFound => "git is not installed, or not in the PATH".into(),
        _ => format!("could not start git: {e}"),
    }
}

fn git_said(err: &[u8]) -> String {
    let s = String::from_utf8_lossy(err);
    let line = s.lines().find(|l| l.starts_with("fatal:") || l.starts_with("error:")).or(s.lines().next()).unwrap_or("git failed");
    format!("git says: {}", line.trim_start_matches("fatal: ").trim_start_matches("error: "))
}

fn text(b: Vec<u8>) -> String {
    String::from_utf8_lossy(&b).trim_end_matches(['\n', '\r']).to_string()
}

/// Runs git with `input` on its stdin; the writer has its own thread so that
/// neither side waits for the other.
fn feed(dir: &Path, a: &[&str], input: Vec<u8>, each: impl FnMut(&mut dyn BufRead) -> Result<(), String>) -> Result<(), String> {
    talk(git(dir).args(a), input, each)
}

fn talk(c: &mut Command, input: Vec<u8>, mut each: impl FnMut(&mut dyn BufRead) -> Result<(), String>) -> Result<(), String> {
    let mut c = c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(no_git)?;
    let mut stdin = c.stdin.take().unwrap();
    let mut stderr = c.stderr.take().unwrap();
    let w = std::thread::spawn(move || drop(stdin.write_all(&input)));
    let e = std::thread::spawn(move || {
        let mut v = Vec::new();
        let _ = stderr.read_to_end(&mut v);
        v
    });
    let r = each(&mut BufReader::with_capacity(1 << 16, c.stdout.take().unwrap()));
    let _ = w.join();
    let err = e.join().unwrap_or_default();
    let ok = c.wait().map(|s| s.success()).unwrap_or(false);
    if !ok {
        return Err(git_said(&err));
    }
    r
}

/// A path as git printed it. Outside of Windows it can be any bytes.
#[cfg(unix)]
fn path(mut b: Vec<u8>) -> OsString {
    while b.last() == Some(&b'\n') {
        b.pop();
    }
    std::os::unix::ffi::OsStringExt::from_vec(b)
}
#[cfg(not(unix))]
fn path(b: Vec<u8>) -> OsString {
    text(b).into()
}

/// Git builds a pack in its object folder and then moves it. That fails when the repository is on another drive than `own`, or may
/// only be read. So git gets `own` as its object folder, and looks for what it needs in the one of the repository.
fn only_read(dir: &Path, own: &Path) -> Result<Command, String> {
    std::fs::create_dir(own).map_err(|e| format!("could not make {}: {e}", own.display()))?;
    let objects = path(run(dir, &["rev-parse", "--path-format=absolute", "--git-path", "objects"])?);
    // it goes into a list, where a name with the sign between two entries needs quotes
    let between = if cfg!(windows) { ";" } else { ":" };
    let mut from = match objects.to_str() {
        Some(o) if o.contains(between) => format!("\"{}\"", o.replace('\\', "\\\\").replace('"', "\\\"")).into(),
        _ => objects,
    };
    if let Some(more) = std::env::var_os("GIT_ALTERNATE_OBJECT_DIRECTORIES") {
        from.push(between);
        from.push(more);
    }
    let mut c = git(dir);
    c.env("GIT_OBJECT_DIRECTORY", own).env("GIT_ALTERNATE_OBJECT_DIRECTORIES", from);
    Ok(c)
}

/// The ids git finds for these names, in one go.
fn answers(dir: &Path, names: impl Iterator<Item = String>) -> Result<Vec<Option<String>>, String> {
    let ask: String = names.map(|n| n + "\n").collect();
    let mut out = Vec::new();
    feed(dir, &["cat-file", "--batch-check=%(objectname)"], ask.into_bytes(), |r| {
        for l in r.lines() {
            let l = l.map_err(|e| e.to_string())?;
            out.push(if l.contains(' ') { None } else { Some(l) });
        }
        Ok(())
    })?;
    Ok(out)
}

/// A folder of our own that goes away with us.
struct Temp(PathBuf);
impl Temp {
    fn new() -> Result<Temp, String> {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let p = std::env::temp_dir().join(format!("pocketrepo-{}-{t}", std::process::id()));
        std::fs::create_dir(&p).map_err(|e| format!("could not make {}: {e}", p.display()))?;
        Ok(Temp(p))
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn json(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' | '\\' => {
                o.push('\\');
                o.push(c)
            }
            c if (c as u32) < 32 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o + "\""
}

/// Names from a repository can hold colours and other orders to a terminal.
fn tame(s: &str) -> String {
    s.chars().map(|c| if c.is_control() || ('\u{202a}'..='\u{202e}').contains(&c) || ('\u{2066}'..='\u{2069}').contains(&c) { '?' } else { c }).collect()
}

fn size(n: usize) -> String {
    match n {
        0..=999 => format!("{n} bytes"),
        1000..=999_999 => format!("{:.0} kB", n as f64 / 1e3),
        _ => format!("{:.1} MB", n as f64 / 1e6),
    }
}

fn count(n: usize, one: &str) -> String {
    let s = n.to_string();
    let mut o = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            o.push(',')
        }
        o.push(c)
    }
    format!("{o} {one}{}", if n == 1 { "" } else if one.ends_with("ch") { "es" } else { "s" })
}

type Ref = (String, Vec<u8>);

fn read_refs(dir: &Path) -> Result<Vec<Ref>, String> {
    Ok(run(dir, &["for-each-ref", "--format=%(objectname) %(refname)"])?
        .split(|b| *b == b'\n')
        .filter_map(|l| {
            let sp = l.iter().position(|b| *b == b' ')?;
            Some((String::from_utf8_lossy(&l[..sp]).into(), l[sp + 1..].strip_suffix(b"\r").unwrap_or(&l[sp + 1..]).to_vec()))
        })
        .collect())
}

fn name_of(dir: &Path) -> String {
    let top = run(dir, &["rev-parse", "--path-format=absolute", "--git-common-dir"]).map(text).unwrap_or_default();
    let p = PathBuf::from(top);
    let last = |p: &Path| p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let mut n = last(&p);
    if n == ".git" {
        n = p.parent().map(last).unwrap_or_default();
    } else if p.components().any(|c| c.as_os_str() == ".git") {
        // a submodule keeps its .git elsewhere; its folder has the better name
        n = run(dir, &["rev-parse", "--show-toplevel"]).map(|t| last(Path::new(&text(t)))).unwrap_or(n);
    }
    let n = n.strip_suffix(".git").unwrap_or(&n).to_string();
    if n.is_empty() {
        "repository".into()
    } else {
        n
    }
}

fn look_for_keys(dir: &Path, tips: &str) -> Result<Vec<String>, String> {
    let mut path_of = std::collections::HashMap::new();
    let mut ids = Vec::new();
    feed(dir, &["-c", "core.quotePath=false", "rev-list", "--objects", "--stdin"], tips.into(), |r| {
        let mut l = Vec::new();
        while r.read_until(b'\n', &mut l).unwrap_or(0) > 0 {
            let s = String::from_utf8_lossy(&l);
            if let Some((id, p)) = s.trim_end().split_once(' ') {
                if !p.is_empty() {
                    ids.extend_from_slice(id.as_bytes());
                    ids.push(b'\n');
                    path_of.insert(id.to_string(), p.to_string());
                }
            }
            l.clear();
        }
        Ok(())
    })?;
    let mut small = Vec::new();
    let mut found = Vec::new();
    feed(dir, &["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], ids, |r| {
        let mut l = String::new();
        while r.read_line(&mut l).unwrap_or(0) > 0 {
            let f: Vec<&str> = l.split_whitespace().collect();
            if f.len() == 3 && f[1] == "blob" {
                if let Some(what) = path_of.get(f[0]).and_then(|p| keys::odd_name(p)) {
                    found.push(format!("{}  ({what})", tame(&path_of[f[0]])));
                } else if f[2].parse::<usize>().is_ok_and(|n| n < 1 << 20) {
                    small.extend_from_slice(f[0].as_bytes());
                    small.push(b'\n');
                }
            }
            l.clear();
        }
        Ok(())
    })?;
    feed(dir, &["cat-file", "--batch"], small, |r| {
        let mut l = String::new();
        let mut data = Vec::new();
        while r.read_line(&mut l).unwrap_or(0) > 0 {
            let f: Vec<&str> = l.split_whitespace().collect();
            let n: usize = f.get(2).and_then(|n| n.parse().ok()).ok_or("git cat-file gave an answer I don't understand")?;
            data.resize(n + 1, 0);
            r.read_exact(&mut data).map_err(|e| e.to_string())?;
            if let Some((what, line)) = keys::odd_text(&data[..n]) {
                found.push(format!("{}:{line}  ({what}, object {})", tame(&path_of[f[0]]), &f[0][..8]));
            }
            l.clear();
        }
        Ok(())
    })?;
    found.sort();
    found.dedup();
    Ok(found)
}

fn work(o: Opt) -> Result<(), String> {
    let say = |s: String| {
        if !o.quiet {
            // whoever reads this may have left already, as in `pocketrepo | head -1`
            let _ = writeln!(std::io::stdout(), "{s}");
        }
    };
    if !o.dir.is_dir() {
        return Err(format!("{} is not a folder", o.dir.display()));
    }
    run(&o.dir, &["rev-parse", "--git-dir"])?;
    let temp = Temp::new()?;
    let name = o.name.clone().unwrap_or_else(|| name_of(&o.dir));
    let sha256 = run(&o.dir, &["rev-parse", "--show-object-format"]).map(text).unwrap_or_default() == "sha256";
    let head = run(&o.dir, &["symbolic-ref", "-q", "HEAD"]).map(text).ok();
    let head_id = run(&o.dir, &["rev-parse", "-q", "--verify", "HEAD^{commit}"]).map(text).ok();

    let bare = run(&o.dir, &["rev-parse", "--is-bare-repository"]).map(text).unwrap_or_default() == "true";
    if !bare {
        let n = run(&o.dir, &["status", "--porcelain", "--untracked-files=no"]).unwrap_or_default().split(|b| *b == b'\n').filter(|l| !l.is_empty()).count();
        if n > 0 {
            say(format!("note: {} not committed, so not in the file", if n == 1 { "1 changed file is".into() } else { format!("{n} changed files are") }));
        }
    }

    // which refs
    let mut refs = read_refs(&o.dir)?;
    let mut head_line = head_id.clone();
    if !o.branches.is_empty() {
        let mut keep = Vec::new();
        for b in &o.branches {
            let hit = [format!("refs/heads/{b}"), format!("refs/remotes/{b}"), format!("refs/remotes/origin/{b}")];
            let r = hit.iter().find_map(|h| refs.iter().find(|r| r.1 == h.as_bytes())).ok_or(format!("there is no branch {b}"))?;
            keep.push((r.0.clone(), format!("refs/heads/{}", b.strip_prefix("origin/").unwrap_or(b)).into_bytes()));
        }
        for (id, _) in &keep.clone() {
            let tags = run(&o.dir, &["for-each-ref", "--merged", id, "--format=%(refname)", "refs/tags"])?;
            let tags: Vec<&[u8]> = tags.split(|b| *b == b'\n').collect();
            for r in &refs {
                if tags.contains(&r.1.as_slice()) && !keep.contains(r) {
                    keep.push(r.clone())
                }
            }
        }
        if !head.as_ref().is_some_and(|h| keep.iter().any(|r| r.1 == h.as_bytes())) {
            head_line = Some(keep[0].0.clone());
        }
        refs = keep;
    } else {
        refs.retain(|r| {
            r.1.starts_with(b"refs/heads/") || r.1.starts_with(b"refs/tags/") || (o.all && r.1 != b"refs/stash")
        });
    }
    let head = head.filter(|h| refs.iter().any(|r| r.1 == h.as_bytes())).or_else(|| {
        o.branches.first().map(|_| String::from_utf8_lossy(&refs[0].1).to_string())
    });
    let (bad, mut refs): (Vec<Ref>, Vec<Ref>) = refs.into_iter().partition(|r| page::breaks_the_page(&r.1));
    for r in &bad {
        say(format!("left out: {} (its name would end the html comment it stands in)", tame(&String::from_utf8_lossy(&r.1))));
    }
    // git clone reads the list backwards and takes the first branch that fits HEAD
    let is_head = |r: &Ref| head.as_ref().is_some_and(|h| r.1 == h.as_bytes());
    refs.sort_by_key(|r| (!r.1.starts_with(b"refs/tags/"), is_head(r)));
    if let Some(id) = &head_line {
        refs.insert(0, (id.clone(), b"HEAD".to_vec()));
    }

    // a part of the history is a shallow clone, made on the side
    let mut dir = o.dir.clone();
    let mut shallow = run(&o.dir, &["rev-parse", "--is-shallow-repository"]).map(text).unwrap_or_default() == "true";
    if o.depth.is_some() || o.since.is_some() {
        let from = std::fs::canonicalize(&o.dir).map_err(|e| e.to_string())?;
        // Windows spells it \\?\C:\..., git does not know that
        let from = from.to_string_lossy().trim_start_matches(r"\\?\").to_string();
        dir = temp.0.join("part.git");
        std::fs::create_dir(&dir).map_err(|e| e.to_string())?;
        run(&dir, &["init", "-q", "--bare", if sha256 { "--object-format=sha256" } else { "--object-format=sha1" }])?;
        let how = match (&o.depth, &o.since) {
            (Some(n), _) => format!("--depth={n}"),
            (_, Some(d)) => format!("--shallow-since={d}"),
            _ => unreachable!(),
        };
        let branches: Vec<&Ref> = refs.iter().filter(|r| !r.1.starts_with(b"refs/tags/")).collect();
        let mut a = vec!["fetch".to_string(), "-q".into(), "--no-tags".into(), how, from];
        for (i, r) in branches.iter().enumerate() {
            a.push(format!("+{}:refs/part/{i}", if r.1 == b"HEAD" { "HEAD".into() } else { r.0.clone() }));
        }
        let out = git(&dir).args(["-c", "uploadpack.allowAnySHA1InWant=true"]).args(&a).env("GIT_CONFIG_COUNT", "1").env("GIT_CONFIG_KEY_0", "uploadpack.allowAnySHA1InWant").env("GIT_CONFIG_VALUE_0", "true").output().map_err(no_git)?;
        if !out.status.success() {
            return Err(git_said(&out.stderr));
        }
        // tags that point into the part come along; annotated ones need their object
        let tags: Vec<&Ref> = refs.iter().filter(|r| r.1.starts_with(b"refs/tags/")).collect();
        let peeled = answers(&o.dir, tags.iter().map(|r| format!("{}^{{commit}}", r.0)))?;
        let here = answers(&dir, peeled.iter().map(|p| p.clone().unwrap_or("0".into())))?;
        let mut keep: Vec<Ref> = refs.iter().filter(|r| !r.1.starts_with(b"refs/tags/")).cloned().collect();
        for (i, r) in tags.iter().enumerate() {
            let (Some(c), Some(_)) = (&peeled[i], &here[i]) else { continue };
            if *c != r.0 {
                let obj = run(&o.dir, &["cat-file", "tag", &r.0])?;
                feed(&dir, &["hash-object", "-t", "tag", "-w", "--stdin"], obj, |r| {
                    r.read_to_end(&mut Vec::new()).map(|_| ()).map_err(|e| e.to_string())
                })?;
            }
            keep.insert(1, (*r).clone());
        }
        refs = keep;
        shallow = run(&dir, &["rev-parse", "--is-shallow-repository"]).map(text).unwrap_or_default() == "true";
    }

    let mut tips: Vec<&str> = refs.iter().map(|r| r.0.as_str()).collect();
    tips.sort_unstable();
    tips.dedup();
    let tips = tips.join("\n") + "\n";
    let all_tips = tips.clone();
    let empty = refs.is_empty();

    if !empty {
        let found = look_for_keys(&dir, &tips)?;
        if !found.is_empty() {
            let many = found.len();
            for f in found.iter().take(12) {
                eprintln!("  {f}")
            }
            if many > 12 {
                eprintln!("  and {} more", many - 12)
            }
            let what = if many == 1 { "this looks like a key or a secret".into() } else { format!("these {many} look like keys or secrets") };
            if !o.anyway {
                return Err(format!("{what}. whoever gets the file can read it, also when a later commit deleted it.\nnothing was written. if that is fine: pocketrepo --anyway"));
            }
            eprintln!("{what}. writing the file anyway, as you asked");
        }
    }

    // the pack, the way git makes it
    let base = temp.0.join("p");
    let base_s = base.to_string_lossy().to_string();
    let mut id = String::new();
    // one pack, also for people who told git to write several small ones
    let make = ["-c", "pack.packSizeLimit=0", "pack-objects", "--revs", "--delta-base-offset", "--index-version=2", "-q", &base_s];
    talk(only_read(&dir, &temp.0.join("objects"))?.args(make), if empty { Vec::new() } else { tips.into_bytes() }, |r| {
        r.read_to_string(&mut id).map(|_| ()).map_err(|e| e.to_string())
    })?;
    let id = id.trim();
    let load = |ext: &str| std::fs::read(format!("{base_s}-{id}.{ext}")).map_err(|e| format!("could not read the pack: {e}"));
    let (pack, idx) = (load("pack")?, load("idx")?);

    let list: Vec<String> = refs.iter().map(|r| format!("[{},{}]", json(&r.0), json(&String::from_utf8_lossy(&r.1)))).collect();
    let desc = std::fs::read_to_string(PathBuf::from(run(&o.dir, &["rev-parse", "--path-format=absolute", "--git-common-dir"]).map(text)?).join("description")).unwrap_or_default();
    let desc = if desc.starts_with("Unnamed repository") { "" } else { desc.trim() };
    let meta = format!(
        "{{\"v\":1,\"by\":\"pocketrepo {}\",\"name\":{},\"about\":{},\"hash\":\"{}\",\"head\":{},\"shallow\":{shallow},\"left\":{},\"refs\":[{}]}}",
        env!("CARGO_PKG_VERSION"),
        json(&name),
        json(desc),
        if sha256 { "sha256" } else { "sha1" },
        head.as_deref().map(json).unwrap_or("null".into()),
        bad.len(),
        list.join(",")
    );
    let file = page::write(&page::Input { sha256, refs: &refs, title: &name, meta: &meta, pack: &pack, idx: &idx })?;

    let safe: String = name.chars().map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { '-' } else { c }).collect();
    let out = o.out.clone().unwrap_or_else(|| PathBuf::from(format!("{safe}.html")));
    if let Ok(mut f) = std::fs::File::open(&out) {
        let mut b = [0; 16];
        let n = f.read(&mut b).unwrap_or(0);
        if n > 0 && &b[..n] != b"# v2 git bundle\n" && &b[..n] != b"# v3 git bundle\n" {
            return Err(format!("{} exists and is not a pocketrepo. choose another name with -o", out.display()));
        }
    }
    let part = PathBuf::from(format!("{}.part", out.display()));
    let wrote = std::fs::write(&part, &file.bytes).and_then(|_| std::fs::rename(&part, &out));
    if let Err(e) = wrote {
        let _ = std::fs::remove_file(&part);
        return Err(format!("could not write {}: {e}", out.display()));
    }

    let mut commits = String::from("0");
    if !empty {
        // a tag may name a file; rev-list passes over it
        feed(&dir, &["rev-list", "--count", "--stdin"], all_tips.into_bytes(), |r| {
            commits.clear();
            r.read_to_string(&mut commits).map(|_| ()).map_err(|e| e.to_string())
        })?;
    }
    let commits = commits.trim().parse().unwrap_or(0);
    let kind = |p: &[u8]| refs.iter().filter(|r| r.1.starts_with(p)).count();
    say(format!(
        "{}  {}: {}, {}, {}",
        out.display(),
        size(file.bytes.len()),
        count(commits, "commit"),
        count(kind(b"refs/heads/"), "branch"),
        count(kind(b"refs/tags/"), "tag")
    ));
    if shallow {
        say("double-click it to read it. part of the history is missing, so git clone will refuse it".into());
    } else if empty {
        say("there are no commits yet, so there is not much to see".into());
    } else {
        say(format!("double-click it to read it, or: git clone {} {}", quote(&out.to_string_lossy()), quote(&safe)));
    }
    if file.bytes.len() > 100_000_000 {
        say("that is a lot for a browser. --depth or --since make it smaller".into());
    }
    let _ = (file.page_id, file.objects);
    Ok(())
}

fn quote(s: &str) -> String {
    if s.chars().all(|c| c.is_alphanumeric() || "/\\.-_:~".contains(c)) {
        s.into()
    } else {
        format!("\"{s}\"")
    }
}

fn main() -> ExitCode {
    match args().and_then(|o| o.map_or(Ok(()), work)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("pocketrepo: {e}");
            ExitCode::FAILURE
        }
    }
}
