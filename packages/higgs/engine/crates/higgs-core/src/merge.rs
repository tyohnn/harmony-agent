//! tree 세 개(base · head · mine)의 merge.
//!
//! 파일 단위로 본다. 한쪽만 바꾼 파일은 그쪽을 쓰고, 양쪽이 같은 파일을 다르게 바꿨으면 형식 엔진에 내용 merge 를 맡긴다
//! (`content`). 내용을 볼 수 없는 충돌(한쪽은 지우고 한쪽은 고침, 파일과 폴더 자리가 겹침)은 여기서 충돌로 낸다.
//! 바이트는 다루지 않는다. 내용 merge 는 바이트가 있는 쪽(저장소)이 형식 엔진을 불러 한다.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::path::DrivePath;
use crate::tree::{FileEntry, Tree};

/// 양쪽이 같은 파일을 다르게 바꿔, 내용을 봐야 합칠 수 있는 파일.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContentMerge {
    pub path: DrivePath,
    /// base 에 없던 파일을 양쪽이 따로 만들었으면 없다.
    pub base: Option<FileEntry>,
    pub head: FileEntry,
    pub mine: FileEntry,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictKind {
    /// 양쪽이 같은 파일의 내용을 다르게 바꿨고 형식 엔진이 합치지 못했다.
    Content,
    /// 한쪽은 지우고 한쪽은 고쳤다.
    DeleteModify,
    /// 합친 결과에서 파일이 다른 파일의 폴더 자리와 겹친다.
    Path,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Conflict {
    pub path: DrivePath,
    pub kind: ConflictKind,
}

/// merge 의 결과. `tree` 는 충돌 없이 합친 파일들이고, `content` 의 파일은 아직 `tree` 에 넣지 않았다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TreeMerge {
    pub tree: Tree,
    pub content: Vec<ContentMerge>,
    pub conflicts: Vec<Conflict>,
}

/// `base` 에서 갈라진 `head`(main 의 지금)와 `mine`(이 세션의 결과)을 합친다.
pub fn merge_trees(base: &Tree, head: &Tree, mine: &Tree) -> TreeMerge {
    let paths: BTreeSet<&DrivePath> = [base, head, mine]
        .into_iter()
        .flat_map(|tree| tree.files().map(|(path, _)| path))
        .collect();

    let mut merge = TreeMerge {
        tree: Tree::new(),
        content: Vec::new(),
        conflicts: Vec::new(),
    };
    for path in paths {
        let (b, h, m) = (base.get(path), head.get(path), mine.get(path));
        // 두 쪽이 같거나 한쪽이 base 그대로면 답이 하나다.
        let resolved = if h == m {
            Some(h)
        } else if b == h {
            Some(m)
        } else if b == m {
            Some(h)
        } else {
            None
        };
        match (resolved, h, m) {
            (Some(Some(entry)), _, _) => settle(&mut merge, path.clone(), entry.clone()),
            (Some(None), _, _) => {}
            (None, Some(h), Some(m)) => merge.content.push(ContentMerge {
                path: path.clone(),
                base: b.cloned(),
                head: h.clone(),
                mine: m.clone(),
            }),
            (None, _, _) => merge.conflicts.push(Conflict {
                path: path.clone(),
                kind: ConflictKind::DeleteModify,
            }),
        }
    }
    merge
}

/// 내용 merge 를 마친 파일을 넣는다. 폴더 자리가 겹치면 충돌로 옮긴다.
pub fn settle(merge: &mut TreeMerge, path: DrivePath, entry: FileEntry) {
    merge.content.retain(|pending| pending.path != path);
    if merge.tree.insert(path.clone(), entry).is_err() {
        merge.conflicts.push(Conflict {
            path,
            kind: ConflictKind::Path,
        });
    }
}

