//! 형식마다 내용을 합치는 엔진.
//!
//! 양쪽이 같은 파일을 다르게 바꿨을 때 `higgs-core` 의 merge 가 여기로 넘긴다. 엔진이 없는 형식은 충돌로 남는다.
//! 엔진은 순수 함수이고, 같은 입력이면 같은 바이트를 돌려준다. 같은 엔진이 제안의 변경 사항도 형식의 단위로 적고(`diff`),
//! 의견이 가리키는 단위를 새 버전에서 다시 찾는다(`anchor`).

pub mod anchor;
pub mod csv;
pub mod diff;
pub mod jsonl;
pub mod markdown;
pub mod resolve;
pub mod sequence;

use higgs_core::DrivePath;

pub use anchor::{Anchor, Doc, FormatUnits, UnitAt};
pub use diff::{FormatDiff, Unit};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MergeError {
    /// 양쪽이 같은 자리를 다르게 바꿨다. 무엇이 겹쳤는지 사람이 읽을 문장이다.
    Conflict(String),
    /// 이 형식으로 읽을 수 없거나, 이 엔진이 다루지 않는 변경이다.
    Unsupported(String),
}

/// 형식 엔진.
pub trait FormatMerge: Sync {
    fn name(&self) -> &'static str;
    /// base 에서 갈라진 head 와 mine 을 합친다. base 가 없으면 양쪽이 따로 만든 파일이다.
    fn merge(&self, base: Option<&[u8]>, head: &[u8], mine: &[u8]) -> Result<Vec<u8>, MergeError>;
}

/// 경로의 확장자로 엔진을 고른다. 없으면 그 파일은 파일 통째로만 다룬다.
pub fn for_path(path: &DrivePath) -> Option<&'static dyn FormatMerge> {
    let name = path.as_str().rsplit('/').next().unwrap_or_default();
    let extension = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase());
    match extension.as_deref() {
        Some("csv") => Some(&csv::Csv),
        Some("jsonl") => Some(&jsonl::Jsonl),
        Some("md") | Some("markdown") => Some(&markdown::Markdown),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    #[test]
    fn 확장자로_엔진을_고르고_모르는_형식은_엔진이_없다() {
        assert_eq!(for_path(&p("/a/표.CSV")).map(|f| f.name()), Some("csv"));
        assert_eq!(
            for_path(&p("/memory/log.jsonl")).map(|f| f.name()),
            Some("jsonl")
        );
        assert_eq!(
            for_path(&p("/memory/MEMORY.md")).map(|f| f.name()),
            Some("markdown")
        );
        assert_eq!(
            for_path(&p("/노트.Markdown")).map(|f| f.name()),
            Some("markdown")
        );
        assert!(for_path(&p("/slides.pptx")).is_none());
        assert!(for_path(&p("/md")).is_none());
        assert!(for_path(&p("/csv")).is_none());
        assert!(for_path(&p("/folder.csv/readme")).is_none());
    }
}
