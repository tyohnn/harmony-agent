//! Markdown: 줄을 단위로 세 갈래 합치기를 한다.
//!
//! - 줄은 줄 끝(`\n` · `\r\n`)을 뺀 글로 견주고, 결과의 줄은 그 줄을 가져온 쪽의 줄 끝을 그대로 쓴다. 줄 끝이 없던 줄(파일의 마지막 줄)이
//!   결과에서 마지막이 아니게 되면 결과에 가장 많은 줄 끝을 붙인다(같으면 `\n`).
//! - 줄 끝만 바꾼 것은 고침으로 보지 않는다. 다만 줄바꿈 없이 끝나던 파일에 한쪽이 마지막 줄바꿈을 더했으면 결과도 줄바꿈으로 끝낸다.
//!   그 밖의 줄 끝만의 변경(파일 전체를 CRLF 에서 LF 로 바꾸기, 마지막 줄바꿈 지우기)은 남지 않고, 결과의 줄은 그 줄을 가져온 쪽의 줄 끝을 쓴다.
//! - 서로 다른 줄의 고침 · 넣기 · 지우기는 함께 받는다. 같은 줄을 다르게 고쳤거나, 한쪽이 지운 줄을 다른 쪽이 고쳤으면 충돌이다.
//! - 같은 자리에 양쪽이 다른 줄을 넣었으면 head 의 줄 뒤에 mine 의 줄을 잇는다. 메모 파일 끝에 둘이 함께 덧붙이는 흔한 경우를 충돌로 두지 않는다.
//!   줄을 고치고 바로 뒤에 더한 줄도 그 자리의 넣기로 본다(`sequence::InsertPolicy::Union`). mine 이 더한 줄이 head 가 더한 줄과
//!   같은 줄로 시작하면 그 줄은 한 번만 남긴다(mine 이 head 의 것을 받아 놓고 더 쓴 경우).
//! - 파일 머리의 frontmatter(`---` 줄부터 다음 `---` 줄까지)는 한 덩어리로 본다. 양쪽이 다르게 바꿨으면 충돌이다(넣기 · 지우기 포함).
//!   한쪽이 frontmatter 를 넣고 다른 쪽이 파일 머리에 줄을 넣었으면, 결과에서 frontmatter 를 처음에 둔다.
//! - UTF-8 이 아니면 합치지 않고, 양쪽이 따로 만든 파일(base 없음)은 충돌로 둔다.

use crate::resolve::{
    Answer, ConflictUnit, FormatResolve, Pick, Resolution, UnitConflict, answer_for, joined,
};
use crate::sequence::{self, InsertPolicy, Piece, SequenceError, Source};
use crate::{FormatMerge, MergeError};

pub struct Markdown;

impl crate::diff::FormatDiff for Markdown {
    fn name(&self) -> &'static str {
        "markdown"
    }

    /// 줄마다 견준다. frontmatter 도 줄로 나눠 적는다(합치기와 달리 덩어리로 묶지 않는다. 사람이 읽는 변경 사항이다).
    fn diff(
        &self,
        before: Option<&[u8]>,
        after: Option<&[u8]>,
    ) -> Result<Vec<crate::diff::Unit>, MergeError> {
        use crate::diff::{line_units, text_lines, utf8};
        line_units(&text_lines(utf8(before)?), &text_lines(utf8(after)?))
    }
}

impl crate::anchor::FormatUnits for Markdown {
    fn name(&self) -> &'static str {
        "markdown"
    }

    /// 줄 끝을 뺀 줄들. 변경 사항의 줄과 같은 번호다.
    fn read(&self, bytes: &[u8]) -> Result<crate::anchor::Doc, MergeError> {
        Ok(crate::anchor::Doc::Lines(
            crate::diff::text_lines(read(bytes)?)
                .into_iter()
                .map(str::to_owned)
                .collect(),
        ))
    }

    /// 앵커의 줄 하나를 바꾼다. 그 줄의 줄 끝은 그대로 두고, `text` 에 줄바꿈이 있으면 여러 줄이 된다.
    fn replace(
        &self,
        bytes: &[u8],
        anchor: &crate::anchor::Anchor,
        text: &str,
    ) -> Result<Vec<u8>, MergeError> {
        let crate::anchor::Anchor::Line { line, text: old } = anchor else {
            return Err(MergeError::Unsupported("줄이 아닌 단위입니다".into()));
        };
        let mut all = lines(read(bytes)?);
        let at = line.checked_sub(1).filter(|at| *at < all.len());
        let Some(at) = at.filter(|at| all[*at].text == old) else {
            return Err(MergeError::Conflict(format!(
                "{line}번째 줄이 가리킨 글과 다릅니다"
            )));
        };
        all[at].text = text;
        let mut out = String::new();
        for line in &all {
            out.push_str(line.text);
            out.push_str(line.end);
        }
        Ok(out.into_bytes())
    }
}

