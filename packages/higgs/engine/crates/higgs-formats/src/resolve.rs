//! 충돌 사항: 형식 엔진이 합치지 못한 자리를 단위(칸 · 행 · 줄 덩어리 · 문단 덩어리)로 보여 주고, 고른 답으로 다시 합친다.
//!
//! - 합치기(`FormatMerge::merge`)와 같은 셈이다. 엔진은 겹친 자리를 만나면 멈추지 않고 충돌 사항으로 모으고, 답이 있는 자리는 그 답으로 채운다.
//!   답이 없는 자리가 하나라도 남으면 합친 바이트 대신 남은 충돌 사항을 돌려준다.
//! - 고르기는 넷이다: 원본의 것(`current`) · 제안의 것(`proposed`) · 둘 다(`both`, 원본 뒤에 제안) · 직접 쓰기(`custom`). 자리마다 고를 수 있는
//!   것을 함께 알린다(칸과 행에는 둘 다가 없고, 한글 문서의 문단에는 직접 쓰기가 아직 없다).
//! - 단위로 볼 수 없는 충돌(머리 행이 바뀐 표, frontmatter, 양쪽이 따로 만든 파일)은 오류이고, 부르는 쪽이 파일 통째의 충돌로 다룬다.

use higgs_core::DrivePath;
use serde::{Deserialize, Serialize};

use crate::MergeError;

/// 충돌 사항의 자리. 행과 덩어리는 base(갈라진 곳)의 번호로 가리켜 원본과 제안 어느 쪽에도 치우치지 않는다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ConflictUnit {
    /// 표의 칸 하나를 양쪽이 다르게 고쳤다.
    Cell {
        key: String,
        column: String,
        column_index: usize,
    },
    /// 표의 행 하나를 한쪽은 지우고 다른 쪽은 고쳤다.
    Row { key: String },
    /// 글의 줄 덩어리. `line` 은 base 에서 덩어리가 시작하는 줄 번호(1부터)다.
    Lines { line: usize },
    /// 한글 문서의 문단 덩어리. `index` 는 base 에서 덩어리가 시작하는 문단 번호(모든 구역을 이어 0부터)다.
    Paragraphs { index: usize },
}

/// 고르기.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Pick {
    /// 원본(main)의 것.
    Current,
    /// 제안의 것.
    Proposed,
    /// 원본의 것 뒤에 제안의 것. 줄과 문단만.
    Both,
    /// 직접 쓴 글.
    Custom,
}

/// 충돌 사항 하나의 답. `custom` 이면 `text` 가 있어야 한다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Answer {
    pub unit: ConflictUnit,
    pub pick: Pick,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// 충돌 사항 하나. 글은 칸의 값, 행의 CSV 한 줄, 줄 · 문단 덩어리는 `\n` 으로 이은 글이다. 없는 쪽(지운 쪽, 없던 것)은 `None` 이다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnitConflict {
    pub unit: ConflictUnit,
    /// 사람이 읽을 한 문장(「3번째 줄 둘레를 양쪽이 다르게 고쳤습니다」).
    pub message: String,
    pub base: Option<String>,
    pub current: Option<String>,
    pub proposed: Option<String>,
    /// 이 자리에서 고를 수 있는 것.
    pub choices: Vec<Pick>,
}

/// 다시 합친 결과.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resolution {
    Merged(Vec<u8>),
    /// 답이 없는 충돌 사항이 남았다.
    Open(Vec<UnitConflict>),
}

impl Resolution {
    /// 합치기의 답으로 옮긴다. 남은 충돌 사항이 있으면 첫 충돌의 글로 `Conflict` 다.
    pub fn merged(self) -> Result<Vec<u8>, MergeError> {
        match self {
            Resolution::Merged(bytes) => Ok(bytes),
            Resolution::Open(conflicts) => Err(MergeError::Conflict(
                conflicts
                    .first()
                    .map(|conflict| conflict.message.clone())
                    .unwrap_or_default(),
            )),
        }
    }
}

