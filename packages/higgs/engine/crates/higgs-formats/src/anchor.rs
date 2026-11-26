//! 의견이 가리키는 자리(앵커): 파일 안의 단위 하나(CSV 의 칸 · Markdown 의 줄 · 한글 문서의 문단)를 가리키고, 새 버전이 오면 그 단위를 다시 찾는다.
//!
//! - 칸은 열쇠와 칸 이름(같은 이름이 둘이면 자리)으로 찾는다. 값이 바뀌어도 같은 칸이다.
//! - 줄과 문단은 앞 판과 견준 가장 긴 공통 부분열(변경 사항과 같은 셈)로 옛 자리를 따라간다. 거기서 빠졌으면(옮긴 줄) 글(문단은 지문)이
//!   같은 것이 뒤 판에 꼭 하나일 때만 그것으로 본다. 여럿이면 지운 줄과 같은 글의 다른 줄일 수 있어 찾지 못한 것으로 둔다.
//!   글이 바뀐 줄은 다시 찾지 못하고, 부르는 쪽이 의견을 「지난 자리」(`outdated`)로 둔다.
//! - 수정 제안을 받아들일 때는 찾은 단위 하나의 글만 바꾼다(`FormatUnits::replace`). 단위 밖의 바이트는 그대로 둔다.

use higgs_core::DrivePath;
use serde::{Deserialize, Serialize};

use crate::MergeError;

/// 클라이언트가 가리키는 단위. 변경 사항의 단위(`Unit`)와 같은 이름과 번호로 가리킨다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum UnitAt {
    /// CSV 의 칸. 머리 행에 같은 이름의 칸이 둘 이상이면 `column_index` 가 있어야 한다.
    Cell {
        key: String,
        column: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        column_index: Option<usize>,
    },
    /// 글의 줄. 1부터 센다.
    Line { line: usize },
    /// 한글 문서의 문단. 문서의 모든 구역을 이어 0부터 센다.
    Paragraph { index: usize },
}

/// 저장하는 앵커. 다시 찾는 데 드는 것(줄의 글, 문단의 지문)을 함께 둔다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Anchor {
    Cell {
        key: String,
        column: String,
        column_index: usize,
    },
    Line {
        line: usize,
        text: String,
    },
    Paragraph {
        index: usize,
        text: String,
        /// 문단의 지문(모양까지 견준 것)의 해시. 글이 같아도 모양이 다른 문단을 가린다.
        print: String,
    },
}

impl Anchor {
    /// 클라이언트에게 보이는 자리(`UnitAt`). 저장한 글과 지문은 뺀다.
    pub fn at(&self) -> UnitAt {
        match self {
            Anchor::Cell {
                key,
                column,
                column_index,
            } => UnitAt::Cell {
                key: key.clone(),
                column: column.clone(),
                column_index: Some(*column_index),
            },
            Anchor::Line { line, .. } => UnitAt::Line { line: *line },
            Anchor::Paragraph { index, .. } => UnitAt::Paragraph { index: *index },
        }
    }
}

/// 한글 문서의 문단 하나: 지문의 해시와 글.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Para {
    pub print: String,
    pub text: String,
}

/// 단위를 찾을 수 있게 읽은 문서.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Doc {
    /// 머리 행과 행들. 행의 첫 칸이 열쇠다.
    Table {
        header: Vec<String>,
        rows: Vec<Vec<String>>,
    },
    /// 줄 끝을 뺀 줄들.
    Lines(Vec<String>),
    Paragraphs(Vec<Para>),
}

impl Doc {
    /// 그 단위를 가리키는 앵커. 문서에 그 단위가 없거나 형식이 다르면 없다.
    pub fn anchor(&self, at: &UnitAt) -> Option<Anchor> {
        match (self, at) {
            (
                Doc::Table { header, rows },
                UnitAt::Cell {
                    key,
                    column,
                    column_index,
                },
            ) => {
                rows.iter().find(|row| row[0] == *key)?;
                let index = match column_index {
                    Some(index) => (header.get(*index) == Some(column)).then_some(*index)?,
                    None => only(header, column)?,
                };
                Some(Anchor::Cell {
                    key: key.clone(),
                    column: column.clone(),
                    column_index: index,
                })
            }
            (Doc::Lines(lines), UnitAt::Line { line }) => {
                let text = lines.get(line.checked_sub(1)?)?;
                Some(Anchor::Line {
                    line: *line,
                    text: text.clone(),
                })
            }
            (Doc::Paragraphs(paras), UnitAt::Paragraph { index }) => {
                let para = paras.get(*index)?;
                Some(Anchor::Paragraph {
                    index: *index,
                    text: para.text.clone(),
                    print: para.print.clone(),
                })
            }
            _ => None,
        }
    }

