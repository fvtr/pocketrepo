//! SHA-1, SHA-256 and Adler-32. A pack ends with a checksum of itself, and an
//! object is named by one, so these are needed. Nothing here guards a secret.

pub enum Sha {
    One([u32; 5]),
    Two([u32; 8]),
}

pub struct Hasher {
    state: Sha,
    buf: Vec<u8>,
    len: u64,
}

const K1: [u32; 4] = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6];

/// The first 32 bits of the fractional part of a root of the first primes:
/// that is where the constants of SHA-256 come from.
fn root_bits(prime: u32, cube: bool) -> u32 {
    // integer root of prime << (32 * power), by bisection in u128
    let target: u128 = if cube { (prime as u128) << 96 } else { (prime as u128) << 64 };
    let (mut lo, mut hi) = (0u128, 1u128 << 37);
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        let p = if cube { mid * mid * mid } else { mid * mid };
        if p <= target {
            lo = mid
        } else {
            hi = mid
        }
    }
    lo as u32
}

fn primes(n: usize) -> Vec<u32> {
    let mut v: Vec<u32> = Vec::new();
    let mut c = 2;
    while v.len() < n {
        if v.iter().all(|p| c % p != 0) {
            v.push(c)
        }
        c += 1;
    }
    v
}

fn k2() -> &'static [u32; 64] {
    static K: std::sync::OnceLock<[u32; 64]> = std::sync::OnceLock::new();
    K.get_or_init(|| {
        let mut k = [0; 64];
        for (slot, p) in k.iter_mut().zip(primes(64)) {
            *slot = root_bits(p, true)
        }
        k
    })
}

fn block1(h: &mut [u32; 5], b: &[u8]) {
    let mut w = [0u32; 80];
    for (i, c) in b.chunks_exact(4).enumerate() {
        w[i] = u32::from_be_bytes([c[0], c[1], c[2], c[3]]);
    }
    for i in 16..80 {
        w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
    }
    let [mut a, mut b, mut c, mut d, mut e] = *h;
    for (i, wi) in w.iter().enumerate() {
        let f = match i / 20 {
            0 => (b & c) | (!b & d),
            2 => (b & c) | (b & d) | (c & d),
            _ => b ^ c ^ d,
        };
        let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(K1[i / 20]).wrapping_add(*wi);
        e = d;
        d = c;
        c = b.rotate_left(30);
        b = a;
        a = t;
    }
    for (x, y) in h.iter_mut().zip([a, b, c, d, e]) {
        *x = x.wrapping_add(y)
    }
}

fn block2(h: &mut [u32; 8], b: &[u8]) {
    let k = k2();
    let mut w = [0u32; 64];
    for (i, c) in b.chunks_exact(4).enumerate() {
        w[i] = u32::from_be_bytes([c[0], c[1], c[2], c[3]]);
    }
    for i in 16..64 {
        let (x, y) = (w[i - 15], w[i - 2]);
        let s0 = x.rotate_right(7) ^ x.rotate_right(18) ^ (x >> 3);
        let s1 = y.rotate_right(17) ^ y.rotate_right(19) ^ (y >> 10);
        w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
    }
    let mut v = *h;
    for i in 0..64 {
        let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
        let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
        let t1 = v[7].wrapping_add(s1).wrapping_add(ch).wrapping_add(k[i]).wrapping_add(w[i]);
        let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
        let maj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
        v.rotate_right(1);
        v[4] = v[4].wrapping_add(t1);
        v[0] = t1.wrapping_add(s0.wrapping_add(maj));
    }
    for (x, y) in h.iter_mut().zip(v) {
        *x = x.wrapping_add(y)
    }
}

impl Hasher {
    pub fn new(sha256: bool) -> Self {
        let state = if sha256 {
            let mut h = [0; 8];
            for (slot, p) in h.iter_mut().zip(primes(8)) {
                *slot = root_bits(p, false)
            }
            Sha::Two(h)
        } else {
            Sha::One([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0])
        };
        Hasher { state, buf: Vec::with_capacity(64), len: 0 }
    }

    fn block(&mut self, b: &[u8]) {
        match &mut self.state {
            Sha::One(h) => block1(h, b),
            Sha::Two(h) => block2(h, b),
        }
    }

    pub fn update(&mut self, mut data: &[u8]) -> &mut Self {
        self.len += data.len() as u64;
        if !self.buf.is_empty() {
            let n = data.len().min(64 - self.buf.len());
            self.buf.extend_from_slice(&data[..n]);
            data = &data[n..];
            if self.buf.len() < 64 {
                return self;
            }
            let b = std::mem::take(&mut self.buf);
            self.block(&b);
        }
        let mut it = data.chunks_exact(64);
        for b in &mut it {
            self.block(b)
        }
        self.buf.extend_from_slice(it.remainder());
        self
    }

    pub fn finish(mut self) -> Vec<u8> {
        let bits = self.len * 8;
        let mut tail = std::mem::take(&mut self.buf);
        tail.push(0x80);
        while tail.len() % 64 != 56 {
            tail.push(0)
        }
        tail.extend_from_slice(&bits.to_be_bytes());
        for b in tail.chunks_exact(64) {
            self.block(b)
        }
        match self.state {
            Sha::One(h) => h.iter().flat_map(|x| x.to_be_bytes()).collect(),
            Sha::Two(h) => h.iter().flat_map(|x| x.to_be_bytes()).collect(),
        }
    }
}

pub fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for chunk in data.chunks(5552) {
        for &x in chunk {
            a += x as u32;
            b += a;
        }
        a %= 65521;
        b %= 65521;
    }
    b << 16 | a
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn h(two: bool, parts: &[&[u8]]) -> String {
        let mut s = Hasher::new(two);
        for p in parts {
            s.update(p);
        }
        hex(&s.finish())
    }
    #[test]
    fn known_answers() {
        assert_eq!(h(false, &[b"abc"]), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(h(false, &[]), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(h(true, &[b"abc"]), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(h(true, &[]), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(adler32(b"Wikipedia"), 0x11E60398);
    }
    #[test]
    fn cut_anywhere() {
        let data: Vec<u8> = (0..400u32).map(|x| (x * 7) as u8).collect();
        for two in [false, true] {
            let whole = h(two, &[&data]);
            for i in 0..data.len() {
                assert_eq!(whole, h(two, &[&data[..i], &data[i..]]));
            }
        }
    }
}
