//! 요청 하나보다 큰 단위의 판정: chunk 받기와 commit 하나의 변경 묶음.
//!
//! 둘 다 `scope::judge` 위에 선다. 경로 하나의 판정을 여기서 다시 쓰지 않는다.

use crate::change::Change;
use crate::commit::CommitId;
use crate::hash::ContentHash;
use crate::path::DrivePath;
use crate::scope::{DenyReason, DriveId, Operation, Request, Scope, Verdict, judge};
use crate::tree::Tree;

/// chunk 하나를 받아도 되는가.
///
/// ⚠ **해시를 안다고 받을 수 없다.** 그 해시가 토큰의 base tree 가운데 범위 안 파일에서 닿는 조각이어야 한다.
/// 해시만 보고 내주면, 다른 드라이브나 범위 밖 파일의 조각도 해시를 맞히는 것만으로 받을 수 있다.
pub fn judge_chunk(
    scope: &Scope,
    drive: &DriveId,
    base_tree: &Tree,
    hash: &ContentHash,
) -> Verdict {
    let reachable = base_tree.files().any(|(path, entry)| {
        entry.chunks.iter().any(|chunk| chunk.hash == *hash)
            && judge(scope, &read(drive, &scope.base, path)) == Verdict::Allow
    });

    match reachable {
        true => Verdict::Allow,
        // 범위 안에서 닿는 파일이 없다. 드라이브가 다르면 그 까닭을 먼저 알린다.
        false if *drive != scope.drive => Verdict::Deny {
            reason: DenyReason::OtherDrive,
        },
        false => Verdict::Deny {
            reason: DenyReason::OutsidePaths,
        },
    }
}

fn read(drive: &DriveId, commit: &CommitId, path: &DrivePath) -> Request {
    Request {
        drive: drive.clone(),
        commit: *commit,
        path: path.clone(),
        operation: Operation::Read,
    }
}

/// commit 하나의 변경 묶음을 받아도 되는가. 모든 변경이 쓰기 요청으로 허락되어야 한다.
///
/// 처음 걸린 변경의 거절 까닭을 돌려준다. 변경이 없으면 허락한다.
pub fn judge_changes(
    scope: &Scope,
    drive: &DriveId,
    base: &CommitId,
    changes: &[Change],
) -> Verdict {
    changes
        .iter()
        .map(|change| {
            judge(
                scope,
                &Request {
                    drive: drive.clone(),
                    commit: *base,
                    path: change.path().clone(),
                    operation: Operation::Write,
                },
            )
        })
        .find(|verdict| *verdict != Verdict::Allow)
        .unwrap_or(Verdict::Allow)
}