    /// 앵커가 가리키는 단위의 지금 글. 그 자리에 그 단위가 없으면 없다(줄과 문단은 글 · 지문까지 같아야 한다).
    pub fn content(&self, anchor: &Anchor) -> Option<String> {
        match (self, anchor) {
            (
                Doc::Table { header, rows },
                Anchor::Cell {
                    key,
                    column,
                    column_index,
                },
            ) => {
                if header.get(*column_index) != Some(column) {
                    return None;
                }
                rows.iter()
                    .find(|row| row[0] == *key)
                    .map(|row| row[*column_index].clone())
            }
            (Doc::Lines(lines), Anchor::Line { line, text }) => lines
                .get(line.checked_sub(1)?)
                .filter(|found| *found == text)
                .cloned(),
            (Doc::Paragraphs(paras), Anchor::Paragraph { index, print, .. }) => paras
                .get(*index)
                .filter(|para| para.print == *print)
                .map(|para| para.text.clone()),
            _ => None,
        }
    }

    /// 앵커가 가리키던 앞 판(`before`)에서 이 판으로 앵커의 단위를 옮긴다. 찾지 못하면 없다.
    pub fn relocate(&self, anchor: &Anchor, before: &Doc) -> Option<Anchor> {
        match (self, anchor) {
            (
                Doc::Table { header, rows },
                Anchor::Cell {
                    key,
                    column,
                    column_index,
                },
            ) => {
                rows.iter().find(|row| row[0] == *key)?;
                let index = if header.get(*column_index) == Some(column) {
                    *column_index
                } else {
                    only(header, column)?
                };
                Some(Anchor::Cell {
                    key: key.clone(),
                    column: column.clone(),
                    column_index: index,
                })
            }
            (Doc::Lines(lines), Anchor::Line { line, text }) => {
                let from = line.saturating_sub(1);
                let followed = match before {
                    Doc::Lines(old) if old.get(from) == Some(text) => follow(old, lines, from),
                    _ => None,
                };
                let at = followed.or_else(|| sole(lines.iter().map(|found| found == text)))?;
                Some(Anchor::Line {
                    line: at + 1,
                    text: text.clone(),
                })
            }
            (Doc::Paragraphs(paras), Anchor::Paragraph { index, print, .. }) => {
                let followed = match before {
                    Doc::Paragraphs(old)
                        if old.get(*index).is_some_and(|para| para.print == *print) =>
                    {
                        let prints = |list: &[Para]| -> Vec<String> {
                            list.iter().map(|para| para.print.clone()).collect()
                        };
                        follow(&prints(old), &prints(paras), *index)
                    }
                    _ => None,
                };
                let at =
                    followed.or_else(|| sole(paras.iter().map(|para| para.print == *print)))?;
                Some(Anchor::Paragraph {
                    index: at,
                    text: paras[at].text.clone(),
                    print: print.clone(),
                })
            }
            _ => None,
        }
    }
}

/// 이름이 꼭 하나인 칸의 자리.
fn only(header: &[String], column: &str) -> Option<usize> {
    let mut found = header
        .iter()
        .enumerate()
        .filter(|(_, name)| *name == column);
    let (index, _) = found.next()?;
    found.next().is_none().then_some(index)
}

/// 앞 목록의 `from` 자리 항목이 뒤 목록에서 그대로 남은 자리(가장 긴 공통 부분열). 너무 커 견주지 않았으면 없다.
fn follow<T: PartialEq>(before: &[T], after: &[T], from: usize) -> Option<usize> {
    crate::sequence::matches(before, after)
        .ok()?
        .get(from)
        .copied()
        .flatten()
}

/// 참인 자리가 꼭 하나면 그 자리. 여럿이면 그 줄(문단)이 어느 것인지 모르므로 없다(지운 줄과 같은 글이 다른 곳에 남은 때).
fn sole(hits: impl Iterator<Item = bool>) -> Option<usize> {
    let mut found = hits.enumerate().filter(|(_, hit)| *hit).map(|(at, _)| at);
    let first = found.next()?;
    found.next().is_none().then_some(first)
}

/// 단위를 읽고 바꾸는 형식 엔진.
pub trait FormatUnits: Sync {
    fn name(&self) -> &'static str;
    /// 단위를 찾을 수 있게 읽는다.
    fn read(&self, bytes: &[u8]) -> Result<Doc, MergeError>;
    /// 앵커가 가리키는 단위의 글을 `text` 로 바꾼 바이트. 그 자리에 그 단위가 없으면 `Conflict`, 바꿀 수 없는 단위면 `Unsupported` 다.
    fn replace(&self, bytes: &[u8], anchor: &Anchor, text: &str) -> Result<Vec<u8>, MergeError>;
}

