//! 변경 사항: 한 파일의 두 판 사이에 무엇이 바뀌었는지를 형식의 단위(CSV 의 칸 · Markdown 의 줄 · 한글 문서의 문단)로 적는다.
//!
//! 합치기 엔진(`FormatMerge`)과 같은 자리에 두고, 같은 셈(`sequence`)을 쓴다. 엔진이 없는 형식이나 읽지 못한 파일은 단위 없이
//! 「바이트가 바뀌었다」만 알린다(부르는 쪽이 해시와 크기로 적는다).

use std::collections::BTreeMap;

use higgs_core::DrivePath;
use serde::{Deserialize, Serialize};

use crate::MergeError;
use crate::sequence::{self, SequenceError};

/// 바뀐 단위 하나. 없던 것을 넣었으면 `before` 가, 지웠으면 `after` 가 없다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Unit {
    /// CSV 의 칸 하나. 행은 첫 칸(열쇠)으로, 칸은 머리 행의 이름과 자리로 가리킨다.
    /// 행을 더하거나 지웠으면 열쇠 칸을 포함한 그 행의 모든 칸이 하나씩 나온다.
    Cell {
        key: String,
        column: String,
        /// 칸의 자리(0부터). 머리 행에 같은 이름의 칸이 둘 이상이면 이름만으로는 어느 칸인지 모르므로 이것으로 가린다.
        column_index: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        before: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after: Option<String>,
    },
    /// 글의 줄 하나. 줄 번호는 1부터 세고, `before_line` 은 앞 판의, `after_line` 은 뒤 판의 번호다.
    Line {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        before_line: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after_line: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        before: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after: Option<String>,
    },
    /// 한글 문서의 문단 하나. 자리는 문서의 모든 구역을 이어 0부터 센다. 글은 문단의 글자만이고, 모양만 바꾼 문단은 글이 같게 나온다.
    Paragraph {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        before_index: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after_index: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        before: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        after: Option<String>,
    },
}

/// 변경 사항을 형식의 단위로 적는 엔진.
pub trait FormatDiff: Sync {
    fn name(&self) -> &'static str;
    /// 앞 판에서 뒤 판으로 바뀐 단위. `before` 가 없으면 새 파일, `after` 가 없으면 지운 파일이다.
    /// 이 형식으로 읽지 못하거나 너무 커서 견주지 않으면 오류이고, 부르는 쪽은 바이트가 바뀐 것만 알린다.
    fn diff(&self, before: Option<&[u8]>, after: Option<&[u8]>) -> Result<Vec<Unit>, MergeError>;
}

/// 경로의 확장자로 변경 사항의 엔진을 고른다. 합치기 엔진이 있는 글 형식 가운데 CSV 와 Markdown 이다.
pub fn for_path(path: &DrivePath) -> Option<&'static dyn FormatDiff> {
    match crate::for_path(path)?.name() {
        "csv" => Some(&crate::csv::Csv),
        "markdown" => Some(&crate::markdown::Markdown),
        _ => None,
    }
}

/// 글을 줄로 나눈다. 줄 끝(`\n` · `\r\n`)은 빼고, 마지막 줄바꿈은 빈 줄을 하나 더 만들지 않는다.
///
/// 그래서 줄 끝만의 변경(CRLF 를 LF 로, 마지막 줄바꿈 더하기)은 줄의 변경으로 나오지 않는다. 합치기 엔진도 그것을 고침으로 보지 않는다.
pub fn text_lines(text: &str) -> Vec<&str> {
    text.lines().collect()
}

/// UTF-8 글로 읽는다. 없는 판은 빈 글이다.
pub(crate) fn utf8(bytes: Option<&[u8]>) -> Result<&str, MergeError> {
    match bytes {
        None => Ok(""),
        Some(bytes) => std::str::from_utf8(bytes)
            .map_err(|_| MergeError::Unsupported("UTF-8 이 아닌 글은 견주지 않습니다".into())),
    }
}

fn too_large(_: SequenceError) -> MergeError {
    MergeError::Unsupported("바뀐 부분이 너무 커 줄마다 견주지 않습니다".into())
}

/// 두 줄 목록 사이의 줄 단위 변경.
pub fn line_units(before: &[&str], after: &[&str]) -> Result<Vec<Unit>, MergeError> {
    Ok(sequence::edits(before, after)
        .map_err(too_large)?
        .into_iter()
        .map(|edit| Unit::Line {
            before_line: edit.before_at.map(|at| at + 1),
            after_line: edit.after_at.map(|at| at + 1),
            before: edit.before_at.map(|at| before[at].to_owned()),
            after: edit.after_at.map(|at| after[at].to_owned()),
        })
        .collect())
}

/// 단위를 적용할 수 없다: 단위가 가리키는 자리나 값이 앞 판과 맞지 않는다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApplyError(pub String);

