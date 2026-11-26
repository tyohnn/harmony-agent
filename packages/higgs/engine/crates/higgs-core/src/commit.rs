//! commit: 여러 파일의 변경 한 묶음과 그 이유와 쓴 이.
//!
//! commit 은 고치지 않는다. 이름이 내용(부모 · tree · 쓴 이 · 메시지 · 시각)의 해시라서, 하나라도 바뀌면 다른 commit 이 된다.

use serde::{Deserialize, Serialize};

use crate::encode::Encoder;
use crate::hash::ContentHash;
use crate::tree::TreeId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct CommitId(pub ContentHash);

impl std::fmt::Display for CommitId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.0.fmt(f)
    }
}

/// 쓴 이. 에이전트가 사람을 대신해 썼으면 둘 다 적는다. 누구인지는 host 가 정한 이름이고 Higgs 는 풀어 읽지 않는다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Author {
    pub actor: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on_behalf_of: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Commit {
    /// 첫 commit 은 비어 있고, 보통은 하나, merge 는 둘이다.
    pub parents: Vec<CommitId>,
    pub tree: TreeId,
    pub author: Author,
    pub message: String,
    /// 쓴 시각(유닉스 밀리초). 시계는 어댑터가 읽어 넘긴다.
    pub at_ms: u64,
}

impl Commit {
    /// 내용에서 나온 이름.
    pub fn id(&self) -> CommitId {
        let mut encoder = Encoder::new("higgs/commit/v1");
        encoder.u64(self.parents.len() as u64);
        for parent in &self.parents {
            encoder.bytes(parent.0.as_bytes());
        }
        encoder
            .bytes(self.tree.0.as_bytes())
            .bytes(self.author.actor.as_bytes());
        match &self.author.on_behalf_of {
            Some(person) => encoder.u64(1).bytes(person.as_bytes()),
            None => encoder.u64(0),
        };
        encoder.bytes(self.message.as_bytes()).u64(self.at_ms);
        CommitId(ContentHash::of(&encoder.finish()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tree::Tree;

    fn commit() -> Commit {
        Commit {
            parents: vec![],
            tree: Tree::new().id(),
            author: Author {
                actor: "agent:a".into(),
                on_behalf_of: Some("person:kim".into()),
            },
            message: "3분기 송장 정리".into(),
            at_ms: 1_795_000_000_000,
        }
    }

    #[test]
    fn 같은_내용의_commit_은_같은_이름이다() {
        assert_eq!(commit().id(), commit().id());
    }

    #[test]
    fn 부모_tree_쓴_이_메시지_시각_가운데_하나만_달라도_다른_이름이다() {
        let base = commit().id();
        let variants = [
            Commit {
                parents: vec![base],
                ..commit()
            },
            Commit {
                message: "다른 이유".into(),
                ..commit()
            },
            Commit {
                at_ms: 1,
                ..commit()
            },
            Commit {
                author: Author {
                    actor: "agent:a".into(),
                    on_behalf_of: None,
                },
                ..commit()
            },
            Commit {
                author: Author {
                    actor: "agent:b".into(),
                    on_behalf_of: Some("person:kim".into()),
                },
                ..commit()
            },
        ];
        for variant in variants {
            assert_ne!(variant.id(), base, "{variant:?}");
        }
    }

    /// ⚠ 이름의 바이트 모양(`encode.rs`)을 바꾸면 이 값이 바뀐다.
    #[test]
    fn commit_의_이름은_정한_값에서_바뀌지_않는다() {
        assert_eq!(commit().id().0.to_hex(), GOLDEN_COMMIT);
    }

    const GOLDEN_COMMIT: &str = "ac096f10c6429d898bdb963eb43682b21c1a9db18e5256e2b47e5cb50543b404";

    #[test]
    fn 이름의_경계가_섞여도_다른_commit_이다() {
        // 길이를 함께 넣지 않으면 "ab"+"c" 와 "a"+"bc" 가 같은 바이트가 된다.
        let first = Commit {
            author: Author {
                actor: "ab".into(),
                on_behalf_of: Some("c".into()),
            },
            ..commit()
        };
        let second = Commit {
            author: Author {
                actor: "a".into(),
                on_behalf_of: Some("bc".into()),
            },
            ..commit()
        };
        assert_ne!(first.id(), second.id());
    }
}