/// 충돌 사항을 보여 주고 답으로 다시 합치는 엔진.
pub trait FormatResolve: Sync {
    fn name(&self) -> &'static str;
    /// base 에서 갈라진 head(원본)와 mine(제안)을 합치고 겹친 자리는 `answers` 로 채운다. 답의 고르기가 그 자리의 `choices` 밖이면
    /// 그 답은 없는 것으로 본다(부르는 쪽이 먼저 견준다).
    fn resolve(
        &self,
        base: Option<&[u8]>,
        head: &[u8],
        mine: &[u8],
        answers: &[Answer],
    ) -> Result<Resolution, MergeError>;
}

/// 경로의 확장자로 충돌 사항 엔진을 고른다. 합치기 엔진이 있는 도메인의 형식(CSV · Markdown · JSONL)마다 있다(한글 문서는 `higgs-hwp`).
/// ⚠ 합치기 엔진이 있는 형식에는 이것도 있어야 한다. 없으면 반영은 합치는데 충돌 사항은 파일 통째의 충돌로 보여 둘이 어긋난다.
pub fn for_path(path: &DrivePath) -> Option<&'static dyn FormatResolve> {
    match crate::for_path(path)?.name() {
        "csv" => Some(&crate::csv::Csv),
        "markdown" => Some(&crate::markdown::Markdown),
        "jsonl" => Some(&crate::jsonl::Jsonl),
        _ => None,
    }
}

/// 이 자리에 맞는 답. 고르기가 그 자리에서 고를 수 있는 것이고, 직접 쓰기면 글이 있어야 한다.
pub fn answer_for<'a>(answers: &'a [Answer], conflict: &UnitConflict) -> Option<&'a Answer> {
    answers.iter().find(|answer| {
        answer.unit == conflict.unit
            && conflict.choices.contains(&answer.pick)
            && (answer.pick != Pick::Custom || answer.text.is_some())
    })
}

/// 줄 · 문단 덩어리의 글을 잇는다. 항목이 없으면 없는 쪽이다.
pub fn joined<S: AsRef<str>>(items: &[S]) -> Option<String> {
    if items.is_empty() {
        None
    } else {
        Some(
            items
                .iter()
                .map(|item| item.as_ref())
                .collect::<Vec<_>>()
                .join("\n"),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 합치기_엔진이_있는_형식은_모두_충돌_사항_엔진도_있다() {
        for name in ["/a.csv", "/a.md", "/a.markdown", "/a.jsonl"] {
            let path = DrivePath::parse(name).expect("경로");
            assert!(crate::for_path(&path).is_some(), "{name}");
            assert!(for_path(&path).is_some(), "{name}");
        }
    }

    #[test]
    fn 고르기와_자리는_kind_로_구분한_json_으로_오간다() {
        let answer: Answer = serde_json::from_value(serde_json::json!({
            "unit": { "kind": "lines", "line": 3 },
            "pick": "custom",
            "text": "새 줄"
        }))
        .expect("답");
        assert_eq!(answer.unit, ConflictUnit::Lines { line: 3 });
        assert_eq!(answer.pick, Pick::Custom);
        assert_eq!(
            serde_json::to_value(ConflictUnit::Row { key: "1".into() }).expect("직렬화"),
            serde_json::json!({ "kind": "row", "key": "1" })
        );
    }

    #[test]
    fn 고를_수_없는_고르기와_글_없는_직접_쓰기는_답이_아니다() {
        let conflict = UnitConflict {
            unit: ConflictUnit::Row { key: "1".into() },
            message: String::new(),
            base: None,
            current: None,
            proposed: None,
            choices: vec![Pick::Current, Pick::Proposed, Pick::Custom],
        };
        let answer = |pick, text: Option<&str>| Answer {
            unit: ConflictUnit::Row { key: "1".into() },
            pick,
            text: text.map(str::to_owned),
        };
        assert!(answer_for(&[answer(Pick::Both, None)], &conflict).is_none());
        assert!(answer_for(&[answer(Pick::Custom, None)], &conflict).is_none());
        assert!(answer_for(&[answer(Pick::Custom, Some("1,a"))], &conflict).is_some());
        assert!(answer_for(&[answer(Pick::Current, None)], &conflict).is_some());
    }
}
