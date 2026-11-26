//! 앵커의 속성 테스트: 바뀌지 않은 단위는 어떤 편집 뒤에도 같은 글로만 다시 찾고, 같은 글이 하나뿐이면 반드시 찾는다.
//!
//! 오라클은 편집을 만들며 따라간 그 단위의 새 자리다. 같은 글의 줄이 여럿이면 다른 줄을 찾을 수 있어, 글이 같은지를 보고, 글이 하나뿐일
//! 때만 자리까지 견준다.

use higgs_formats::anchor::{Anchor, Doc, FormatUnits, UnitAt};
use higgs_formats::csv::{Csv, write};
use higgs_formats::markdown::Markdown;
use proptest::prelude::*;

/// 줄의 글은 좁게 골라 같은 글의 줄이 자주 나오게 한다.
fn line() -> impl Strategy<Value = String> {
    "[ab]{0,2}"
}

/// 편집 하나: 자리에 줄을 넣거나, 자리의 줄을 지우거나, 자리의 줄을 고친다.
#[derive(Debug, Clone)]
enum Edit {
    Insert(usize, String),
    Delete(usize),
    Change(usize, String),
}

fn edit() -> impl Strategy<Value = Edit> {
    prop_oneof![
        (0..12usize, line()).prop_map(|(at, text)| Edit::Insert(at, text)),
        (0..12usize).prop_map(Edit::Delete),
        (0..12usize, line()).prop_map(|(at, text)| Edit::Change(at, text)),
    ]
}

/// 편집을 적용하되 `kept` 자리의 줄은 건드리지 않는다. 그 줄의 새 자리를 따라가 돌려준다.
fn apply(lines: &mut Vec<String>, mut kept: usize, edits: &[Edit]) -> usize {
    for edit in edits {
        match edit {
            Edit::Insert(at, text) => {
                let at = at % (lines.len() + 1);
                lines.insert(at, text.clone());
                if at <= kept {
                    kept += 1;
                }
            }
            Edit::Delete(at) => {
                let at = at % lines.len();
                if at != kept {
                    lines.remove(at);
                    if at < kept {
                        kept -= 1;
                    }
                }
            }
            Edit::Change(at, text) => {
                let at = at % lines.len();
                if at != kept {
                    lines[at] = text.clone();
                }
            }
        }
    }
    kept
}

