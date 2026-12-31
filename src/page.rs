//! Writes a file that is a web page and a git bundle at the same time.
//!
//! A bundle is a line of magic, a list of refs, an empty line and a pack. A pack
//! is a list of zlib streams. zlib may store bytes as they are, in runs of up to
//! 65,535 with 5 bytes in between. So the first object of the pack is a blob
//! that holds the page, stored, where a browser can read it:
//!
//! ```text
//! # v2 git bundle
//! <id> <meta/charset=latin1><body/hidden><!--      a legal ref name, and html
//! <id> refs/heads/main                             in the comment from here on
//!
//! PACK....                                         still in the comment
//! --><style>/*.....*/</style><script>..</script>   object 1, the page
//! <plaintext hidden>                               swallows everything after it
//! ....                                             the tables, the end of object 1
//! ....                                             the pack as git wrote it
//! ```
//!
//! The browser hands the rest back as text. In latin1 every byte is a character
//! of its own, except that html turns NUL into U+FFFD (there is no other way to
//! get one, so it can be undone) and CR and CRLF into LF (so there is a table).

use crate::hash::{adler32, Hasher};

/// Bytes a zlib block may store.
const BLOCK: usize = 65535;
/// The table of line ends is cut into blocks of this size: 00 80 FF 7F has no CR.
const EOL_BLOCK: usize = 32768;
/// Where the page may be cut in two. The 5 bytes land inside the comment.
const CUT: &[u8] = b"/*@@*/";

pub const MARKER: &str = "<meta/charset=latin1><body/hidden><!--";
const SHELL: &str = include_str!("../page/shell.html");
const CSS: &str = include_str!("../page/style.css");
const CORE: &str = include_str!("../page/core.js");
const LANG: &str = include_str!("../page/lang.js");
const TEXT: &str = include_str!("../page/text.js");
const UI: &str = include_str!("../page/ui.js");

pub struct Input<'a> {
    pub sha256: bool,
    /// `<id> <name>`, in the order they go into the file
    pub refs: &'a [(String, Vec<u8>)],
    pub title: &'a str,
    pub meta: &'a str,
    /// as `git pack-objects` wrote them
    pub pack: &'a [u8],
    pub idx: &'a [u8],
}

pub struct Output {
    pub bytes: Vec<u8>,
    pub page_id: String,
    pub objects: u32,
}

/// A ref name can hold neither blanks nor `~^:?*[\`, but it can hold `-->`.
/// Such a ref would end the comment and could then run as a script.
pub fn breaks_the_page(name: &[u8]) -> bool {
    has(name, b"-->") || has(name, b"--!>")
}

fn has(hay: &[u8], needle: &[u8]) -> bool {
    hay.windows(needle.len()).any(|w| w == needle)
}

fn entities(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_ascii_alphanumeric() || " .-_".contains(c) { c.to_string() } else { format!("&#{};", c as u32) })
        .collect()
}

/// The page as text, and the places where it may be cut.
pub fn shell(title: &str) -> (Vec<u8>, Vec<usize>) {
    let html = SHELL
        .replace("\r\n", "\n")
        .replace("{{TITLE}}", &entities(title))
        .replace("{{CSS}}", CSS)
        .replace("{{CORE}}", CORE)
        .replace("{{LANG}}", LANG)
        .replace("{{TEXT}}", TEXT)
        .replace("{{UI}}", UI)
        .replace("\r\n", "\n");
    let html = html.trim_end().as_bytes();
    let (mut out, mut cuts, mut i) = (Vec::with_capacity(html.len()), Vec::new(), 0);
    while i < html.len() {
        if html[i..].starts_with(CUT) {
            out.extend_from_slice(b"/*");
            cuts.push(out.len());
            out.extend_from_slice(b"*/");
            i += CUT.len();
        } else {
            out.push(html[i]);
            i += 1;
        }
    }
    (out, cuts)
}

fn stored(out: &mut Vec<u8>, data: &[u8], last: bool) {
    out.push(last as u8);
    out.extend_from_slice(&(data.len() as u16).to_le_bytes());
    out.extend_from_slice(&(!(data.len() as u16)).to_le_bytes());
    out.extend_from_slice(data);
}