/// 앞 판의 줄에 줄 단위 변경을 적용한 뒤 판의 줄.
///
/// 뒤 판의 줄 가운데 단위가 `after_line` 으로 가리키는 자리에는 그 글이 들어가고, 나머지 자리는 단위가 `before_line` 으로
/// 가리키지 않은 앞 판의 줄이 차례대로 채운다. 줄 단위가 아닌 것은 무시하지 않고 거절한다.
pub fn apply_lines(before: &[String], units: &[Unit]) -> Result<Vec<String>, ApplyError> {
    let mut removed = vec![false; before.len()];
    let mut placed: BTreeMap<usize, &String> = BTreeMap::new();
    for unit in units {
        let Unit::Line {
            before_line,
            after_line,
            before: old,
            after: new,
        } = unit
        else {
            return Err(ApplyError("줄이 아닌 단위입니다".into()));
        };
        if let Some(line) = before_line {
            let at = line
                .checked_sub(1)
                .filter(|at| *at < before.len())
                .ok_or_else(|| ApplyError(format!("앞 판에 {line} 번째 줄이 없습니다")))?;
            if old.as_ref() != Some(&before[at]) || removed[at] {
                return Err(ApplyError(format!(
                    "앞 판의 {line} 번째 줄과 맞지 않습니다"
                )));
            }
            removed[at] = true;
        }
        if let Some(line) = after_line {
            let text = new
                .as_ref()
                .ok_or_else(|| ApplyError(format!("뒤 판의 {line} 번째 줄에 글이 없습니다")))?;
            if placed.insert(*line, text).is_some() {
                return Err(ApplyError(format!(
                    "뒤 판의 {line} 번째 줄이 두 번 나옵니다"
                )));
            }
        }
    }
    let mut kept = before
        .iter()
        .zip(&removed)
        .filter(|(_, removed)| !**removed)
        .map(|(line, _)| line);
    let total = kept.clone().count() + placed.len();
    let mut out = Vec::with_capacity(total);
    for line in 1..=total {
        match placed.get(&line) {
            Some(text) => out.push((*text).clone()),
            None => out.push(
                kept.next()
                    .ok_or_else(|| ApplyError("남은 줄이 모자랍니다".into()))?
                    .clone(),
            ),
        }
    }
    if placed.keys().any(|line| *line == 0 || *line > total) {
        return Err(ApplyError("뒤 판의 줄 번호가 범위 밖입니다".into()));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    #[test]
    fn 변경_사항의_엔진은_csv_와_markdown_에만_있다() {
        assert_eq!(for_path(&p("/표.CSV")).map(|e| e.name()), Some("csv"));
        assert_eq!(for_path(&p("/노트.md")).map(|e| e.name()), Some("markdown"));
        assert!(for_path(&p("/log.jsonl")).is_none());
        assert!(for_path(&p("/그림.png")).is_none());
    }

    #[test]
    fn 줄_끝과_마지막_줄바꿈은_줄로_세지_않는다() {
        assert_eq!(text_lines("a\r\nb\n"), vec!["a", "b"]);
        assert_eq!(text_lines("a\nb"), vec!["a", "b"]);
        assert_eq!(text_lines(""), Vec::<&str>::new());
        assert_eq!(text_lines("\n"), vec![""]);
        assert_eq!(text_lines("a\n\n"), vec!["a", ""]);
    }

    #[test]
    fn 줄_단위는_앞뒤_판의_번호와_글을_함께_적는다() {
        let units = line_units(&["가", "나", "다"], &["가", "나 고침", "다", "라"]).expect("견줌");
        assert_eq!(
            units,
            vec![
                Unit::Line {
                    before_line: Some(2),
                    after_line: Some(2),
                    before: Some("나".into()),
                    after: Some("나 고침".into()),
                },
                Unit::Line {
                    before_line: None,
                    after_line: Some(4),
                    before: None,
                    after: Some("라".into()),
                },
            ]
        );
    }

    #[test]
    fn 단위는_kind_로_구분한_json_으로_나가고_없는_쪽은_적지_않는다() {
        let unit = Unit::Cell {
            key: "1".into(),
            column: "값".into(),
            column_index: 1,
            before: None,
            after: Some("x".into()),
        };
        assert_eq!(
            serde_json::to_value(&unit).expect("직렬화"),
            serde_json::json!({ "kind": "cell", "key": "1", "column": "값", "column_index": 1, "after": "x" })
        );
    }

    #[test]
    fn 앞_판과_맞지_않는_줄_단위는_적용하지_않는다() {
        let before = vec!["가".to_owned()];
        let wrong = [Unit::Line {
            before_line: Some(1),
            after_line: None,
            before: Some("나".into()),
            after: None,
        }];
        assert!(apply_lines(&before, &wrong).is_err());
    }
}