/// 줄 하나. 글과 줄 끝(`""` · `"\n"` · `"\r\n"`)을 나눠 둔다.
#[derive(Clone, Copy, Debug)]
struct Line<'a> {
    text: &'a str,
    end: &'a str,
}

/// 견주는 단위. 본문의 줄 하나이거나, frontmatter 전체다.
#[derive(Debug)]
struct Unit<'a> {
    frontmatter: bool,
    lines: Vec<Line<'a>>,
}

impl PartialEq for Unit<'_> {
    /// 줄 끝은 보지 않고 글만 견준다.
    fn eq(&self, other: &Self) -> bool {
        self.frontmatter == other.frontmatter
            && self.lines.len() == other.lines.len()
            && self
                .lines
                .iter()
                .zip(&other.lines)
                .all(|(a, b)| a.text == b.text)
    }
}

/// 줄로 나눈다. 마지막 줄바꿈은 빈 줄을 하나 더 만들지 않는다.
fn lines(text: &str) -> Vec<Line<'_>> {
    let mut out = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        match rest.find('\n') {
            Some(at) => {
                let (line, after) = rest.split_at(at + 1);
                let (text, end) = match line.strip_suffix("\r\n") {
                    Some(text) => (text, "\r\n"),
                    None => (&line[..at], "\n"),
                };
                out.push(Line { text, end });
                rest = after;
            }
            None => {
                out.push(Line {
                    text: rest,
                    end: "",
                });
                rest = "";
            }
        }
    }
    out
}

/// 줄을 단위로 묶는다. 첫 줄이 `---` 이고 뒤에 닫는 `---` 줄이 있으면 그 사이를 frontmatter 한 단위로 둔다.
fn units(text: &str) -> Vec<Unit<'_>> {
    let mut lines = lines(text);
    let mut out = Vec::new();
    if lines.first().is_some_and(|line| line.text == "---")
        && let Some(close) = lines.iter().skip(1).position(|line| line.text == "---")
    {
        let body = lines.split_off(close + 2);
        out.push(Unit {
            frontmatter: true,
            lines,
        });
        lines = body;
    }
    out.extend(lines.into_iter().map(|line| Unit {
        frontmatter: false,
        lines: vec![line],
    }));
    out
}

fn read(bytes: &[u8]) -> Result<&str, MergeError> {
    std::str::from_utf8(bytes)
        .map_err(|_| MergeError::Unsupported("UTF-8 이 아닌 Markdown 은 합치지 않습니다".into()))
}

fn frontmatter<'u, 'a>(units: &'u [Unit<'a>]) -> Option<&'u Unit<'a>> {
    units.first().filter(|unit| unit.frontmatter)
}

impl FormatMerge for Markdown {
    fn name(&self) -> &'static str {
        "markdown"
    }

    fn merge(&self, base: Option<&[u8]>, head: &[u8], mine: &[u8]) -> Result<Vec<u8>, MergeError> {
        self.resolve(base, head, mine, &[])?.merged()
    }
}