/// 경로의 확장자로 단위 엔진을 고른다. 도메인의 글 형식 가운데 CSV 와 Markdown 이다(한글 문서는 `higgs-hwp`).
pub fn for_path(path: &DrivePath) -> Option<&'static dyn FormatUnits> {
    match crate::for_path(path)?.name() {
        "csv" => Some(&crate::csv::Csv),
        "markdown" => Some(&crate::markdown::Markdown),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(items: &[&str]) -> Doc {
        Doc::Lines(items.iter().map(|item| item.to_string()).collect())
    }

    fn table(header: &[&str], rows: &[&[&str]]) -> Doc {
        let owned = |row: &[&str]| row.iter().map(|cell| cell.to_string()).collect::<Vec<_>>();
        Doc::Table {
            header: owned(header),
            rows: rows.iter().map(|row| owned(row)).collect(),
        }
    }

    #[test]
    fn 줄은_같은_글_가운데_옛_자리에서_가장_가까운_줄로_옮긴다() {
        let before = lines(&["가", "나", "다", "나"]);
        let anchor = before.anchor(&UnitAt::Line { line: 4 }).expect("넷째 줄");
        let after = lines(&["머리", "가", "나", "다", "나"]);
        assert_eq!(
            after.relocate(&anchor, &before),
            Some(Anchor::Line {
                line: 5,
                text: "나".into()
            })
        );
    }

    #[test]
    fn 옮긴_줄은_같은_글_가운데_옛_자리에서_가장_가까운_줄로_찾는다() {
        let before = lines(&["가", "나", "다"]);
        let anchor = before.anchor(&UnitAt::Line { line: 1 }).expect("첫 줄");
        let after = lines(&["나", "다", "가"]);
        assert_eq!(
            after.relocate(&anchor, &before),
            Some(Anchor::Line {
                line: 3,
                text: "가".into()
            })
        );
    }

    #[test]
    fn 지운_줄과_같은_글의_줄이_여럿_남으면_어느_줄인지_모르므로_다시_찾지_못한다() {
        let before = lines(&["가", "-", "나", "-", "다"]);
        let anchor = before.anchor(&UnitAt::Line { line: 2 }).expect("둘째 줄");
        // 둘째 줄을 지웠다. 같은 글의 줄이 둘 남아 어느 쪽도 그 줄이 아니다.
        let after = lines(&["가", "나", "-", "다", "-"]);
        assert_eq!(after.relocate(&anchor, &before), None);
    }

    #[test]
    fn 글이_바뀐_줄은_다시_찾지_못한다() {
        let before = lines(&["가", "나"]);
        let anchor = before.anchor(&UnitAt::Line { line: 2 }).expect("둘째 줄");
        assert_eq!(lines(&["가", "나 고침"]).relocate(&anchor, &before), None);
    }

    #[test]
    fn 칸은_값이_바뀌어도_열쇠와_칸_이름으로_다시_찾는다() {
        let before = table(&["id", "값"], &[&["1", "100"], &["2", "200"]]);
        let anchor = before
            .anchor(&UnitAt::Cell {
                key: "2".into(),
                column: "값".into(),
                column_index: None,
            })
            .expect("칸");
        let after = table(&["id", "값"], &[&["2", "250"]]);
        let moved = after.relocate(&anchor, &before).expect("같은 칸");
        assert_eq!(after.content(&moved).as_deref(), Some("250"));
        assert_eq!(
            table(&["id", "값"], &[&["1", "100"]]).relocate(&anchor, &before),
            None
        );
    }

    #[test]
    fn 같은_이름의_칸이_둘이면_자리_없이는_가리키지_못한다() {
        let doc = table(&["id", "값", "값"], &[&["1", "a", "b"]]);
        let at = |column_index| UnitAt::Cell {
            key: "1".into(),
            column: "값".into(),
            column_index,
        };
        assert_eq!(doc.anchor(&at(None)), None);
        let anchor = doc.anchor(&at(Some(2))).expect("셋째 칸");
        assert_eq!(doc.content(&anchor).as_deref(), Some("b"));
    }

    #[test]
    fn 없는_단위와_형식이_다른_단위는_가리키지_못한다() {
        let doc = lines(&["가"]);
        assert_eq!(doc.anchor(&UnitAt::Line { line: 0 }), None);
        assert_eq!(doc.anchor(&UnitAt::Line { line: 2 }), None);
        assert_eq!(doc.anchor(&UnitAt::Paragraph { index: 0 }), None);
    }

    #[test]
    fn 문단은_지문으로_다시_찾고_지금_글을_적는다() {
        let para = |print: &str, text: &str| Para {
            print: print.into(),
            text: text.into(),
        };
        let before = Doc::Paragraphs(vec![para("p1", "첫"), para("p2", "둘")]);
        let anchor = before
            .anchor(&UnitAt::Paragraph { index: 1 })
            .expect("둘째 문단");
        let after = Doc::Paragraphs(vec![para("p0", "새"), para("p1", "첫"), para("p2", "둘")]);
        assert_eq!(
            after.relocate(&anchor, &before),
            Some(Anchor::Paragraph {
                index: 2,
                text: "둘".into(),
                print: "p2".into()
            })
        );
    }

    #[test]
    fn 앵커는_kind_로_구분한_json_으로_오간다() {
        let at: UnitAt = serde_json::from_value(
            serde_json::json!({ "kind": "cell", "key": "1", "column": "값" }),
        )
        .expect("칸");
        assert_eq!(
            at,
            UnitAt::Cell {
                key: "1".into(),
                column: "값".into(),
                column_index: None
            }
        );
        assert_eq!(
            serde_json::to_value(UnitAt::Line { line: 3 }).expect("직렬화"),
            serde_json::json!({ "kind": "line", "line": 3 })
        );
    }
}
