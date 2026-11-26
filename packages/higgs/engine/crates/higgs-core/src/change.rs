//! 두 tree 사이의 변경.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::path::DrivePath;
use crate::tree::{FileEntry, Tree, TreeError};

/// 파일 하나의 변경. 새로 만들기와 고치기는 모두 `Put` 이다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Change {
    Put {
        path: DrivePath,
        #[serde(flatten)]
        entry: FileEntry,
    },
    Delete {
        path: DrivePath,
    },
}

impl Change {
    pub fn path(&self) -> &DrivePath {
        match self {
            Self::Put { path, .. } | Self::Delete { path } => path,
        }
    }
}

/// `before` 를 `after` 로 바꾸는 변경. 경로 순서이고 경로마다 하나다.
pub fn diff(before: &Tree, after: &Tree) -> Vec<Change> {
    let mut changes: Vec<Change> = before
        .files()
        .filter(|(path, _)| after.get(path).is_none())
        .map(|(path, _)| Change::Delete { path: path.clone() })
        .chain(
            after
                .files()
                .filter(|(path, entry)| before.get(path) != Some(*entry))
                .map(|(path, entry)| Change::Put {
                    path: path.clone(),
                    entry: entry.clone(),
                }),
        )
        .collect();
    changes.sort_by(|a, b| a.path().cmp(b.path()));
    changes
}

/// 변경을 적용한 새 tree. 지우기를 먼저 하고 넣기를 한다.
///
/// 지울 파일이 없으면 아무것도 하지 않는다. 지우기는 파일 하나만 지우고, 폴더 경로를 주어도 그 아래 파일은 남는다.
/// 같은 경로에 변경이 둘 있으면 뒤의 것이 이긴다.
pub fn apply(tree: &Tree, changes: &[Change]) -> Result<Tree, TreeError> {
    let mut next = tree.clone();
    let mut last: BTreeMap<&DrivePath, &Change> = BTreeMap::new();
    for change in changes {
        last.insert(change.path(), change);
    }
    for change in last.values() {
        if let Change::Delete { path } = change {
            next.remove(path);
        }
    }
    for change in last.values() {
        if let Change::Put { path, entry } = change {
            next.insert(path.clone(), entry.clone())?;
        }
    }
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chunk::ChunkParams;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    fn entry(text: &str) -> FileEntry {
        FileEntry::from_bytes(text.as_bytes(), &ChunkParams::DEFAULT).0
    }

    fn tree(files: &[(&str, &str)]) -> Tree {
        let mut tree = Tree::new();
        for (path, text) in files {
            tree.insert(p(path), entry(text)).expect("넣기");
        }
        tree
    }

    #[test]
    fn 더하고_고치고_지운_파일이_경로_순서로_나온다() {
        let before = tree(&[("/a", "1"), ("/b", "2"), ("/c", "3")]);
        let after = tree(&[("/a", "1"), ("/b", "two"), ("/d", "4")]);
        assert_eq!(
            diff(&before, &after),
            vec![
                Change::Put {
                    path: p("/b"),
                    entry: entry("two")
                },
                Change::Delete { path: p("/c") },
                Change::Put {
                    path: p("/d"),
                    entry: entry("4")
                },
            ]
        );
    }

    #[test]
    fn 파일을_폴더로_바꾸는_변경도_적용된다() {
        // 지우기를 먼저 하므로 /a 파일을 지우고 /a/b 파일을 넣는 변경이 한 번에 된다.
        let before = tree(&[("/a", "file")]);
        let after = tree(&[("/a/b", "nested")]);
        assert_eq!(apply(&before, &diff(&before, &after)), Ok(after));
    }

    #[test]
    fn 같은_경로의_변경이_둘이면_뒤의_것이_이긴다() {
        let before = tree(&[("/a", "1")]);
        let put_then_delete = [
            Change::Put {
                path: p("/a"),
                entry: entry("2"),
            },
            Change::Delete { path: p("/a") },
        ];
        assert_eq!(apply(&before, &put_then_delete), Ok(Tree::new()));
        let delete_then_put = [
            Change::Delete { path: p("/a") },
            Change::Put {
                path: p("/a"),
                entry: entry("2"),
            },
        ];
        assert_eq!(apply(&before, &delete_then_put), Ok(tree(&[("/a", "2")])));
    }

    #[test]
    fn 파일의_폴더_자리에_넣는_변경은_겹치는_경로로_거절한다() {
        let before = tree(&[("/a", "file")]);
        let result = apply(
            &before,
            &[Change::Put {
                path: p("/a/b"),
                entry: entry("x"),
            }],
        );
        assert_eq!(
            result,
            Err(TreeError::PathConflict {
                path: p("/a/b"),
                existing: p("/a")
            })
        );
    }

    #[test]
    fn 폴더를_파일로_바꾸는_변경도_한_번에_적용된다() {
        let before = tree(&[("/a/b", "nested")]);
        let changes = [
            Change::Delete { path: p("/a/b") },
            Change::Put {
                path: p("/a"),
                entry: entry("file"),
            },
        ];
        assert_eq!(apply(&before, &changes), Ok(tree(&[("/a", "file")])));
    }

    #[test]
    fn 폴더_경로를_지우는_변경은_그_아래_파일을_지우지_않는다() {
        // 지우기는 파일 하나의 변경이다. 폴더를 지우려면 그 아래 파일마다 지우기를 보낸다.
        let before = tree(&[("/a/b", "nested")]);
        assert_eq!(
            apply(&before, &[Change::Delete { path: p("/a") }]),
            Ok(before)
        );
    }

    #[test]
    fn 없는_파일을_지우는_변경은_아무것도_하지_않는다() {
        let before = tree(&[("/a", "1")]);
        assert_eq!(
            apply(&before, &[Change::Delete { path: p("/zzz") }]),
            Ok(before)
        );
    }

    #[test]
    fn 변경은_op_으로_구분한_json_으로_오간다() {
        let delete = serde_json::to_value(Change::Delete { path: p("/a") }).expect("직렬화");
        assert_eq!(delete, serde_json::json!({ "op": "delete", "path": "/a" }));
        let put = serde_json::to_value(Change::Put {
            path: p("/a"),
            entry: entry("x"),
        })
        .expect("직렬화");
        assert_eq!(put["op"], "put");
        assert_eq!(put["path"], "/a");
        assert_eq!(put["size"], 1);
    }
}