/// 보호 경로(그 폴더와 그 아래, 그리고 그 위 폴더 자리)를 건드린 변경의 경로. 변경의 차례대로.
pub fn touched_protected(changes: &[Change], protected: &[DrivePath]) -> Vec<DrivePath> {
    changes
        .iter()
        .map(Change::path)
        // 보호 폴더 안을 고치거나, 보호 폴더의 위 폴더 자리에 파일을 두어 그 아래를 막는 변경.
        .filter(|path| {
            protected
                .iter()
                .any(|folder| path.is_within(folder) || folder.is_within(path))
        })
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chunk::ChunkParams;
    use crate::scope::Access;
    use crate::tree::FileEntry;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    fn base() -> CommitId {
        CommitId(ContentHash::of(b"base"))
    }

    fn drive() -> DriveId {
        DriveId("project-b".into())
    }

    fn scope(paths: &[&str], access: Access) -> Scope {
        Scope {
            drive: drive(),
            base: base(),
            paths: paths.iter().map(|raw| p(raw)).collect(),
            access,
        }
    }

    fn file(text: &str) -> FileEntry {
        FileEntry::from_bytes(text.as_bytes(), &ChunkParams::DEFAULT).0
    }

    fn tree() -> Tree {
        let mut tree = Tree::new();
        tree.insert(p("/reports/q3.csv"), file("inside"))
            .expect("넣기");
        tree.insert(p("/secret/plan.md"), file("outside"))
            .expect("넣기");
        tree
    }

    fn denied(reason: DenyReason) -> Verdict {
        Verdict::Deny { reason }
    }

    #[test]
    fn 보호_폴더와_그_아래를_건드린_변경만_고르고_이름만_겹치는_형제는_고르지_않는다() {
        let changes = [
            Change::Put {
                path: p("/.agents/CLAUDE.md"),
                entry: file("x"),
            },
            Change::Put {
                path: p("/.agents-notes/a.md"),
                entry: file("y"),
            },
            Change::Delete {
                path: p("/.agents/skills/old.md"),
            },
            Change::Put {
                path: p("/memo.md"),
                entry: file("z"),
            },
        ];
        assert_eq!(
            touched_protected(&changes, &[p("/.agents")]),
            vec![p("/.agents/CLAUDE.md"), p("/.agents/skills/old.md")]
        );
        assert!(touched_protected(&changes, &[]).is_empty());
    }

    #[test]
    fn 보호_폴더의_위_폴더_자리에_파일을_만드는_변경도_보호_경로를_건드린다() {
        // /.agents 를 파일로 만들면 /.agents/skills 아래에는 더 쓸 수 없게 되어 보호 경로를 막는다.
        let changes = [Change::Put {
            path: p("/.agents"),
            entry: file("x"),
        }];
        assert_eq!(
            touched_protected(&changes, &[p("/.agents/skills")]),
            vec![p("/.agents")]
        );
    }

    #[test]
    fn 범위_안_파일의_조각은_받는다() {
        let hash = file("inside").chunks[0].hash;
        assert_eq!(
            judge_chunk(
                &scope(&["/reports"], Access::Read),
                &drive(),
                &tree(),
                &hash
            ),
            Verdict::Allow
        );
    }

    #[test]
    fn 범위_밖_파일의_조각은_해시를_알아도_받지_못한다() {
        let hash = file("outside").chunks[0].hash;
        assert_eq!(
            judge_chunk(
                &scope(&["/reports"], Access::Read),
                &drive(),
                &tree(),
                &hash
            ),
            denied(DenyReason::OutsidePaths)
        );
    }

    #[test]
    fn base_tree_에_없는_조각은_받지_못한다() {
        let hash = ContentHash::of(b"somewhere else");
        assert_eq!(
            judge_chunk(&scope(&["/"], Access::Read), &drive(), &tree(), &hash),
            denied(DenyReason::OutsidePaths)
        );
    }

    #[test]
    fn 다른_드라이브의_조각_요청은_거절한다() {
        let hash = file("inside").chunks[0].hash;
        assert_eq!(
            judge_chunk(
                &scope(&["/"], Access::Read),
                &DriveId("project-a".into()),
                &tree(),
                &hash
            ),
            denied(DenyReason::OtherDrive)
        );
    }

    #[test]
    fn 범위_안의_변경만_있으면_commit_을_받는다() {
        let changes = [
            Change::Put {
                path: p("/reports/q4.csv"),
                entry: file("new"),
            },
            Change::Delete {
                path: p("/reports/q3.csv"),
            },
        ];
        assert_eq!(
            judge_changes(
                &scope(&["/reports"], Access::ReadWrite),
                &drive(),
                &base(),
                &changes
            ),
            Verdict::Allow
        );
    }

    #[test]
    fn 변경_하나라도_범위_밖이면_commit_전체를_거절한다() {
        let changes = [
            Change::Put {
                path: p("/reports/q4.csv"),
                entry: file("new"),
            },
            Change::Delete {
                path: p("/secret/plan.md"),
            },
        ];
        assert_eq!(
            judge_changes(
                &scope(&["/reports"], Access::ReadWrite),
                &drive(),
                &base(),
                &changes
            ),
            denied(DenyReason::OutsidePaths)
        );
    }

    #[test]
    fn 읽기_전용_토큰은_지우기도_하지_못한다() {
        let changes = [Change::Delete {
            path: p("/reports/q3.csv"),
        }];
        assert_eq!(
            judge_changes(&scope(&["/"], Access::Read), &drive(), &base(), &changes),
            denied(DenyReason::ReadOnly)
        );
    }

    #[test]
    fn 토큰의_base_가_아닌_commit_위에는_쓰지_못한다() {
        let changes = [Change::Delete {
            path: p("/reports/q3.csv"),
        }];
        let other = CommitId(ContentHash::of(b"other"));
        assert_eq!(
            judge_changes(
                &scope(&["/"], Access::ReadWrite),
                &drive(),
                &other,
                &changes
            ),
            denied(DenyReason::OtherCommit)
        );
    }
}
