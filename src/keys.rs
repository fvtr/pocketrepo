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

/// The first thing in the bytes that looks like a key, and its line.
pub fn odd_text(data: &[u8]) -> Option<(&'static str, usize)> {
    let line = |at: usize| data[..at].iter().filter(|b| **b == b'\n').count() + 1;
    for (i, &b) in data.iter().enumerate() {
        if !matches!(b, b'A' | b'g' | b'x' | b's' | b'r' | b'n' | b'-') || (i > 0 && (word(data[i - 1]))) {
            continue;
        }
        let rest = &data[i..];
        if b == b'-' {
            if rest.starts_with(b"-----BEGIN ") {
                let head = &rest[..rest.len().min(80)];
                let Some(e) = head.windows(16).position(|w| w == b"PRIVATE KEY-----") else { continue };
                // a real one goes on with base64, a mention in code does not
                let body = rest[e + 16..].iter().filter(|b| !b.is_ascii_whitespace()).take(64);
                if body.clone().count() == 64 && body.clone().all(|b| alnum(*b) || b"+/=:,-".contains(b)) {
                    return Some(("private key", line(i)));
                }
            }
            continue;
        }
        for (start, n, ok, what) in TOKENS {
            if let Some(t) = rest.strip_prefix(start.as_bytes()) {
                let t = &t[..t.iter().take_while(|b| ok(**b)).count()];
                let kinds = (0..=255u8).filter(|b| t.contains(b)).count();
                if t.len() >= *n && kinds >= 8 && !t.windows(7).any(|w| w == b"EXAMPLE") {
                    return Some((what, line(i)));
                }
            }
        }
    }
    None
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
    fn names() {
        assert!(odd_name("a/.env").is_some());
        assert!(odd_name(".env.production").is_some());
        assert!(odd_name(".env.example").is_none());
        assert!(odd_name("src/env.rs").is_none());
        assert!(odd_name("deploy/id_rsa").is_some());
        assert!(odd_name("deploy/id_rsa.pub").is_none());
    }
}
