//! Higgs 의 도메인.
//!
//! 이 crate 는 입력을 받아 판정을 돌려주는 순수 함수만 둔다. 파일 · 네트워크 · 시계 · 난수에 닿지 않으므로
//! 예시 테스트 · 속성 테스트 · (나중의) Lean 오라클이 모두 같은 함수를 그대로 부를 수 있다.

pub mod access;
pub mod change;
pub mod chunk;
pub mod comment;
pub mod commit;
mod encode;
pub mod hash;
pub mod merge;
pub mod path;
pub mod proposal;
pub mod quota;
pub mod scope;
pub mod tree;

pub use access::{judge_changes, judge_chunk, touched_protected};
pub use change::{Change, apply, diff};
pub use chunk::ChunkParams;
pub use commit::{Author, Commit, CommitId};
pub use hash::{ContentHash, ContentHasher, HashParseError};
pub use path::{DrivePath, PathError};
pub use scope::{Access, DenyReason, DriveId, Operation, Request, Scope, Verdict, judge};
pub use tree::{ChunkRef, FileEntry, Tree, TreeError, TreeId};