proptest! {
    #[test]
    fn 바뀌지_않은_줄은_어떤_편집_뒤에도_찾으면_같은_글이고_같은_글이_하나뿐이면_반드시_그_자리로_찾는다(
        lines in prop::collection::vec(line(), 1..10),
        pick in 0..10usize,
        edits in prop::collection::vec(edit(), 0..8),
    ) {
        let kept = pick % lines.len();
        let before = Doc::Lines(lines.clone());
        let anchor = before.anchor(&UnitAt::Line { line: kept + 1 }).expect("있는 줄");
        let mut after = lines.clone();
        let moved_to = apply(&mut after, kept, &edits);
        let doc = Doc::Lines(after.clone());
        let found = doc.relocate(&anchor, &before);
        if let Some(found) = &found {
            prop_assert_eq!(doc.content(found), Some(lines[kept].clone()));
        }
        if after.iter().filter(|text| **text == lines[kept]).count() == 1 {
            prop_assert_eq!(found, Some(Anchor::Line { line: moved_to + 1, text: lines[kept].clone() }));
        }
    }

    #[test]
    fn 다시_찾은_줄은_언제나_앵커와_같은_글이다(
        before in prop::collection::vec(line(), 1..8),
        after in prop::collection::vec(line(), 0..8),
        pick in 0..8usize,
    ) {
        let old = Doc::Lines(before.clone());
        let anchor = old.anchor(&UnitAt::Line { line: pick % before.len() + 1 }).expect("있는 줄");
        let doc = Doc::Lines(after);
        if let Some(found) = doc.relocate(&anchor, &old) {
            prop_assert_eq!(doc.content(&found), Some(before[pick % before.len()].clone()));
        }
    }

    #[test]
    fn 열쇠와_칸이_남은_칸은_어떤_행_편집_뒤에도_다시_찾고_값은_지금_표의_값이다(
        rows in prop::collection::btree_map("[0-9]", ("[ab]{0,2}", "[ab]{0,2}"), 1..6),
        extra in prop::collection::btree_map("[0-9]", ("[ab]{0,2}", "[ab]{0,2}"), 0..4),
        pick in 0..6usize,
        value in "[ab]{0,2}",
    ) {
        let header = vec!["id".to_owned(), "x".to_owned(), "y".to_owned()];
        let to_rows = |map: &std::collections::BTreeMap<String, (String, String)>| -> Vec<Vec<String>> {
            map.iter().map(|(key, (x, y))| vec![key.clone(), x.clone(), y.clone()]).collect()
        };
        let key = rows.keys().nth(pick % rows.len()).expect("있는 열쇠").clone();
        let old = Doc::Table { header: header.clone(), rows: to_rows(&rows) };
        let anchor = old
            .anchor(&UnitAt::Cell { key: key.clone(), column: "y".into(), column_index: None })
            .expect("있는 칸");
        // 다른 행을 더하고 지우고 고치며 차례를 뒤집고, 고른 행의 y 칸에는 새 값을 둔다.
        let mut after = extra.clone();
        after.insert(key.clone(), ("z".into(), value.clone()));
        let mut after_rows = to_rows(&after);
        after_rows.reverse();
        let doc = Doc::Table { header, rows: after_rows };
        let found = doc.relocate(&anchor, &old).expect("열쇠와 칸이 남았다");
        prop_assert_eq!(doc.content(&found), Some(value));
    }
}

#[test]
fn csv_의_칸을_바꾸면_그_칸만_바뀌고_줄_끝은_원래_표를_따른다() {
    let bytes = b"id,amount\r\n1,100\r\n2,200\r\n";
    let doc = Csv.read(bytes).expect("표");
    let anchor = doc
        .anchor(&UnitAt::Cell {
            key: "2".into(),
            column: "amount".into(),
            column_index: None,
        })
        .expect("칸");
    let changed = Csv.replace(bytes, &anchor, "250").expect("바꾸기");
    assert_eq!(changed, b"id,amount\r\n1,100\r\n2,250\r\n");
}

#[test]
fn csv_의_열쇠_칸과_없는_행은_바꾸지_않는다() {
    let bytes = write(&[vec!["id".into(), "v".into()], vec!["1".into(), "a".into()]]);
    let key = Anchor::Cell {
        key: "1".into(),
        column: "id".into(),
        column_index: 0,
    };
    assert!(Csv.replace(bytes.as_bytes(), &key, "9").is_err());
    let gone = Anchor::Cell {
        key: "2".into(),
        column: "v".into(),
        column_index: 1,
    };
    assert!(Csv.replace(bytes.as_bytes(), &gone, "b").is_err());
}

#[test]
fn markdown_의_줄을_바꾸면_그_줄의_글만_바뀌고_줄_끝은_그대로다() {
    let bytes = "# 제목\r\n\r\n본문\r\n".as_bytes();
    let doc = Markdown.read(bytes).expect("글");
    let anchor = doc.anchor(&UnitAt::Line { line: 3 }).expect("셋째 줄");
    let changed = Markdown
        .replace(bytes, &anchor, "본문 고침")
        .expect("바꾸기");
    assert_eq!(changed, "# 제목\r\n\r\n본문 고침\r\n".as_bytes());
}

#[test]
fn markdown_의_줄이_가리킨_글과_다르면_바꾸지_않는다() {
    let anchor = Anchor::Line {
        line: 1,
        text: "옛 글".into(),
    };
    assert!(
        Markdown
            .replace("새 글\n".as_bytes(), &anchor, "x")
            .is_err()
    );
}
