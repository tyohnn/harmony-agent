//! tree 와 변경의 속성 테스트.

use higgs_core::change::{Change, apply, diff};
use higgs_core::chunk::ChunkParams;
use higgs_core::path::DrivePath;
use higgs_core::tree::{FileEntry, Tree};
use proptest::prelude::*;

/// 형제가 이름을 나눠 쓰도록 좁힌 경로. 파일 · 폴더 자리가 겹치는 것도 자주 나온다.
fn path() -> impl Strategy<Value = DrivePath> {
    // `-` 는 `/` 보다 앞에 정렬되어, 같은 글자로 시작하는 경로 사이에 형제가 끼어드는 경우를 만든다.
    prop::collection::vec("[ab-]{1,2}", 1..4)
        .prop_map(|parts| DrivePath::parse(&format!("/{}", parts.join("/"))).expect("바른 경로"))
}

fn entry() -> impl Strategy<Value = FileEntry> {
    prop::collection::vec(any::<u8>(), 0..64)
        .prop_map(|bytes| FileEntry::from_bytes(&bytes, &ChunkParams::DEFAULT).0)
}

/// 겹치는 경로는 넣지 못하므로 버리면서 만든다.
fn tree() -> impl Strategy<Value = Tree> {
    prop::collection::vec((path(), entry()), 0..8).prop_map(|files| {
        let mut tree = Tree::new();
        for (path, entry) in files {
            let _ = tree.insert(path, entry);
        }
        tree
    })
}

fn segments(path: &DrivePath) -> Vec<&str> {
    path.as_str().split('/').filter(|s| !s.is_empty()).collect()
}

/// `is_within` 을 쓰지 않고 조각 목록으로 따로 계산한 「a 가 b 안에 있다」.
fn oracle_within(a: &DrivePath, b: &DrivePath) -> bool {
    let (a, b) = (segments(a), segments(b));
    a.len() >= b.len() && a[..b.len()] == b[..]
}

proptest! {
    #[test]
    fn 파일은_다른_파일의_폴더_자리와_겹칠_때만_넣지_못한다(tree in tree(), path in path(), entry in entry()) {
        let blocked = tree.files().any(|(existing, _)| {
            existing != &path && (oracle_within(&path, existing) || oracle_within(existing, &path))
        });
        let mut next = tree.clone();
        prop_assert_eq!(next.insert(path, entry).is_err(), blocked);
    }

    #[test]
    fn 범위로_좁힌_tree_에는_범위_안_파일만_모두_남는다(
        tree in tree(),
        folders in prop::collection::vec(prop_oneof![path(), Just(DrivePath::root())], 0..3),
    ) {
        let narrowed = tree.restrict(&folders);
        for (path, entry) in tree.files() {
            let inside = folders.iter().any(|folder| oracle_within(path, folder));
            prop_assert_eq!(narrowed.get(path), if inside { Some(entry) } else { None });
        }
        prop_assert!(narrowed.len() <= tree.len());
    }

    #[test]
    fn 앞_tree_에_차이를_적용하면_뒤_tree_가_된다(before in tree(), after in tree()) {
        prop_assert_eq!(apply(&before, &diff(&before, &after)), Ok(after));
    }

    #[test]
    fn 같은_tree_사이에는_차이가_없다(tree in tree()) {
        prop_assert!(diff(&tree, &tree).is_empty());
    }

    #[test]
    fn 차이의_경로는_모두_다르고_차례대로다(before in tree(), after in tree()) {
        let changes = diff(&before, &after);
        let paths: Vec<&DrivePath> = changes.iter().map(Change::path).collect();
        prop_assert!(paths.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn 어떤_tree_에도_폴더_자리가_겹치는_두_파일은_없다(tree in tree()) {
        let paths: Vec<&DrivePath> = tree.files().map(|(path, _)| path).collect();
        for a in &paths {
            for b in &paths {
                if a != b {
                    prop_assert!(!a.is_within(b), "{a} 가 파일 {b} 의 아래에 있다");
                }
            }
        }
    }

    #[test]
    fn tree_는_json_으로_오가도_같고_이름도_같다(tree in tree()) {
        let back: Tree = serde_json::from_str(&serde_json::to_string(&tree).expect("직렬화")).expect("역직렬화");
        prop_assert_eq!(back.id(), tree.id());
        prop_assert_eq!(back, tree);
    }
}