/// 형식 엔진이 합치지 못한 파일을 충돌로 옮긴다.
pub fn give_up(merge: &mut TreeMerge, path: DrivePath) {
    merge.content.retain(|pending| pending.path != path);
    merge.conflicts.push(Conflict {
        path,
        kind: ConflictKind::Content,
    });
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

    fn conflict(path: &str, kind: ConflictKind) -> Conflict {
        Conflict {
            path: p(path),
            kind,
        }
    }

    #[test]
    fn 서로_다른_파일을_고친_두_쪽은_둘_다_반영된다() {
        let base = tree(&[("/a", "1"), ("/b", "1")]);
        let head = tree(&[("/a", "head"), ("/b", "1")]);
        let mine = tree(&[("/a", "1"), ("/b", "mine"), ("/c", "new")]);
        let merged = merge_trees(&base, &head, &mine);
        assert_eq!(
            merged.tree,
            tree(&[("/a", "head"), ("/b", "mine"), ("/c", "new")])
        );
        assert!(merged.content.is_empty() && merged.conflicts.is_empty());
    }

    #[test]
    fn 양쪽이_같게_바꾼_파일은_충돌이_아니다() {
        let base = tree(&[("/a", "1"), ("/b", "1")]);
        let same = tree(&[("/a", "2")]);
        let merged = merge_trees(&base, &same, &same);
        assert_eq!(merged.tree, same);
        assert!(merged.content.is_empty() && merged.conflicts.is_empty());
    }

    #[test]
    fn 양쪽이_같은_파일을_다르게_고치면_내용_merge_로_넘긴다() {
        let base = tree(&[("/a.csv", "1")]);
        let merged = merge_trees(
            &base,
            &tree(&[("/a.csv", "head")]),
            &tree(&[("/a.csv", "mine")]),
        );
        assert_eq!(
            merged.content,
            vec![ContentMerge {
                path: p("/a.csv"),
                base: Some(entry("1")),
                head: entry("head"),
                mine: entry("mine")
            }]
        );
        assert!(merged.tree.get(&p("/a.csv")).is_none());
        assert!(merged.conflicts.is_empty());
    }

    #[test]
    fn 양쪽이_같은_경로에_다른_새_파일을_만들면_base_없이_내용_merge_로_넘긴다() {
        let merged = merge_trees(
            &Tree::new(),
            &tree(&[("/a", "head")]),
            &tree(&[("/a", "mine")]),
        );
        assert_eq!(merged.content.len(), 1);
        assert_eq!(merged.content[0].base, None);
    }

    #[test]
    fn 한쪽은_지우고_한쪽은_고치면_충돌이고_어느_쪽도_고르지_않는다() {
        let base = tree(&[("/a", "1")]);
        let merged = merge_trees(&base, &Tree::new(), &tree(&[("/a", "2")]));
        assert_eq!(
            merged.conflicts,
            vec![conflict("/a", ConflictKind::DeleteModify)]
        );
        assert!(merged.tree.get(&p("/a")).is_none());

        let merged = merge_trees(&base, &tree(&[("/a", "2")]), &Tree::new());
        assert_eq!(
            merged.conflicts,
            vec![conflict("/a", ConflictKind::DeleteModify)]
        );
    }

    #[test]
    fn 한쪽이_지우고_다른_쪽이_그대로면_지운다() {
        let base = tree(&[("/a", "1"), ("/b", "1")]);
        let merged = merge_trees(&base, &tree(&[("/b", "1")]), &base);
        assert_eq!(merged.tree, tree(&[("/b", "1")]));
    }

    #[test]
    fn 합친_결과에서_파일과_폴더_자리가_겹치면_충돌이다() {
        let merged = merge_trees(
            &Tree::new(),
            &tree(&[("/a", "file")]),
            &tree(&[("/a/b", "nested")]),
        );
        assert_eq!(merged.conflicts.len(), 1);
        assert_eq!(merged.conflicts[0].kind, ConflictKind::Path);
        assert_eq!(merged.tree.len(), 1);
    }

    #[test]
    fn 내용_merge_를_마친_파일을_넣는다() {
        let base = tree(&[("/a.csv", "1")]);
        let mut merged = merge_trees(
            &base,
            &tree(&[("/a.csv", "head")]),
            &tree(&[("/a.csv", "mine")]),
        );
        settle(&mut merged, p("/a.csv"), entry("both"));
        assert_eq!(merged.tree.get(&p("/a.csv")), Some(&entry("both")));
        assert!(merged.content.is_empty());
    }
}
