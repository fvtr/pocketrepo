//! Looks for things that should not be sent to other people.

pub fn odd_name(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    let sample = ["example", "sample", "template", "dist", "test", "default"].iter().any(|w| name.contains(w));
    if (name == ".env" || name.starts_with(".env.")) && !sample {
        return Some("environment file");
    }
    if ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"].contains(&name.as_str()) {
        return Some("ssh key by its name");
    }
    if [".p12", ".pfx", ".jks", ".keystore", ".kdbx"].iter().any(|e| name.ends_with(e)) {
        return Some("key store");
    }
    if name == ".netrc" || name == "_netrc" {
        return Some("saved logins");
    }
    None
}

type Test = fn(u8) -> bool;
fn alnum(b: u8) -> bool {
    b.is_ascii_alphanumeric()
}
fn upper(b: u8) -> bool {
    b.is_ascii_uppercase() || b.is_ascii_digit()
}
fn word(b: u8) -> bool {
    alnum(b) || b == b'_' || b == b'-'
}

const TOKENS: &[(&str, usize, Test, &str)] = &[
    ("AKIA", 16, upper, "AWS access key"),
    ("ghp_", 36, alnum, "GitHub token"),
    ("gho_", 36, alnum, "GitHub token"),
    ("ghs_", 36, alnum, "GitHub token"),
    ("ghu_", 36, alnum, "GitHub token"),
    ("github_pat_", 60, word, "GitHub token"),
    ("glpat-", 20, word, "GitLab token"),
    ("xoxb-", 24, word, "Slack token"),
    ("xoxp-", 24, word, "Slack token"),
    ("sk_live_", 20, alnum, "Stripe key"),
    ("rk_live_", 20, alnum, "Stripe key"),
    ("AIza", 35, word, "Google API key"),
    ("npm_", 36, alnum, "npm token"),
    ("sk-ant-", 40, word, "Anthropic API key"),
    ("sk-proj-", 40, word, "OpenAI API key"),
];

/// For each byte, which of the keys above have it as their first letter (or their
/// second). One can only start where the two share a bit. Every byte of every
/// version of every file is asked that, and nearly always the answer is no.
const fn letters(at: usize) -> [u32; 256] {
    let mut of = [0; 256];
    let mut i = 0;
    while i < TOKENS.len() {
        of[TOKENS[i].0.as_bytes()[at] as usize] |= 1 << i;
        i += 1;
    }
    of[b'-' as usize] |= 1 << 31; // -----BEGIN
    of
}
static FIRST: [u32; 256] = letters(0);
static SECOND: [u32; 256] = letters(1);

/// The first thing in the bytes that looks like a key, and its line.
pub fn odd_text(data: &[u8]) -> Option<(&'static str, usize)> {
    for (i, two) in data.windows(2).enumerate() {
        if FIRST[two[0] as usize] & SECOND[two[1] as usize] == 0 || (i > 0 && word(data[i - 1])) {
            continue;
        }
        if let Some(what) = key(&data[i..]) {
            return Some((what, data[..i].iter().filter(|b| **b == b'\n').count() + 1));
        }
    }
    None
}

/// The kind of key these bytes start with. Kept out of the loop above, which is
/// six times slower with this inside it.
#[inline(never)]
fn key(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(b"-----BEGIN ") {
        let head = &data[..data.len().min(80)];
        let e = head.windows(16).position(|w| w == b"PRIVATE KEY-----")?;
        // a real one goes on with base64, a mention in code does not
        let mut body = data[e + 16..].iter().filter(|b| !b.is_ascii_whitespace()).take(64);
        let real = body.clone().count() == 64 && body.all(|b| alnum(*b) || b"+/=:,-".contains(b));
        return real.then_some("private key");
    }
    TOKENS.iter().find_map(|(start, n, ok, what)| {
        let t = data.strip_prefix(start.as_bytes())?;
        let t = &t[..t.iter().take_while(|b| ok(**b)).count()];
        let kinds = (0..=255u8).filter(|b| t.contains(b)).count();
        (t.len() >= *n && kinds >= 8 && !t.windows(7).any(|w| w == b"EXAMPLE")).then_some(*what)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_keys_and_leaves_mentions_alone() {
        // put together at run time, so that no scanner trips over this file
        let key = format!("a = 1\nid = \"{}{}\"", "AKI", "AQ3EGPLM7XZ2WR5TB");
        assert_eq!(odd_text(key.as_bytes()), Some(("AWS access key", 2)));
        let pem = format!("-----BEGIN {} KEY-----\n{}\n", "RSA PRIVATE", "MIIEowIBAAKCAQEA7bq8".repeat(5));
        assert_eq!(odd_text(pem.as_bytes()), Some(("private key", 1)));
        assert_eq!(odd_text(b"if s.starts_with(\"-----BEGIN PRIVATE KEY-----\") { return }"), None);
        assert_eq!(odd_text(b"AKIAIOSFODNN7EXAMPLE"), None);
        assert_eq!(odd_text(b"ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"), None);
    }
    #[test]
    fn every_kind_of_key_is_found() {
        for (head, n, ok, what) in TOKENS {
            let tail: String = ('0'..='9').chain('A'..='Z').cycle().filter(|c| ok(*c as u8)).take(*n).collect();
            let text = format!("first line\nkey: {head}{tail}");
            assert_eq!(odd_text(text.as_bytes()), Some((*what, 2)), "{head}");
            assert_eq!(odd_text(&text.as_bytes()[11 + 5..]), Some((*what, 1)), "{head} as the very first thing");
            assert_eq!(odd_text(text.replace("key: ", "key").as_bytes()), None, "{head} inside a word");
        }
    }
    #[test]
    fn names() {
        assert!(odd_name("a/.env").is_some());
        assert!(odd_name(".env.production").is_some());
        assert!(odd_name(".env.example").is_none());
        assert!(odd_name("src/env.rs").is_none());
        assert!(odd_name("deploy/id_rsa").is_some());
        assert!(odd_name("deploy/id_rsa.pub").is_none());
    }
}
