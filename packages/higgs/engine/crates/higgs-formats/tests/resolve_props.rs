//! 충돌 사항: 합치지 못한 자리를 칸 · 행 · 줄 덩어리로 보여 주고, 고른 답으로 다시 합친다.

use higgs_formats::FormatMerge;
use higgs_formats::csv::{Csv, write};
use higgs_formats::jsonl::Jsonl;
use higgs_formats::markdown::Markdown;
use higgs_formats::resolve::{Answer, ConflictUnit, FormatResolve, Pick, Resolution};
use proptest::prelude::*;

fn open(resolution: Resolution) -> Vec<higgs_formats::resolve::UnitConflict> {
    match resolution {
        Resolution::Open(conflicts) => conflicts,
        Resolution::Merged(bytes) => {
            panic!("충돌이 남아야 한다: {}", String::from_utf8_lossy(&bytes))
        }
    }
}

fn merged(resolution: Resolution) -> String {
    match resolution {
        Resolution::Merged(bytes) => String::from_utf8(bytes).expect("utf-8"),
        Resolution::Open(conflicts) => panic!("모두 답했다: {conflicts:?}"),
    }
}

fn answer(unit: ConflictUnit, pick: Pick, text: Option<&str>) -> Answer {
    Answer {
        unit,
        pick,
        text: text.map(str::to_owned),
    }
}

#[test]
fn 표의_칸_충돌은_원본_제안_직접_쓰기로_고르고_둘_다는_고를_수_없다() {
    let (base, head, mine) = (
        "id,amount\n1,100\n2,200\n",
        "id,amount\n1,110\n2,200\n",
        "id,amount\n1,150\n2,250\n",
    );
    let resolve = |answers: &[Answer]| {
        Csv.resolve(
            Some(base.as_bytes()),
            head.as_bytes(),
            mine.as_bytes(),
            answers,
        )
        .expect("표")
    };
    let conflicts = open(resolve(&[]));
    assert_eq!(conflicts.len(), 1);
    let cell = ConflictUnit::Cell {
        key: "1".into(),
        column: "amount".into(),
        column_index: 1,
    };
    assert_eq!(conflicts[0].unit, cell);
    assert_eq!(
        (
            conflicts[0].base.as_deref(),
            conflicts[0].current.as_deref(),
            conflicts[0].proposed.as_deref()
        ),
        (Some("100"), Some("110"), Some("150"))
    );
    assert!(!conflicts[0].choices.contains(&Pick::Both));
    assert_eq!(
        merged(resolve(&[answer(cell.clone(), Pick::Current, None)])),
        "id,amount\n1,110\n2,250\n"
    );
    assert_eq!(
        merged(resolve(&[answer(cell.clone(), Pick::Proposed, None)])),
        "id,amount\n1,150\n2,250\n"
    );
    assert_eq!(
        merged(resolve(&[answer(cell.clone(), Pick::Custom, Some("130"))])),
        "id,amount\n1,130\n2,250\n"
    );
    assert_eq!(open(resolve(&[answer(cell, Pick::Both, None)])).len(), 1);
}

#[test]
fn 한쪽이_지운_행을_다른_쪽이_고쳤으면_행_충돌이고_고른_쪽의_행이_남는다() {
    let (base, head, mine) = ("id,v\n1,a\n2,b\n", "id,v\n2,b\n", "id,v\n1,a2\n2,b\n");
    let resolve = |answers: &[Answer]| {
        Csv.resolve(
            Some(base.as_bytes()),
            head.as_bytes(),
            mine.as_bytes(),
            answers,
        )
        .expect("표")
    };
    let conflicts = open(resolve(&[]));
    let row = ConflictUnit::Row { key: "1".into() };
    assert_eq!(conflicts[0].unit, row);
    assert_eq!(conflicts[0].current, None);
    assert_eq!(conflicts[0].proposed.as_deref(), Some("1,a2"));
    assert_eq!(
        merged(resolve(&[answer(row.clone(), Pick::Current, None)])),
        "id,v\n2,b\n"
    );
    assert_eq!(
        merged(resolve(&[answer(row.clone(), Pick::Proposed, None)])),
        "id,v\n1,a2\n2,b\n"
    );
    assert_eq!(
        merged(resolve(&[answer(row.clone(), Pick::Custom, Some("1,c"))])),
        "id,v\n1,c\n2,b\n"
    );
    assert!(
        Csv.resolve(
            Some(base.as_bytes()),
            head.as_bytes(),
            mine.as_bytes(),
            &[answer(row, Pick::Custom, Some("9,c"))]
        )
        .is_err()
    );
}

