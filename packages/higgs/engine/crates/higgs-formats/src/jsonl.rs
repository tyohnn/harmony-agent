//! JSONL: 끝에 줄을 덧붙이기만 하는 파일(로그 · 메모리)을 합친다.
//!
//! 양쪽이 모두 base 의 줄을 그대로 둔 채 끝에만 덧붙였으면, base 뒤에 head 가 붙인 줄, 그 뒤에 mine 이 붙인 줄을 둔다.
//! 어느 한쪽이라도 base 의 줄을 고치거나 지웠으면 합치지 않는다. 줄 하나하나가 JSON 인지는 보지 않는다.

use crate::{FormatMerge, MergeError};

pub struct Jsonl;

impl FormatMerge for Jsonl {
    fn name(&self) -> &'static str {
        "jsonl"
    }

    fn merge(&self, base: Option<&[u8]>, head: &[u8], mine: &[u8]) -> Result<Vec<u8>, MergeError> {
        let base = lines(base.unwrap_or_default());
        let head = lines(head);
        let mine = lines(mine);
        let appended = |side: &[&[u8]]| -> Result<usize, MergeError> {
            if side.len() >= base.len() && side[..base.len()] == base[..] {
                Ok(base.len())
            } else {
                Err(MergeError::Unsupported(
                    "끝에 덧붙이기가 아닌 변경은 합치지 않습니다".into(),
                ))
            }
        };
        let (from_head, from_mine) = (appended(&head)?, appended(&mine)?);

        let mut out = Vec::new();
        for line in base
            .iter()
            .chain(&head[from_head..])
            .chain(&mine[from_mine..])
        {
            out.extend_from_slice(line);
            out.push(b'\n');
        }
        Ok(out)
    }
}

impl crate::resolve::FormatResolve for Jsonl {
    fn name(&self) -> &'static str {
        "jsonl"
    }

    /// 덧붙이기끼리는 늘 합쳐지므로 단위의 충돌 사항이 없다. 덧붙이기가 아닌 변경은 파일 통째의 충돌로 둔다(오류).
    fn resolve(
        &self,
        base: Option<&[u8]>,
        head: &[u8],
        mine: &[u8],
        _answers: &[crate::resolve::Answer],
    ) -> Result<crate::resolve::Resolution, MergeError> {
        self.merge(base, head, mine)
            .map(crate::resolve::Resolution::Merged)
    }
}

/// 줄로 나눈다. 마지막 줄바꿈은 줄을 하나 더 만들지 않는다.
fn lines(bytes: &[u8]) -> Vec<&[u8]> {
    let mut lines: Vec<&[u8]> = bytes.split(|b| *b == b'\n').collect();
    if lines.last().is_some_and(|line| line.is_empty()) {
        lines.pop();
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merge(base: Option<&str>, head: &str, mine: &str) -> Result<String, MergeError> {
        Jsonl
            .merge(base.map(str::as_bytes), head.as_bytes(), mine.as_bytes())
            .map(|bytes| String::from_utf8(bytes).expect("utf-8"))
    }

    const BASE: &str = "{\"n\":1}\n{\"n\":2}\n";

    #[test]
    fn 양쪽이_끝에_덧붙인_줄은_head_다음_mine_순서로_모두_남는다() {
        let head = format!("{BASE}{{\"n\":\"h\"}}\n");
        let mine = format!("{BASE}{{\"n\":\"m1\"}}\n{{\"n\":\"m2\"}}\n");
        assert_eq!(
            merge(Some(BASE), &head, &mine),
            Ok(format!(
                "{BASE}{{\"n\":\"h\"}}\n{{\"n\":\"m1\"}}\n{{\"n\":\"m2\"}}\n"
            ))
        );
    }

    #[test]
    fn 양쪽이_같은_줄을_덧붙여도_둘_다_남는다() {
        // 로그에서는 같은 내용의 줄이 두 번 일어날 수 있다. 하나로 줄이면 일어난 일이 사라진다.
        let line = "{\"event\":\"saved\"}\n";
        let both = format!("{BASE}{line}");
        assert_eq!(
            merge(Some(BASE), &both, &both),
            Ok(format!("{BASE}{line}{line}"))
        );
    }

    #[test]
    fn 마지막_줄바꿈이_없는_파일도_줄_단위로_합친다() {
        assert_eq!(merge(Some("a"), "a\nb", "a\nc"), Ok("a\nb\nc\n".into()));
    }

    #[test]
    fn base_의_줄을_고치거나_지운_쪽이_있으면_합치지_않는다() {
        let edited = "{\"n\":1}\n{\"n\":99}\n{\"n\":3}\n";
        assert!(matches!(
            merge(Some(BASE), edited, &format!("{BASE}x\n")),
            Err(MergeError::Unsupported(_))
        ));
        let shortened = "{\"n\":1}\n";
        assert!(matches!(
            merge(Some(BASE), &format!("{BASE}x\n"), shortened),
            Err(MergeError::Unsupported(_))
        ));
    }

    #[test]
    fn base_없이_양쪽이_만든_파일은_head_다음_mine_을_잇는다() {
        assert_eq!(merge(None, "a\n", "b\n"), Ok("a\nb\n".into()));
    }
}
