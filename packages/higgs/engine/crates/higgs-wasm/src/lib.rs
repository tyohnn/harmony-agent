//! Higgs 의 엔진을 WASM 으로 내보낸다. `packages/higgs/src/engine.ts` 가 이 함수들을 부른다.
//!
//! - 조각 자르기(`chunk_ends`)는 `higgs_core::chunk::split` 을 고정한 값(`ChunkParams::DEFAULT`)으로 부른다. 같은 바이트는 언제나 같은 조각이 된다.
//! - 합치기(`merge`)는 경로의 확장자로 형식 엔진(CSV · JSONL · Markdown · 한글 문서)을 고르고 세 갈래로 합친다.
//! - ⚠ 이 crate 는 계산만 한다. 저장 · 권한 · 시계는 TypeScript 쪽이 맡는다.

use higgs_core::DrivePath;
use higgs_core::chunk::{ChunkParams, split};
use higgs_formats::{FormatMerge, MergeError};
use wasm_bindgen::prelude::*;

/// 바이트를 조각으로 자른 끝 자리들. 마지막 값은 바이트의 길이다. 빈 바이트면 비어 있다.
#[wasm_bindgen]
pub fn chunk_ends(data: &[u8]) -> Vec<u32> {
    split(data, &ChunkParams::DEFAULT)
        .into_iter()
        .map(|range| range.end as u32)
        .collect()
}

/// 이 경로를 내용으로 합치는 엔진이 있는가. 없으면 양쪽이 다르게 고친 파일은 충돌이다.
#[wasm_bindgen]
pub fn has_engine(path: &str) -> bool {
    engine(path).is_some()
}

/// base 에서 갈라진 head 와 mine 을 합친 바이트. 합치지 못하면 까닭을 담아 던진다.
/// base 가 없으면 양쪽이 따로 만든 파일이다.
#[wasm_bindgen]
pub fn merge(path: &str, base: Option<Vec<u8>>, head: &[u8], mine: &[u8]) -> Result<Vec<u8>, JsError> {
    let engine = engine(path).ok_or_else(|| JsError::new("이 형식은 내용으로 합치지 않습니다"))?;
    engine
        .merge(base.as_deref(), head, mine)
        .map_err(|error| match error {
            MergeError::Conflict(why) | MergeError::Unsupported(why) => JsError::new(&why),
        })
}

fn engine(path: &str) -> Option<&'static dyn FormatMerge> {
    let path = DrivePath::parse(path).ok()?;
    higgs_formats::for_path(&path).or_else(|| higgs_hwp::for_path(&path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 조각의_끝은_바이트의_길이에서_끝난다() {
        let data = vec![7u8; 3 * 1024 * 1024];
        let ends = chunk_ends(&data);
        assert_eq!(ends.last().copied(), Some(data.len() as u32));
        assert!(ends.windows(2).all(|pair| pair[0] < pair[1]));
        assert!(chunk_ends(&[]).is_empty());
    }

    #[test]
    fn 확장자로_엔진을_고르고_한글_문서도_고른다() {
        assert!(has_engine("/표.csv"));
        assert!(has_engine("/노트.md"));
        assert!(has_engine("/기록.jsonl"));
        assert!(has_engine("/보고서.hwpx"));
        assert!(!has_engine("/slides.pptx"));
        assert!(!has_engine("상대/경로.csv"));
    }
}