#[test]
fn 같은_줄을_다르게_고치면_줄_덩어리_충돌이고_둘_다는_원본_뒤에_제안을_잇는다() {
    let (base, head, mine) = (
        "# 제목\n\n본문\n",
        "# 제목\n\n본문 원본\n",
        "# 제목\n\n본문 제안\n",
    );
    let resolve = |answers: &[Answer]| {
        Markdown
            .resolve(
                Some(base.as_bytes()),
                head.as_bytes(),
                mine.as_bytes(),
                answers,
            )
            .expect("글")
    };
    let conflicts = open(resolve(&[]));
    let lines = ConflictUnit::Lines { line: 3 };
    assert_eq!(conflicts[0].unit, lines);
    assert_eq!(
        conflicts[0].message,
        "3번째 줄 둘레를 양쪽이 다르게 고쳤습니다"
    );
    assert_eq!(conflicts[0].choices.len(), 4);
    assert_eq!(
        merged(resolve(&[answer(lines.clone(), Pick::Both, None)])),
        "# 제목\n\n본문 원본\n본문 제안\n"
    );
    assert_eq!(
        merged(resolve(&[answer(
            lines.clone(),
            Pick::Custom,
            Some("첫 줄\n둘째 줄")
        )])),
        "# 제목\n\n첫 줄\n둘째 줄\n"
    );
    assert_eq!(
        merged(resolve(&[answer(lines, Pick::Proposed, None)])),
        "# 제목\n\n본문 제안\n"
    );
}

#[test]
fn 머리_행이_바뀐_표와_양쪽이_따로_만든_글은_단위로_고르지_못한다() {
    assert!(
        Csv.resolve(Some(b"id,v\n1,a\n"), b"id,w\n1,a\n", b"id,v\n1,b\n", &[])
            .is_err()
    );
    assert!(Markdown.resolve(None, b"a\n", b"b\n", &[]).is_err());
}

/// 합치기 엔진 · 충돌 사항 엔진과, 그 엔진에 줄 세 판(base · head · mine).
type Engine<'a> = (
    &'a dyn FormatMerge,
    &'a dyn FormatResolve,
    (&'a str, &'a str, &'a str),
);

/// 열쇠가 같은 행들의 표. 칸은 좁게 골라 양쪽이 같은 칸을 고치는 일이 자주 나오게 한다.
fn cells() -> impl Strategy<Value = Vec<(String, String)>> {
    prop::collection::vec(("[ab]", "[ab]"), 1..5)
}

fn table(rows: &[(String, String)]) -> String {
    let mut out = vec![vec!["id".to_owned(), "x".to_owned(), "y".to_owned()]];
    for (index, (x, y)) in rows.iter().enumerate() {
        out.push(vec![index.to_string(), x.clone(), y.clone()]);
    }
    write(&out)
}

