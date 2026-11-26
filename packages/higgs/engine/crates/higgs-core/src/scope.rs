//! 토큰 범위 판정.
//!
//! host 가 「이 turn 은 무엇을 볼 수 있나」를 정해 토큰을 받으면, Higgs 는 요청마다 그 요청이 토큰의 범위 안인지만 본다.
//! 누가 무엇을 볼 수 있는지(사람 · 채널 · 프로젝트)는 host 의 일이고 여기서는 다루지 않는다.

use serde::{Deserialize, Serialize};

use crate::commit::CommitId;
use crate::path::DrivePath;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct DriveId(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Access {
    Read,
    ReadWrite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Operation {
    Read,
    Write,
}

/// 토큰 하나가 허락하는 것. turn 하나 동안만 산다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Scope {
    pub drive: DriveId,
    /// turn 을 열 때 고정한 commit. 읽기는 이 commit 을 보고, 쓰기는 이 commit 을 부모로 삼는다.
    pub base: CommitId,
    /// 이 폴더들과 그 아래만 닿는다. 비어 있으면 아무것도 닿지 않는다.
    pub paths: Vec<DrivePath>,
    pub access: Access,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Request {
    pub drive: DriveId,
    pub commit: CommitId,
    pub path: DrivePath,
    pub operation: Operation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DenyReason {
    OtherDrive,
    OtherCommit,
    OutsidePaths,
    ReadOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "verdict", rename_all = "snake_case")]
pub enum Verdict {
    Allow,
    Deny { reason: DenyReason },
}

/// 요청이 토큰의 범위 안인가.
///
/// 거절 까닭은 드라이브 → commit → 경로 → 쓰기 권한 순서로 처음 걸린 하나다.
pub fn judge(scope: &Scope, request: &Request) -> Verdict {
    let deny = |reason| Verdict::Deny { reason };

    if request.drive != scope.drive {
        return deny(DenyReason::OtherDrive);
    }
    if request.commit != scope.base {
        return deny(DenyReason::OtherCommit);
    }
    if !scope
        .paths
        .iter()
        .any(|folder| request.path.is_within(folder))
    {
        return deny(DenyReason::OutsidePaths);
    }
    if request.operation == Operation::Write && scope.access == Access::Read {
        return deny(DenyReason::ReadOnly);
    }

    Verdict::Allow
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hash::ContentHash;

    fn cid(name: &str) -> CommitId {
        CommitId(ContentHash::of(name.as_bytes()))
    }

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    fn scope(paths: &[&str], access: Access) -> Scope {
        Scope {
            drive: DriveId("project-b".into()),
            base: cid("c2"),
            paths: paths.iter().map(|raw| p(raw)).collect(),
            access,
        }
    }

    fn request(path: &str, operation: Operation) -> Request {
        Request {
            drive: DriveId("project-b".into()),
            commit: cid("c2"),
            path: p(path),
            operation,
        }
    }

    fn denied(reason: DenyReason) -> Verdict {
        Verdict::Deny { reason }
    }

    #[test]
    fn 범위_안의_경로는_읽고_쓴다() {
        let token = scope(&["/reports"], Access::ReadWrite);
        assert_eq!(
            judge(&token, &request("/reports/q3.csv", Operation::Read)),
            Verdict::Allow
        );
        assert_eq!(
            judge(&token, &request("/reports/q3.csv", Operation::Write)),
            Verdict::Allow
        );
    }

    #[test]
    fn 범위_폴더와_이름만_겹치는_형제_폴더는_읽지_못한다() {
        let token = scope(&["/reports"], Access::Read);
        assert_eq!(
            judge(&token, &request("/reports-2026/q3.csv", Operation::Read)),
            denied(DenyReason::OutsidePaths)
        );
    }

    #[test]
    fn 읽기_전용_토큰으로는_쓰지_못한다() {
        let token = scope(&["/"], Access::Read);
        assert_eq!(
            judge(&token, &request("/a.md", Operation::Write)),
            denied(DenyReason::ReadOnly)
        );
    }

    #[test]
    fn 다른_드라이브의_요청은_경로가_같아도_거절한다() {
        let token = scope(&["/"], Access::ReadWrite);
        let other = Request {
            drive: DriveId("project-a".into()),
            ..request("/a.md", Operation::Read)
        };
        assert_eq!(judge(&token, &other), denied(DenyReason::OtherDrive));
    }

    #[test]
    fn 고정한_base_가_아닌_commit_은_읽지_못한다() {
        let token = scope(&["/"], Access::ReadWrite);
        let newer = Request {
            commit: cid("c3"),
            ..request("/a.md", Operation::Read)
        };
        assert_eq!(judge(&token, &newer), denied(DenyReason::OtherCommit));
    }

    #[test]
    fn 범위가_비어_있으면_아무것도_읽지_못한다() {
        let token = scope(&[], Access::ReadWrite);
        assert_eq!(
            judge(&token, &request("/", Operation::Read)),
            denied(DenyReason::OutsidePaths)
        );
    }

    #[test]
    fn 판정은_host_와_오라클이_읽는_json_모양으로_나간다() {
        let allow = serde_json::to_string(&Verdict::Allow).expect("직렬화");
        let deny = serde_json::to_string(&denied(DenyReason::OutsidePaths)).expect("직렬화");
        assert_eq!(allow, r#"{"verdict":"allow"}"#);
        assert_eq!(deny, r#"{"verdict":"deny","reason":"outside_paths"}"#);
    }
}