impl FormatResolve for Markdown {
    fn name(&self) -> &'static str {
        "markdown"
    }

    /// 겹친 줄 덩어리마다 충돌 사항이다. 둘 다는 원본의 줄 뒤에 제안의 줄을 잇고, 직접 쓴 글은 줄로 나눠 원본의 줄 끝으로 넣는다.
    /// frontmatter 를 양쪽이 다르게 고쳤거나 양쪽이 따로 만든 글은 줄로 고르지 못한다(파일 통째의 충돌).
    fn resolve(
        &self,
        base: Option<&[u8]>,
        head: &[u8],
        mine: &[u8],
        answers: &[Answer],
    ) -> Result<Resolution, MergeError> {
        let (head, mine) = (read(head)?, read(mine)?);
        let Some(base) = base else {
            return Err(MergeError::Conflict(
                "양쪽이 따로 만든 Markdown 은 합치지 않습니다".into(),
            ));
        };
        let base = read(base)?;
        // 줄 끝은 견주지 않으므로, 줄바꿈 없이 끝나던 파일에 한쪽이 마지막 줄바꿈을 더한 것은 따로 본다.
        let final_newline_added = !base.is_empty()
            && !base.ends_with('\n')
            && (head.ends_with('\n') || mine.ends_with('\n'));
        let head_dominant = if head.matches("\r\n").count() * 2 > head.matches('\n').count() {
            "\r\n"
        } else {
            "\n"
        };
        let (base, head, mine) = (units(base), units(head), units(mine));

        let (base_front, head_front, mine_front) =
            (frontmatter(&base), frontmatter(&head), frontmatter(&mine));
        if head_front != base_front && mine_front != base_front && head_front != mine_front {
            return Err(MergeError::Conflict(
                "frontmatter 를 양쪽이 다르게 고쳤습니다".into(),
            ));
        }

        let pieces =
            sequence::merge_pieces(&base, &head, &mine, InsertPolicy::Union).map_err(|error| {
                MergeError::Conflict(match error {
                    SequenceError::TooLarge => "바뀐 줄이 너무 많아 합치지 않습니다".into(),
                    SequenceError::Overlap { at } => format!(
                        "{}번째 줄 둘레를 양쪽이 다르게 고쳤습니다",
                        line_number(&base, at)
                    ),
                    SequenceError::Unmatched => "줄을 맞추지 못했습니다".into(),
                })
            })?;

        let texts = |list: &[Unit], at: &[usize]| -> Option<String> {
            let lines: Vec<&str> = at
                .iter()
                .flat_map(|index| list[*index].lines.iter().map(|line| line.text))
                .collect();
            joined(&lines)
        };
        let mut open = Vec::new();
        let mut picked: Vec<(bool, Vec<Line>)> = Vec::new();
        for piece in &pieces {
            let region = match piece {
                Piece::Take(Source::Head(at)) => {
                    picked.push((head[*at].frontmatter, head[*at].lines.clone()));
                    continue;
                }
                Piece::Take(Source::Mine { at, .. }) => {
                    picked.push((mine[*at].frontmatter, mine[*at].lines.clone()));
                    continue;
                }
                Piece::Conflict(region) => region,
            };
            if region.head.iter().any(|at| head[*at].frontmatter)
                || region.mine.iter().any(|at| mine[*at].frontmatter)
            {
                return Err(MergeError::Conflict(
                    "frontmatter 둘레를 양쪽이 다르게 고쳤습니다".into(),
                ));
            }
            let base_at: Vec<usize> = region.base.clone().collect();
            let conflict = UnitConflict {
                unit: ConflictUnit::Lines {
                    line: line_number(&base, region.base.start),
                },
                message: format!(
                    "{}번째 줄 둘레를 양쪽이 다르게 고쳤습니다",
                    line_number(&base, region.at)
                ),
                base: texts(&base, &base_at),
                current: texts(&head, &region.head),
                proposed: texts(&mine, &region.mine),
                choices: vec![Pick::Current, Pick::Proposed, Pick::Both, Pick::Custom],
            };
            let Some(answer) = answer_for(answers, &conflict) else {
                open.push(conflict);
                continue;
            };
            let lines = match answer.pick {
                Pick::Current => side(&head, &region.head),
                Pick::Proposed => side(&mine, &region.mine),
                Pick::Both => {
                    let mut both = side(&head, &region.head);
                    both.extend(side(&mine, &region.mine));
                    both
                }
                Pick::Custom => answer
                    .text
                    .as_deref()
                    .unwrap_or_default()
                    .lines()
                    .map(|text| Line {
                        text,
                        end: head_dominant,
                    })
                    .collect(),
            };
            picked.push((false, lines));
        }
        if !open.is_empty() {
            return Ok(Resolution::Open(open));
        }
        // frontmatter 는 파일의 처음에만 있을 수 있다. 한쪽이 넣은 frontmatter 와 다른 쪽이 머리에 넣은 줄은 base 의 같은
        // 자리(처음)에 넣은 것이라 차례를 바꿔도 양쪽의 뜻이 그대로이므로 frontmatter 를 앞으로 옮긴다.
        let fronts: Vec<usize> = picked
            .iter()
            .enumerate()
            .filter(|(_, (front, _))| *front)
            .map(|(index, _)| index)
            .collect();
        match fronts[..] {
            [] | [0] => {}
            [at] => {
                let unit = picked.remove(at);
                picked.insert(0, unit);
            }
            _ => {
                return Err(MergeError::Conflict("frontmatter 가 둘이 됩니다".into()));
            }
        }
        let merged: Vec<Line> = picked.into_iter().flat_map(|(_, lines)| lines).collect();
        let crlf = merged.iter().filter(|line| line.end == "\r\n").count();
        let lf = merged.iter().filter(|line| line.end == "\n").count();
        let dominant = if crlf > lf { "\r\n" } else { "\n" };

        let mut out = String::new();
        for (index, line) in merged.iter().enumerate() {
            out.push_str(line.text);
            let last = index + 1 == merged.len();
            out.push_str(if line.end.is_empty() && (!last || final_newline_added) {
                dominant
            } else {
                line.end
            });
        }
        Ok(Resolution::Merged(out.into_bytes()))
    }
}