proptest! {
    // 오라클은 칸마다 따로 본다: 같으면 그 값, 한쪽만 바꿨으면 그쪽, 양쪽이 다르게 바꿨으면 고른 쪽이다.
    #[test]
    fn 어떤_칸_충돌이든_고른_쪽의_값이_그_칸에_들어가고_다른_칸은_합친_값이다(
        base in cells(),
        head in cells(),
        mine in cells(),
        proposed in any::<bool>(),
    ) {
        let len = base.len().min(head.len()).min(mine.len());
        let (base, head, mine) = (&base[..len], &head[..len], &mine[..len]);
        let pick = if proposed { Pick::Proposed } else { Pick::Current };
        let first = Csv
            .resolve(Some(table(base).as_bytes()), table(head).as_bytes(), table(mine).as_bytes(), &[])
            .expect("표");
        let answers: Vec<Answer> = match first {
            Resolution::Merged(_) => Vec::new(),
            Resolution::Open(conflicts) => conflicts
                .into_iter()
                .map(|conflict| Answer { unit: conflict.unit, pick, text: None })
                .collect(),
        };
        let result = Csv
            .resolve(Some(table(base).as_bytes()), table(head).as_bytes(), table(mine).as_bytes(), &answers)
            .expect("표");
        let one = |b: &String, h: &String, m: &String| -> String {
            let mine_wins = (b == h && h != m) || (b != h && b != m && h != m && proposed);
            if mine_wins { m.clone() } else { h.clone() }
        };
        let expected: Vec<(String, String)> = (0..len)
            .map(|i| (one(&base[i].0, &head[i].0, &mine[i].0), one(&base[i].1, &head[i].1, &mine[i].1)))
            .collect();
        prop_assert_eq!(merged(result), table(&expected));
    }

    #[test]
    fn 어떤_세_글이든_남은_줄_충돌을_모두_한쪽으로_고르면_합쳐진다(
        base in prop::collection::vec("[ab]{0,1}", 0..6),
        head in prop::collection::vec("[ab]{0,1}", 0..6),
        mine in prop::collection::vec("[ab]{0,1}", 0..6),
        pick in prop_oneof![Just(Pick::Current), Just(Pick::Proposed), Just(Pick::Both)],
    ) {
        let text = |lines: &[String]| lines.iter().map(|line| format!("{line}\n")).collect::<String>();
        let (base, head, mine) = (text(&base), text(&head), text(&mine));
        let first = Markdown.resolve(Some(base.as_bytes()), head.as_bytes(), mine.as_bytes(), &[]).expect("글");
        let answers: Vec<Answer> = match first {
            Resolution::Merged(_) => Vec::new(),
            Resolution::Open(conflicts) => conflicts
                .into_iter()
                .map(|conflict| Answer { unit: conflict.unit, pick, text: None })
                .collect(),
        };
        let result = Markdown.resolve(Some(base.as_bytes()), head.as_bytes(), mine.as_bytes(), &answers).expect("글");
        prop_assert!(matches!(result, Resolution::Merged(_)));
    }

    // 오라클은 합치기 엔진이다: 답 없이 견준 충돌 사항이 비면 합치기가 되고 같은 바이트이며, 합치기가 되면 충돌 사항이 없다.
    #[test]
    fn 어떤_세_판이든_엔진마다_충돌_사항이_없으면_합치기가_되고_합치기가_되면_충돌_사항이_없다(
        base in prop::collection::vec("[ab]{0,1}", 0..5),
        head in prop::collection::vec("[ab]{0,1}", 0..5),
        mine in prop::collection::vec("[ab]{0,1}", 0..5),
        rows in prop::collection::vec(cells(), 3..4),
    ) {
        let text = |lines: &[String]| lines.iter().map(|line| format!("{line}\n")).collect::<String>();
        let (b, h, m) = (text(&base), text(&head), text(&mine));
        let tables = (table(&rows[0]), table(&rows[1]), table(&rows[2]));
        let engines: [Engine; 3] = [
            (&Markdown, &Markdown, (&b, &h, &m)),
            (&Jsonl, &Jsonl, (&b, &h, &m)),
            (&Csv, &Csv, (&tables.0, &tables.1, &tables.2)),
        ];
        for (merge, resolve, (b, h, m)) in engines {
            let merged = merge.merge(Some(b.as_bytes()), h.as_bytes(), m.as_bytes());
            let resolved = resolve.resolve(Some(b.as_bytes()), h.as_bytes(), m.as_bytes(), &[]);
            match (merged, resolved) {
                (Ok(bytes), Ok(Resolution::Merged(same))) => prop_assert_eq!(bytes, same),
                (Err(_), Ok(Resolution::Open(open))) => prop_assert!(!open.is_empty()),
                (Err(_), Err(_)) => {}
                (merged, resolved) => prop_assert!(false, "{}: {:?} / {:?}", resolve.name(), merged, resolved),
            }
        }
    }
}