/// One symbol per LF that is left once html has read the bytes:
/// 0 it was an LF, 1 it was a CR, 2 it was both. Three symbols to a letter.
fn line_ends(parts: &[&[u8]]) -> Vec<u8> {
    let mut sym = Vec::new();
    let mut cr = false;
    for p in parts {
        for &b in *p {
            match b {
                b'\n' if cr => {
                    *sym.last_mut().unwrap() = 2;
                    cr = false
                }
                b'\n' => sym.push(0u8),
                b'\r' => {
                    sym.push(1);
                    cr = true
                }
                _ => cr = false,
            }
        }
    }
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    sym.chunks(3)
        .map(|c| ABC[c.iter().enumerate().map(|(i, s)| (*s as usize) << (2 * i)).sum::<usize>()])
        .collect()
}

/// Names and places of the objects, out of the .idx file git wrote:
/// the number of objects, their ids in order, and where each one starts.
fn index(idx: &[u8], id_len: usize) -> Result<(u32, Vec<u8>), String> {
    let word = |at: usize| u32::from_be_bytes([idx[at], idx[at + 1], idx[at + 2], idx[at + 3]]);
    if !idx.starts_with(&[0xff, b't', b'O', b'c', 0, 0, 0, 2]) {
        return Err("git wrote a pack index this version does not know".into());
    }
    let n = word(8 + 255 * 4) as usize;
    let ids = 8 + 256 * 4;
    let offs = ids + n * id_len + n * 4;
    let mut out = (n as u32).to_be_bytes().to_vec();
    out.extend_from_slice(&idx[ids..ids + n * id_len]);
    for i in 0..n {
        let o = word(offs + i * 4);
        if o >> 31 == 1 {
            return Err("the pack is over 2 GB, no browser opens that. try --depth or --since".into());
        }
        out.extend_from_slice(&o.to_be_bytes());
    }
    Ok((n as u32, out))
}

pub fn write(inp: &Input) -> Result<Output, String> {
    let id_len = if inp.sha256 { 32 } else { 20 };
    let (html, cuts) = shell(inp.title);
    let (n, table) = index(inp.idx, id_len)?;
    let body = &inp.pack[12..inp.pack.len() - id_len];

    // the html, cut where it allows it
    let mut z = vec![0x78, 0x01];
    let mut start = 0;
    while start < html.len() {
        let end = cuts
            .iter()
            .copied()
            .chain([html.len()])
            .rev()
            .find(|&c| c > start && c - start <= BLOCK && !ends_comment((c - start) as u16))
            .ok_or("the page can't be cut")?;
        stored(&mut z, &html[start..end], false);
        start = end;
    }

    // meta, then the index; both behind <plaintext>
    let names: usize = inp.refs.iter().map(|r| r.0.len() + r.1.len() + 2).sum();
    let meta = inp.meta.replacen("\"v\":1", &format!("\"v\":1,\"page\":{}", html.len() + names + EOL_BLOCK), 1);
    let mut data = (meta.len() as u32).to_be_bytes().to_vec();
    data.extend_from_slice(meta.as_bytes());
    data.extend_from_slice(&table);
    let mut tail = Vec::with_capacity(data.len() + data.len() / 1000 + 16);
    let blocks = data.len().div_ceil(BLOCK);
    for (i, c) in data.chunks(BLOCK).enumerate() {
        stored(&mut tail, c, i + 1 == blocks);
    }

    let eol = line_ends(&[&tail, &[0; 4], body]);
    let count = (eol.len() + 12).div_ceil(EOL_BLOCK);

    // Adler-32 of the page follows the tables. It must not hold a line end, since
    // the table of line ends is part of what it sums up: try numbers until it fits.
    let (mut blob, mut sum, mut eols);
    let mut nonce = 0u32;
    loop {
        eols = format!("{count:08x}{nonce:04x}").into_bytes();
        eols.extend_from_slice(&eol);
        eols.resize(count * EOL_BLOCK, b' ');
        blob = html.clone();
        blob.extend_from_slice(&eols);
        blob.extend_from_slice(&data);
        sum = adler32(&blob).to_be_bytes();
        if !sum.contains(&b'\r') && !sum.contains(&b'\n') {
            break;
        }
        nonce += 1;
    }
    for c in eols.chunks(EOL_BLOCK) {
        stored(&mut z, c, false);
    }
    z.extend_from_slice(&tail);
    z.extend_from_slice(&sum);

    let mut h = Hasher::new(inp.sha256);
    h.update(format!("blob {}\0", blob.len()).as_bytes()).update(&blob);
    let page_id = crate::hash::hex(&h.finish());

    let mut out = Vec::with_capacity(z.len() + body.len() + 4096);
    if inp.sha256 {
        out.extend_from_slice(b"# v3 git bundle\n@object-format=sha256\n");
    } else {
        out.extend_from_slice(b"# v2 git bundle\n");
    }
    out.extend_from_slice(format!("{page_id} {MARKER}\n").as_bytes());
    let comment = out.len();
    for (id, name) in inp.refs {
        out.extend_from_slice(id.as_bytes());
        out.push(b' ');
        out.extend_from_slice(name);
        out.push(b'\n');
    }
    out.push(b'\n');
    let pack = out.len();
    let objects = n.checked_add(1).ok_or("too many objects")?;
    out.extend_from_slice(b"PACK\0\0\0\x02");
    out.extend_from_slice(&objects.to_be_bytes());
    let mut size = blob.len();
    let mut c = 0x30 | (size & 15) as u8;
    size >>= 4;
    while size > 0 {
        out.push(c | 0x80);
        c = (size & 127) as u8;
        size >>= 7;
    }
    out.push(c);
    out.extend_from_slice(&z[..7]);
    if breaks_the_page(&out[comment..]) {
        return Err("by bad luck the header holds an html comment end. please report this".into());
    }
    out.extend_from_slice(&z[7..]);
    out.extend_from_slice(body);
    let mut h = Hasher::new(inp.sha256);
    h.update(&out[pack..]);
    let sum = h.finish();
    out.extend_from_slice(&sum);
    Ok(Output { bytes: out, page_id, objects })
}

