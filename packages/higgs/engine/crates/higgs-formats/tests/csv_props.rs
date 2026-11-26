//! CSV 엔진의 속성 테스트.

use higgs_formats::FormatMerge;
use higgs_formats::csv::{Csv, parse, write};
use proptest::prelude::*;

/// 머리 행과 열쇠가 모두 다른 표. 칸에는 쉼표 · 따옴표 · 줄바꿈도 섞는다.
fn table() -> impl Strategy<Value = Vec<Vec<String>>> {
    prop::collection::btree_map(
        "[0-9]{1,2}",
        prop::collection::vec("[a-c,\"\n ]{0,3}", 2),
        0..6,
    )
    .prop_map(|rows| {
        let mut out = vec![vec!["id".to_owned(), "x".to_owned(), "y".to_owned()]];
        out.extend(rows.into_iter().map(|(key, cells)| {
            let mut row = vec![key];
            row.extend(cells);
            row
        }));
        out
    })
}

proptest! {
    #[test]
    fn 쓴_csv_를_다시_읽으면_같은_표다(table in table()) {
        prop_assert_eq!(parse(&write(&table)), Ok(table));
    }

    #[test]
    fn 한쪽이_base_그대로면_합친_결과는_다른_쪽과_행의_순서까지_같다(base in table(), other in table()) {
        let (base, other) = (write(&base), write(&other));
        for (head, mine) in [(&base, &other), (&other, &base)] {
            let merged = Csv.merge(Some(base.as_bytes()), head.as_bytes(), mine.as_bytes()).expect("한쪽만 바뀌었다");
            prop_assert_eq!(String::from_utf8(merged).expect("utf-8"), other.clone());
        }
    }

    #[test]
    fn head_와_mine_을_바꿔도_합쳐지는지는_같다(base in table(), a in table(), b in table()) {
        let (base, a, b) = (write(&base), write(&a), write(&b));
        let ab = Csv.merge(Some(base.as_bytes()), a.as_bytes(), b.as_bytes()).is_ok();
        let ba = Csv.merge(Some(base.as_bytes()), b.as_bytes(), a.as_bytes()).is_ok();
        prop_assert_eq!(ab, ba);
    }
}

mod changes {
    use super::table;
    use higgs_formats::FormatDiff;
    use higgs_formats::csv::{Csv, apply_cells, write};
    use proptest::prelude::*;
    use std::collections::BTreeMap;

    /// 오라클: 표를 열쇠 → (칸 이름 → 값) 으로 직접 옮긴다(엔진의 읽기를 부르지 않는다).
    fn oracle(rows: &[Vec<String>]) -> BTreeMap<String, BTreeMap<String, String>> {
        let header = &rows[0];
        rows[1..]
            .iter()
            .map(|row| {
                (
                    row[0].clone(),
                    header.iter().cloned().zip(row.iter().cloned()).collect(),
                )
            })
            .collect()
    }

    proptest! {
        #[test]
        fn 칸_단위_변경을_앞_판의_표에_적용하면_뒤_판의_표가_된다(before in table(), after in table()) {
            let units = Csv.diff(Some(write(&before).as_bytes()), Some(write(&after).as_bytes())).expect("같은 머리 행");
            prop_assert_eq!(apply_cells(&oracle(&before), &units), Ok(oracle(&after)));
        }

        #[test]
        fn 새_표와_지운_표도_칸_단위로_적용된다(rows in table()) {
            let added = Csv.diff(None, Some(write(&rows).as_bytes())).expect("표다");
            prop_assert_eq!(apply_cells(&BTreeMap::new(), &added), Ok(oracle(&rows)));
            let deleted = Csv.diff(Some(write(&rows).as_bytes()), None).expect("표다");
            prop_assert_eq!(apply_cells(&oracle(&rows), &deleted), Ok(BTreeMap::new()));
        }
    }
}
