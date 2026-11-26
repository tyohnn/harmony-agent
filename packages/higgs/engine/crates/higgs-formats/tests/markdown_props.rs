//! Markdown 엔진의 속성 테스트.

use higgs_formats::FormatMerge;
use higgs_formats::markdown::Markdown;
use proptest::prelude::*;

/// 본문의 줄 하나: 글과 줄 끝. 글을 `[ab]{0,2}` 로 좁혀 빈 줄과 같은 줄이 자주 나오게 한다.
fn body() -> impl Strategy<Value = Vec<(String, &'static str)>> {
    prop::collection::vec(("[ab]{0,2}", prop::bool::ANY), 2..8).prop_map(|lines| {
        lines
            .into_iter()
            .map(|(text, crlf)| (text, if crlf { "\r\n" } else { "\n" }))
            .collect()
    })
}

/// 줄들을 문서로 쓴다. `open_end` 면 마지막 줄의 줄 끝을 뺀다.
fn write(front: bool, lines: &[(String, &str)], open_end: bool) -> String {
    let mut out = String::new();
    if front {
        out.push_str("---\ntitle: a\n---\n");
    }
    for (index, (text, end)) in lines.iter().enumerate() {
        out.push_str(text);
        let last = index + 1 == lines.len();
        if !(last && open_end) {
            out.push_str(end);
        }
    }
    out
}

proptest! {
    // 오라클은 엔진을 부르지 않는다. 줄 i 와 j 를 고쳤으면 답은 base 의 두 줄 글만 바꾸고 줄 끝은 그대로 둔 문서다.
    #[test]
    fn 서로_다른_줄을_고치면_어떤_문서든_두_고침이_모두_남는다(
        front in prop::bool::ANY,
        lines in body(),
        open_end in prop::bool::ANY,
        i in 0usize..8,
        j in 0usize..8,
    ) {
        let (i, j) = (i % lines.len(), j % lines.len());
        prop_assume!(i != j);
        let edit = |at: usize, text: &str| {
            let mut out = lines.clone();
            out[at].0 = text.to_owned();
            out
        };
        // 빈 마지막 줄은 줄 끝을 빼면 사라지므로 줄 끝을 남긴다.
        let open_end = open_end && !lines[lines.len() - 1].0.is_empty();
        let base = write(front, &lines, open_end);
        let head = write(front, &edit(i, "머리"), open_end);
        let mine = write(front, &edit(j, "내것"), open_end);
        let mut both = edit(i, "머리");
        both[j].0 = "내것".to_owned();
        let expected = write(front, &both, open_end);
        let merged = Markdown
            .merge(Some(base.as_bytes()), head.as_bytes(), mine.as_bytes())
            .expect("서로 다른 줄을 고쳤다");
        prop_assert_eq!(String::from_utf8(merged).expect("utf-8"), expected);
    }
}

mod changes {
    use higgs_formats::FormatDiff;
    use higgs_formats::diff::{Unit, apply_lines};
    use higgs_formats::markdown::Markdown;
    use proptest::prelude::*;

    /// 줄 끝이 섞인 글과 그 글의 줄. 줄을 `[ab]{0,2}` 로 좁혀 같은 줄과 빈 줄이 자주 나오게 한다.
    ///
    /// 오라클의 줄은 글을 나눠 얻지 않고 글을 만든 줄 목록 그대로다(표준 라이브러리의 `lines` 와 엔진의 나누기를 부르지 않는다).
    /// 마지막 줄이 빈 줄이면 줄 끝을 빼지 않는다. 빼면 그 줄이 글에서 사라진다.
    fn text() -> impl Strategy<Value = (String, Vec<String>)> {
        (
            prop::collection::vec(("[ab]{0,2}", prop::bool::ANY), 0..7),
            prop::bool::ANY,
        )
            .prop_map(|(lines, open_end)| {
                let open_end = open_end && lines.last().is_some_and(|(line, _)| !line.is_empty());
                let mut out = String::new();
                for (index, (line, crlf)) in lines.iter().enumerate() {
                    out.push_str(line);
                    if !(open_end && index + 1 == lines.len()) {
                        out.push_str(if *crlf { "\r\n" } else { "\n" });
                    }
                }
                (out, lines.into_iter().map(|(line, _)| line).collect())
            })
    }

    /// 오라클: 두 줄 목록의 가장 긴 공통 부분 열의 길이(표로 센다).
    fn oracle_common(before: &[String], after: &[String]) -> usize {
        let mut table = vec![vec![0usize; after.len() + 1]; before.len() + 1];
        for i in (0..before.len()).rev() {
            for j in (0..after.len()).rev() {
                table[i][j] = if before[i] == after[j] {
                    table[i + 1][j + 1] + 1
                } else {
                    table[i + 1][j].max(table[i][j + 1])
                };
            }
        }
        table[0][0]
    }

    proptest! {
        #[test]
        fn 줄_단위_변경을_앞_판에_적용하면_뒤_판의_줄이_된다(
            (before, before_lines) in text(), (after, after_lines) in text(),
        ) {
            let units = Markdown.diff(Some(before.as_bytes()), Some(after.as_bytes())).expect("글이다");
            prop_assert_eq!(apply_lines(&before_lines, &units), Ok(after_lines));
        }

        #[test]
        fn 어떤_두_글이든_바꾸지_않은_줄은_단위로_나오지_않는다(
            (before, before_lines) in text(), (after, after_lines) in text(),
        ) {
            let units = Markdown.diff(Some(before.as_bytes()), Some(after.as_bytes())).expect("글이다");
            // 단위에 들지 않은 앞 판의 줄이 두 판이 함께 가진 줄의 가장 긴 열과 같은 수여야 한다. 더 적으면 그대로 둔 줄을 단위로 냈다.
            let touched = units
                .iter()
                .filter(|unit| matches!(unit, Unit::Line { before_line: Some(_), .. }))
                .count();
            prop_assert_eq!(before_lines.len() - touched, oracle_common(&before_lines, &after_lines), "{:?}", units);
            for unit in &units {
                if let Unit::Line { before: Some(old), after: Some(new), .. } = unit {
                    prop_assert_ne!(old, new, "같은 글의 줄을 고침으로 냈다");
                }
            }
        }

        #[test]
        fn 새_파일과_지운_파일도_줄_단위로_적용된다((text, lines) in text()) {
            let added = Markdown.diff(None, Some(text.as_bytes())).expect("글이다");
            prop_assert_eq!(apply_lines(&[], &added), Ok(lines.clone()));
            let deleted = Markdown.diff(Some(text.as_bytes()), None).expect("글이다");
            prop_assert_eq!(apply_lines(&lines, &deleted), Ok(Vec::new()));
        }

        #[test]
        fn 같은_글이면_변경_사항이_없다((text, _) in text()) {
            prop_assert!(Markdown.diff(Some(text.as_bytes()), Some(text.as_bytes())).expect("글이다").is_empty());
        }
    }
}
