//! merge 의 속성 테스트. 기획안의 Lean 후보 규칙 둘(조용히 사라지는 편집이 없다, 겹치면 반드시 잡힌다)을 지금은 속성으로 고정한다.

use higgs_core::change::{apply, diff};
use higgs_core::chunk::ChunkParams;
use higgs_core::merge::merge_trees;
use higgs_core::path::DrivePath;
use higgs_core::tree::{FileEntry, Tree};
use proptest::prelude::*;

fn path() -> impl Strategy<Value = DrivePath> {
    prop::collection::vec("[ab]", 1..3)
        .prop_map(|parts| DrivePath::parse(&format!("/{}", parts.join("/"))).expect("바른 경로"))
}

fn entry() -> impl Strategy<Value = FileEntry> {
    "[xyz]{0,2}".prop_map(|text| FileEntry::from_bytes(text.as_bytes(), &ChunkParams::DEFAULT).0)
}

fn tree() -> impl Strategy<Value = Tree> {
    prop::collection::vec((path(), entry()), 0..6).prop_map(|files| {
        let mut tree = Tree::new();
        for (path, entry) in files {
            let _ = tree.insert(path, entry);
        }
        tree
    })
}

/// base 에서 몇 파일을 지우고 넣어 갈라진 tree.
fn edit(base: Tree) -> impl Strategy<Value = Tree> {
    (
        prop::collection::vec(path(), 0..3),
        prop::collection::vec((path(), entry()), 0..3),
    )
        .prop_map(move |(gone, put)| {
            let mut tree = base.clone();
            for path in gone {
                tree.remove(&path);
            }
            for (path, entry) in put {
                let _ = tree.insert(path, entry);
            }
            tree
        })
}

fn three() -> impl Strategy<Value = (Tree, Tree, Tree)> {
    tree().prop_flat_map(|base| (Just(base.clone()), edit(base.clone()), edit(base)))
}

fn all_paths(trees: [&Tree; 3]) -> std::collections::BTreeSet<&DrivePath> {
    trees
        .into_iter()
        .flat_map(|t| t.files().map(|(path, _)| path))
        .collect()
}

proptest! {
    #[test]
    fn 한쪽만_바꾼_파일은_그쪽의_변경을_다른_쪽에_적용한_내용과_같거나_충돌로_드러난다((base, head, mine) in three()) {
        // 구현의 세 갈래 판정을 되풀이하지 않고, diff 와 apply 로 따로 계산한다.
        let merged = merge_trees(&base, &head, &mine);
        let flagged = |path: &DrivePath| merged.conflicts.iter().any(|c| &c.path == path) || merged.content.iter().any(|c| &c.path == path);
        let mine_on_head = apply(&head, &diff(&base, &mine));
        let head_on_mine = apply(&mine, &diff(&base, &head));
        for path in all_paths([&base, &head, &mine]) {
            if flagged(path) {
                continue;
            }
            if base.get(path) == head.get(path) && let Ok(expected) = &mine_on_head {
                    prop_assert_eq!(merged.tree.get(path), expected.get(path), "{} 는 mine 의 변경이 들어가야 한다", path);
                }
            if base.get(path) == mine.get(path) && let Ok(expected) = &head_on_mine {
                    prop_assert_eq!(merged.tree.get(path), expected.get(path), "{} 는 head 의 변경이 들어가야 한다", path);
                }
        }
    }

    #[test]
    fn 양쪽이_같은_파일을_다르게_바꾸면_반드시_내용_merge_나_충돌로_잡힌다((base, head, mine) in three()) {
        let merged = merge_trees(&base, &head, &mine);
        for path in all_paths([&base, &head, &mine]) {
            let (b, h, m) = (base.get(path), head.get(path), mine.get(path));
            if h != m && b != h && b != m {
                let caught = merged.conflicts.iter().any(|c| &c.path == path) || merged.content.iter().any(|c| &c.path == path);
                prop_assert!(caught, "{path} 가 조용히 한쪽으로 정해졌다");
                prop_assert!(merged.tree.get(path).is_none());
            }
        }
    }

    #[test]
    fn head_와_mine_을_바꿔_합쳐도_같은_tree_와_같은_충돌_경로가_나온다((base, head, mine) in three()) {
        let ab = merge_trees(&base, &head, &mine);
        let ba = merge_trees(&base, &mine, &head);
        let paths = |m: &higgs_core::merge::TreeMerge| -> Vec<DrivePath> {
            let mut v: Vec<DrivePath> = m.conflicts.iter().map(|c| c.path.clone()).chain(m.content.iter().map(|c| c.path.clone())).collect();
            v.sort();
            v
        };
        prop_assert_eq!(paths(&ab), paths(&ba));
        if ab.conflicts.is_empty() && ab.content.is_empty() {
            prop_assert_eq!(ab.tree, ba.tree);
        }
    }
}