/// 목록의 `at` 자리 단위들의 줄.
fn side<'a>(list: &[Unit<'a>], at: &[usize]) -> Vec<Line<'a>> {
    at.iter()
        .flat_map(|index| list[*index].lines.iter().copied())
        .collect()
}

/// base 의 `at` 번째 단위가 시작하는 줄 번호(1부터). 끝을 가리키면 마지막 줄의 다음 번호다.
fn line_number(base: &[Unit], at: usize) -> usize {
    base[..at.min(base.len())]
        .iter()
        .map(|unit| unit.lines.len())
        .sum::<usize>()
        + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merge(base: Option<&str>, head: &str, mine: &str) -> Result<String, MergeError> {
        Markdown
            .merge(base.map(str::as_bytes), head.as_bytes(), mine.as_bytes())
            .map(|bytes| String::from_utf8(bytes).expect("utf-8"))
    }

    fn conflict(result: Result<String, MergeError>) -> Option<String> {
        match result {
            Err(MergeError::Conflict(message)) => Some(message),
            _ => None,
        }
    }

    const BASE: &str = "# 제목\n\n첫 문단\n\n둘째 문단\n";

    #[test]
    fn 서로_다른_줄을_고치면_둘_다_반영된다() {
        assert_eq!(
            merge(
                Some(BASE),
                "# 새 제목\n\n첫 문단\n\n둘째 문단\n",
                "# 제목\n\n첫 문단\n\n둘째 문단 고침\n"
            ),
            Ok("# 새 제목\n\n첫 문단\n\n둘째 문단 고침\n".into())
        );
    }

    #[test]
    fn 같은_줄을_다르게_고치면_충돌이다() {
        let message = conflict(merge(
            Some(BASE),
            "# 제목\n\n첫 문단 머리\n\n둘째 문단\n",
            "# 제목\n\n첫 문단 내것\n\n둘째 문단\n",
        ));
        assert_eq!(
            message.as_deref(),
            Some("3번째 줄 둘레를 양쪽이 다르게 고쳤습니다")
        );
    }

    #[test]
    fn 같은_자리에_둘_다_줄을_더하면_머리의_줄_뒤에_내_줄을_잇는다() {
        assert_eq!(
            merge(
                Some("- 하나\n"),
                "- 하나\n- 머리 둘\n- 머리 셋\n",
                "- 하나\n- 내 둘\n"
            ),
            Ok("- 하나\n- 머리 둘\n- 머리 셋\n- 내 둘\n".into())
        );
    }

    #[test]
    fn 같은_자리에_둘_다_더한_줄이_같은_줄로_시작하면_그_줄은_한_번만_남는다() {
        assert_eq!(
            merge(Some("A\n"), "A\nN\n", "A\nN\nM\n"),
            Ok("A\nN\nM\n".into())
        );
    }

    #[test]
    fn 한쪽이_지운_줄을_다른_쪽이_고쳤으면_충돌이다() {
        let deleted = "# 제목\n\n첫 문단\n\n";
        let edited = "# 제목\n\n첫 문단\n\n둘째 문단 고침\n";
        assert!(conflict(merge(Some(BASE), deleted, edited)).is_some());
        assert!(conflict(merge(Some(BASE), edited, deleted)).is_some());
    }

    #[test]
    fn 양쪽이_같게_고친_줄은_한_번만_남는다() {
        let both = "# 제목\n\n첫 문단 고침\n\n둘째 문단\n";
        assert_eq!(merge(Some(BASE), both, both), Ok(both.into()));
        let appended = format!("{BASE}끝\n");
        assert_eq!(
            merge(Some(BASE), &appended, &appended),
            Ok(appended.clone())
        );
    }

    #[test]
    fn frontmatter_는_통째로_보고_양쪽이_다르게_고치면_충돌이다() {
        let base = "---\ntitle: 가\ntags: [a]\n---\n본문\n";
        // 서로 다른 줄을 고쳤어도 frontmatter 안이면 충돌이다.
        let head = "---\ntitle: 나\ntags: [a]\n---\n본문\n";
        let mine = "---\ntitle: 가\ntags: [b]\n---\n본문\n";
        assert_eq!(
            conflict(merge(Some(base), head, mine)).as_deref(),
            Some("frontmatter 를 양쪽이 다르게 고쳤습니다")
        );
        // 없던 frontmatter 를 양쪽이 다르게 넣어도 충돌이다.
        assert!(
            conflict(merge(
                Some("본문\n"),
                "---\na: 1\n---\n본문\n",
                "---\na: 2\n---\n본문\n"
            ))
            .is_some()
        );
    }

    #[test]
    fn frontmatter_를_한쪽만_고치고_다른_쪽이_본문을_고치면_둘_다_반영된다() {
        let base = "---\ntitle: 가\n---\n본문\n";
        assert_eq!(
            merge(
                Some(base),
                "---\ntitle: 나\n---\n본문\n",
                "---\ntitle: 가\n---\n본문 고침\n"
            ),
            Ok("---\ntitle: 나\n---\n본문 고침\n".into())
        );
    }

    #[test]
    fn 한쪽이_넣은_frontmatter_는_다른_쪽이_머리에_더한_줄보다_앞에_둔다() {
        let front = "---\nt: 1\n---\n";
        assert_eq!(
            merge(Some("A\nB\n"), "X\nA\nB\n", &format!("{front}A\nB\n")),
            Ok(format!("{front}X\nA\nB\n"))
        );
        assert_eq!(
            merge(Some("A\nB\n"), &format!("{front}A\nB\n"), "X\nA\nB\n"),
            Ok(format!("{front}X\nA\nB\n"))
        );
        // frontmatter 앞에 줄을 넣으면 그 쪽은 frontmatter 를 본문으로 내린 것이라, 다른 쪽이 frontmatter 를 고쳤으면 충돌이다.
        assert!(
            conflict(merge(
                Some("---\nt: 1\n---\nA\n"),
                "X\n---\nt: 1\n---\nA\n",
                "---\nt: 2\n---\nA\n"
            ))
            .is_some()
        );
    }

    #[test]
    fn 마지막_줄에_줄바꿈이_없어도_끝에_더한_줄과_합친다() {
        assert_eq!(
            merge(Some("가\n나"), "가\n나\n머리", "가\n나\n내것"),
            Ok("가\n나\n머리\n내것".into())
        );
        // base 의 마지막 줄을 그대로 둔 채 mine 만 뒤에 더해도 줄이 붙지 않는다.
        assert_eq!(
            merge(Some("가\n나"), "가 고침\n나", "가\n나\n내것\n"),
            Ok("가 고침\n나\n내것\n".into())
        );
    }

    #[test]
    fn 한쪽이_파일_끝에_줄바꿈을_더하면_결과도_줄바꿈으로_끝난다() {
        assert_eq!(merge(Some("A\nB"), "A2\nB", "A\nB\n"), Ok("A2\nB\n".into()));
        assert_eq!(merge(Some("A\nB"), "A\nB\n", "A2\nB"), Ok("A2\nB\n".into()));
        // 줄바꿈 없이 끝나던 파일을 양쪽이 그대로 두면 결과도 그렇다.
        assert_eq!(merge(Some("A\nB"), "A2\nB", "A\nB"), Ok("A2\nB".into()));
    }

    #[test]
    fn 파일_전체의_줄_끝만_바꾼_쪽의_변경은_남지_않는다() {
        // 줄은 줄 끝을 빼고 견주므로 mine 이 CRLF 를 LF 로 바꾼 것은 고침이 아니다. 결과의 줄 끝은 그 줄을 가져온 head 의 것이다.
        assert_eq!(
            merge(Some("A\r\nB\r\n"), "A2\r\nB\r\n", "A\nB\n"),
            Ok("A2\r\nB\r\n".into())
        );
    }

    #[test]
    fn crlf_줄바꿈은_그대로_남는다() {
        assert_eq!(
            merge(
                Some("가\r\n나\r\n다"),
                "가 고침\r\n나\r\n다",
                "가\r\n나\r\n다\r\n라"
            ),
            Ok("가 고침\r\n나\r\n다\r\n라".into())
        );
    }

    #[test]
    fn utf8_이_아니면_합치지_않는다() {
        let broken: &[u8] = &[0xff, 0xfe, b'\n'];
        for (base, head, mine) in [
            (broken, b"a\n".as_slice(), b"a\n".as_slice()),
            (b"a\n".as_slice(), broken, b"a\n".as_slice()),
            (b"a\n".as_slice(), b"a\n".as_slice(), broken),
        ] {
            assert!(matches!(
                Markdown.merge(Some(base), head, mine),
                Err(MergeError::Unsupported(_))
            ));
        }
    }

    #[test]
    fn 양쪽이_따로_만든_파일은_합치지_않는다() {
        assert!(conflict(merge(None, "가\n", "나\n")).is_some());
    }
}
