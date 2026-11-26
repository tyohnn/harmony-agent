//! 이름(해시)을 만들 때 쓰는 정해진 바이트 모양.
//!
//! ⚠ **이 모양을 바꾸면 모든 tree 와 commit 의 이름이 바뀐다.** 바꿔야 하면 머리말(`tag`)을 새로 두고 옛 모양을 함께 읽는다.
//! 글은 길이를 앞에 붙여 적는다. 길이가 없으면 `"ab"+"c"` 와 `"a"+"bc"` 가 같은 바이트가 된다.

pub(crate) struct Encoder(Vec<u8>);

impl Encoder {
    pub(crate) fn new(tag: &str) -> Self {
        let mut encoder = Self(Vec::new());
        encoder.bytes(tag.as_bytes());
        encoder
    }

    pub(crate) fn u64(&mut self, value: u64) -> &mut Self {
        self.0.extend_from_slice(&value.to_be_bytes());
        self
    }

    pub(crate) fn bytes(&mut self, value: &[u8]) -> &mut Self {
        self.u64(value.len() as u64);
        self.0.extend_from_slice(value);
        self
    }

    pub(crate) fn finish(self) -> Vec<u8> {
        self.0
    }
}
