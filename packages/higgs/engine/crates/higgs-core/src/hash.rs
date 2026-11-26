//! 내용의 해시. chunk · 파일 · tree · commit 의 이름이 된다.

use std::fmt;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// 조각을 차례로 받아 이은 바이트의 해시를 만든다. 이은 바이트를 메모리에 두지 않는다.
#[derive(Default)]
pub struct ContentHasher(Sha256);

impl ContentHasher {
    pub fn update(&mut self, bytes: &[u8]) {
        self.0.update(bytes);
    }

    pub fn finish(self) -> ContentHash {
        ContentHash(self.0.finalize().into())
    }
}

/// SHA-256 해시. 겉으로는 소문자 16진수 64글자로 오간다.
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct ContentHash([u8; 32]);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HashParseError;

impl fmt::Display for HashParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("해시는 소문자 16진수 64글자여야 합니다")
    }
}

impl std::error::Error for HashParseError {}

impl ContentHash {
    /// 바이트의 해시.
    pub fn of(bytes: &[u8]) -> Self {
        Self(Sha256::digest(bytes).into())
    }

    /// 16진수 64글자를 읽는다. 대문자와 다른 길이는 거절한다.
    pub fn parse(hex: &str) -> Result<Self, HashParseError> {
        let digits = hex.as_bytes();
        if digits.len() != 64 {
            return Err(HashParseError);
        }
        let nibble = |c: u8| match c {
            b'0'..=b'9' => Ok(c - b'0'),
            b'a'..=b'f' => Ok(c - b'a' + 10),
            _ => Err(HashParseError),
        };
        let mut bytes = [0u8; 32];
        for (i, pair) in digits.as_chunks::<2>().0.iter().enumerate() {
            bytes[i] = (nibble(pair[0])? << 4) | nibble(pair[1])?;
        }
        Ok(Self(bytes))
    }

    pub fn to_hex(&self) -> String {
        const DIGITS: &[u8; 16] = b"0123456789abcdef";
        let mut out = String::with_capacity(64);
        for byte in self.0 {
            out.push(DIGITS[(byte >> 4) as usize] as char);
            out.push(DIGITS[(byte & 0x0f) as usize] as char);
        }
        out
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl fmt::Debug for ContentHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "ContentHash({})", self.to_hex())
    }
}

impl fmt::Display for ContentHash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_hex())
    }
}

impl TryFrom<String> for ContentHash {
    type Error = HashParseError;

    fn try_from(hex: String) -> Result<Self, Self::Error> {
        Self::parse(&hex)
    }
}

impl From<ContentHash> for String {
    fn from(hash: ContentHash) -> Self {
        hash.to_hex()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 나눠_넣은_해시는_이은_바이트의_해시와_같다() {
        let mut hasher = ContentHasher::default();
        hasher.update(b"hello ");
        hasher.update(b"");
        hasher.update(b"world");
        assert_eq!(hasher.finish(), ContentHash::of(b"hello world"));
    }

    #[test]
    fn 빈_바이트의_해시는_sha256_의_알려진_값이다() {
        assert_eq!(
            ContentHash::of(b"").to_hex(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            ContentHash::of(b"abc").to_hex(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn 열여섯진수로_쓴_해시는_다시_읽으면_같다() {
        let hash = ContentHash::of(b"higgs");
        assert_eq!(ContentHash::parse(&hash.to_hex()), Ok(hash));
    }

    #[test]
    fn 대문자나_길이가_다른_해시는_읽지_않는다() {
        let hex = ContentHash::of(b"higgs").to_hex();
        assert_eq!(ContentHash::parse(&hex.to_uppercase()), Err(HashParseError));
        assert_eq!(ContentHash::parse(&hex[..63]), Err(HashParseError));
        assert_eq!(ContentHash::parse(&format!("{hex}0")), Err(HashParseError));
        assert_eq!(ContentHash::parse(&"g".repeat(64)), Err(HashParseError));
    }
}