/// Would the 5 bytes in front of a block of this length hold a `*/`?
fn ends_comment(len: u16) -> bool {
    let mut five = Vec::new();
    stored(&mut five, &vec![0; len as usize], false);
    has(&five[..5], b"*/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_is_plain_ascii_and_closes_nothing_early() {
        let (html, cuts) = shell("x");
        let s = std::str::from_utf8(&html).unwrap();
        if let Some(i) = s.find(|c: char| !c.is_ascii()) {
            panic!("not ascii: ...{}", s[i..].chars().take(20).collect::<String>())
        }
        assert!(!s.contains('\r'));
        assert!(s.starts_with("-->"));
        assert!(s.ends_with("<plaintext hidden>"));
        assert_eq!(s.matches("<plaintext").count(), 1);
        assert_eq!(s.matches("<script").count(), s.matches("</script").count());
        assert_eq!(s.matches("<!--").count(), 0);
        let mut last = 0;
        for c in cuts.iter().copied().chain([html.len()]) {
            assert!(c - last < BLOCK, "no place to cut between {last} and {c}");
            last = c;
        }
    }

    #[test]
    fn titles_cannot_inject() {
        let (html, _) = shell("</title><script>alert(1)</script>\u{202e}");
        assert!(!has(&html, b"<script>alert"));
    }

    #[test]
    fn line_end_symbols() {
        // LF, CR, CRLF, CR CR LF = 0 1 2 1 2
        assert_eq!(line_ends(&[b"a\nb\rc\r\nd\r", b"\r\n"]), {
            let l = |v: usize| b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[v];
            vec![l(4 + 2 * 16), l(1 + 2 * 4)]
        });
    }

    #[test]
    fn refs_that_would_run() {
        assert!(breaks_the_page(b"refs/heads/--><script>alert(1)</script>"));
        assert!(breaks_the_page(b"refs/heads/--!><b>"));
        assert!(!breaks_the_page(b"refs/heads/<script>alert(1)</script>"));
    }
}
