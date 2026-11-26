//! 목록의 세 갈래 합치기. 문단(한글 문서) · 줄(Markdown)처럼 차례가 있는 항목의 목록을 base · head · mine 에서 견준다.
//!
//! - base 와 각 쪽의 가장 긴 공통 부분열을 구하고, 그 밖을 덩어리(hunk)로 본다. 양쪽의 덩어리가 base 의 같은 자리를 건드리면
//!   충돌이고, 같게 바꿨으면 하나로 받는다.
//! - 같은 머리와 꼬리를 먼저 깎아, 긴 목록의 몇 항목만 고친 흔한 경우를 목록 길이에 비례해 끝낸다. 깎고 남은 가운데의 표가
//!   [`MAX_CELLS`] 를 넘으면 메모리를 쓰기 전에 그만둔다.
//! - 합집합 정책에서 양쪽이 같은 자리에 넣은 항목이 같은 항목으로 시작하면, mine 의 넣기에서 그 머리를 깎고 나머지만 잇는다.
//! - 결과는 항목이 아니라 항목이 어디서 왔는지([`Source`])다. 엔진이 그 자리의 원본(줄 끝 · 문단 모양)을 가져다 쓴다.

/// 견주는 표의 칸 수 상한. 항목 1,000개가 모두 바뀐 목록끼리 정도이고 표는 4MB 다.
pub const MAX_CELLS: usize = 1_000_000;

/// 양쪽이 base 의 같은 자리에 서로 다른 항목을 넣었을 때 어떻게 할까.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InsertPolicy {
    /// 충돌로 둔다. 어느 차례가 맞는지 모르는 문서(한글 문서의 문단)에 쓴다.
    Conflict,
    /// head 가 넣은 항목 뒤에 mine 이 넣은 항목을 잇는다. 끝에 덧붙이는 메모 같은 문서에 쓴다.
    Union,
}

/// 합친 항목 하나가 어디서 왔는가.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    /// head 의 항목.
    Head(usize),
    /// mine 의 항목과, 그 항목이 덩어리 안에서 갈아 끼운 base 의 항목(있으면).
    Mine { at: usize, replaces: Option<usize> },
}

/// 합치지 못한 까닭.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SequenceError {
    /// 바뀐 가운데가 너무 커 견주지 않았다.
    TooLarge,
    /// 양쪽이 base 의 `at` 번째(0부터) 항목 둘레를 다르게 고쳤다.
    Overlap { at: usize },
    /// base 의 항목을 head 에서 찾지 못했다. 덩어리 계산이 맞으면 일어나지 않는다.
    Unmatched,
}

/// base 에서 다른 쪽으로 바뀐 덩어리. base 의 `[start, end)` 를 다른 쪽의 `[from, to)` 로 바꿨다.
/// 넣기는 `start == end`, 지우기는 `from == to` 다.
#[derive(Clone, Copy, Debug)]
struct Hunk {
    start: usize,
    end: usize,
    from: usize,
    to: usize,
}

impl Hunk {
    fn inserts(&self) -> bool {
        self.start == self.end
    }
}

/// 두 목록의 가장 긴 공통 부분열. base 의 자리 → 다른 쪽의 자리.
pub fn matches<T: PartialEq>(base: &[T], other: &[T]) -> Result<Vec<Option<usize>>, SequenceError> {
    let prefix = base.iter().zip(other).take_while(|(a, b)| a == b).count();
    let suffix = base[prefix..]
        .iter()
        .rev()
        .zip(other[prefix..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let (inner_base, inner_other) = (
        &base[prefix..base.len() - suffix],
        &other[prefix..other.len() - suffix],
    );
    let (n, m) = (inner_base.len(), inner_other.len());
    if (n + 1).saturating_mul(m + 1) > MAX_CELLS {
        return Err(SequenceError::TooLarge);
    }
    let mut mapping: Vec<Option<usize>> = vec![None; base.len()];
    for (at, slot) in mapping.iter_mut().enumerate().take(prefix) {
        *slot = Some(at);
    }
    for k in 0..suffix {
        mapping[base.len() - 1 - k] = Some(other.len() - 1 - k);
    }
    let mut table = vec![0u32; (n + 1) * (m + 1)];
    let cell = |i: usize, j: usize| i * (m + 1) + j;
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            table[cell(i, j)] = if inner_base[i] == inner_other[j] {
                table[cell(i + 1, j + 1)] + 1
            } else {
                table[cell(i + 1, j)].max(table[cell(i, j + 1)])
            };
        }
    }
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if inner_base[i] == inner_other[j] {
            mapping[prefix + i] = Some(prefix + j);
            i += 1;
            j += 1;
        } else if table[cell(i + 1, j)] >= table[cell(i, j + 1)] {
            i += 1;
        } else {
            j += 1;
        }
    }
    Ok(mapping)
}

/// base 에서 다른 쪽으로 바뀐 덩어리들. 가장 긴 공통 부분열 밖이 덩어리다.
fn hunks(base_len: usize, other_len: usize, mapping: &[Option<usize>]) -> Vec<Hunk> {
    let mut out = Vec::new();
    let (mut b, mut o) = (0, 0);
    for (at, matched) in mapping.iter().enumerate() {
        if let Some(to) = *matched {
            if at > b || to > o {
                out.push(Hunk {
                    start: b,
                    end: at,
                    from: o,
                    to,
                });
            }
            b = at + 1;
            o = to + 1;
        }
    }
    if base_len > b || other_len > o {
        out.push(Hunk {
            start: b,
            end: base_len,
            from: o,
            to: other_len,
        });
    }
    out
}

/// 고친 항목보다 많은 항목으로 바꾼 덩어리를, 같은 수만큼 고친 덩어리와 그 뒤의 넣기로 나눈다.
/// 줄을 고치고 끝에 덧붙인 쪽과 끝에 덧붙이기만 한 쪽이 같은 자리의 넣기로 만나, 합집합 정책이 head 의 것을 앞에 둔다.
fn split_growth(hunks: Vec<Hunk>) -> Vec<Hunk> {
    let mut out = Vec::with_capacity(hunks.len());
    for hunk in hunks {
        let replaced = hunk.end - hunk.start;
        if hunk.inserts() || hunk.to - hunk.from <= replaced {
            out.push(hunk);
            continue;
        }
        let middle = hunk.from + replaced;
        out.push(Hunk { to: middle, ..hunk });
        out.push(Hunk {
            start: hunk.end,
            from: middle,
            ..hunk
        });
    }
    out
}

/// 두 덩어리가 base 의 같은 자리를 건드리는가. 붙어 있기만 한 덩어리(넣기 바로 뒤의 고치기)는 겹치지 않는다.
fn overlaps(a: &Hunk, b: &Hunk) -> bool {
    let inside = |point: usize, h: &Hunk| h.start < point && point < h.end;
    match (a.inserts(), b.inserts()) {
        // 같은 자리에 둘 다 넣었다.
        (true, true) => a.start == b.start,
        (true, false) => inside(a.start, b),
        (false, true) => inside(b.start, a),
        (false, false) => a.start < b.end && b.start < a.end,
    }
}

/// 목록을 세 갈래로 합친다. 양쪽의 덩어리가 겹치면 충돌이다(같게 바꿨으면 하나로 받는다).
/// 같은 자리에 양쪽이 다른 항목을 넣은 경우만 `policy` 를 따른다.
pub fn merge<T: PartialEq>(
    base: &[T],
    head: &[T],
    mine: &[T],
    policy: InsertPolicy,
) -> Result<Vec<Source>, SequenceError> {
    merge_pieces(base, head, mine, policy)?
        .into_iter()
        .map(|piece| match piece {
            Piece::Take(source) => Ok(source),
            Piece::Conflict(region) => Err(SequenceError::Overlap { at: region.at }),
        })
        .collect()
}

/// 합친 목록의 한 조각: 한쪽의 항목 하나이거나, 양쪽이 겹치게 고친 자리 하나.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Piece {
    Take(Source),
    Conflict(Region),
}

/// 양쪽이 겹치게 고친 자리. base 의 `base` 범위를 head 는 `head` 의 항목들로, mine 은 `mine` 의 항목들로 바꿨다(자리는 0부터).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Region {
    pub base: std::ops::Range<usize>,
    pub head: Vec<usize>,
    pub mine: Vec<usize>,
    /// 겹친 mine 덩어리 가운데 가장 앞의 base 자리. 충돌을 알리는 글이 이 자리를 쓴다.
    pub at: usize,
}

/// 목록을 세 갈래로 합치되, 겹친 자리를 멈추지 않고 `Piece::Conflict` 로 남긴다. 겹친 덩어리들은 이어진 것끼리 한 자리로 묶는다.
/// 충돌 사항을 보여 주고 고른 답으로 다시 합치는 데 쓴다. 겹친 자리가 없으면 `merge` 와 같은 결과다.
pub fn merge_pieces<T: PartialEq>(
    base: &[T],
    head: &[T],
    mine: &[T],
    policy: InsertPolicy,
) -> Result<Vec<Piece>, SequenceError> {
    let to_head = matches(base, head)?;
    let to_mine = matches(base, mine)?;
    let (mut head_hunks, mut mine_hunks) = (
        hunks(base.len(), head.len(), &to_head),
        hunks(base.len(), mine.len(), &to_mine),
    );
    if policy == InsertPolicy::Union {
        (head_hunks, mine_hunks) = (split_growth(head_hunks), split_growth(mine_hunks));
    }
    let mut extra: Vec<Hunk> = Vec::new();
    // 겹친 덩어리의 짝(head 의 자리, mine 의 자리).
    let mut pairs: Vec<(usize, usize)> = Vec::new();
    let mut taken_mine: Vec<bool> = vec![false; mine_hunks.len()];
    for (mi, mine_hunk) in mine_hunks.iter().enumerate() {
        let overlapping: Vec<usize> = head_hunks
            .iter()
            .enumerate()
            .filter(|(_, head_hunk)| overlaps(head_hunk, mine_hunk))
            .map(|(hi, _)| hi)
            .collect();
        match overlapping[..] {
            [] => taken_mine[mi] = true,
            [hi] => {
                let head_hunk = &head_hunks[hi];
                let same = head_hunk.start == mine_hunk.start
                    && head_hunk.end == mine_hunk.end
                    && head[head_hunk.from..head_hunk.to] == mine[mine_hunk.from..mine_hunk.to];
                let both_insert = head_hunk.inserts() && mine_hunk.inserts();
                if same {
                    continue;
                }
                if both_insert && policy == InsertPolicy::Union {
                    // head 가 넣은 것과 같은 항목으로 시작하면 그만큼은 이미 들어갔다(git 의 zealous merge 처럼 깎는다).
                    let shared = head[head_hunk.from..head_hunk.to]
                        .iter()
                        .zip(&mine[mine_hunk.from..mine_hunk.to])
                        .take_while(|(a, b)| a == b)
                        .count();
                    let rest = Hunk {
                        from: mine_hunk.from + shared,
                        ..*mine_hunk
                    };
                    if rest.from < rest.to {
                        extra.push(rest);
                    }
                    continue;
                }
                pairs.push((hi, mi));
            }
            _ => pairs.extend(overlapping.iter().map(|hi| (*hi, mi))),
        }
    }
    // 이어진 짝끼리 묶는다. 묶음마다 head 와 mine 의 덩어리 자리.
    let mut groups: Vec<(Vec<usize>, Vec<usize>)> = Vec::new();
    for (hi, mi) in pairs {
        let found: Vec<usize> = groups
            .iter()
            .enumerate()
            .filter(|(_, (hs, ms))| hs.contains(&hi) || ms.contains(&mi))
            .map(|(at, _)| at)
            .collect();
        let mut merged = (vec![hi], vec![mi]);
        for at in found.into_iter().rev() {
            let (hs, ms) = groups.remove(at);
            merged.0.extend(hs);
            merged.1.extend(ms);
        }
        merged.0.sort_unstable();
        merged.0.dedup();
        merged.1.sort_unstable();
        merged.1.dedup();
        groups.push(merged);
    }
    let in_group_head = |hi: usize| groups.iter().any(|(hs, _)| hs.contains(&hi));

    enum Event {
        Hunk(Hunk, bool),
        Conflict(Region),
    }
    let mut events: Vec<(usize, bool, Event)> = Vec::new();
    for (hi, hunk) in head_hunks.iter().enumerate() {
        if !in_group_head(hi) {
            events.push((hunk.start, !hunk.inserts(), Event::Hunk(*hunk, true)));
        }
    }
    for (mi, hunk) in mine_hunks.iter().enumerate() {
        if taken_mine[mi] {
            events.push((hunk.start, !hunk.inserts(), Event::Hunk(*hunk, false)));
        }
    }
    for hunk in extra {
        events.push((hunk.start, !hunk.inserts(), Event::Hunk(hunk, false)));
    }
    for (hs, ms) in &groups {
        let members: Vec<&Hunk> = hs
            .iter()
            .map(|hi| &head_hunks[*hi])
            .chain(ms.iter().map(|mi| &mine_hunks[*mi]))
            .collect();
        let start = members.iter().map(|h| h.start).min().unwrap_or_default();
        let end = members.iter().map(|h| h.end).max().unwrap_or_default();
        let render =
            |side: Vec<&Hunk>, to_side: &[Option<usize>]| -> Result<Vec<usize>, SequenceError> {
                let mut side = side;
                side.sort_by_key(|h| (h.start, !h.inserts()));
                let mut out = Vec::new();
                let mut b = start;
                for hunk in side {
                    for matched in &to_side[b..hunk.start.max(b)] {
                        out.push(matched.ok_or(SequenceError::Unmatched)?);
                    }
                    out.extend(hunk.from..hunk.to);
                    b = b.max(hunk.end);
                }
                for matched in &to_side[b..end.max(b)] {
                    out.push(matched.ok_or(SequenceError::Unmatched)?);
                }
                Ok(out)
            };
        let region = Region {
            base: start..end,
            head: render(hs.iter().map(|hi| &head_hunks[*hi]).collect(), &to_head)?,
            mine: render(ms.iter().map(|mi| &mine_hunks[*mi]).collect(), &to_mine)?,
            at: ms
                .iter()
                .map(|mi| mine_hunks[*mi].start)
                .min()
                .unwrap_or(start),
        };
        events.push((start, start != end, Event::Conflict(region)));
    }
    // base 의 자리 차례로, 같은 자리면 넣기를 먼저 둔다. 정렬은 안정적이라 같은 자리의 넣기는 head 가 앞이다.
    events.sort_by_key(|(start, replaces, _)| (*start, *replaces));

    let mut out = Vec::new();
    let mut at = 0;
    let keep = |out: &mut Vec<Piece>, from: usize, to: usize| -> Result<(), SequenceError> {
        for matched in &to_head[from..to] {
            out.push(Piece::Take(Source::Head(
                matched.ok_or(SequenceError::Unmatched)?,
            )));
        }
        Ok(())
    };
    for (_, _, event) in events {
        match event {
            Event::Hunk(hunk, from_head) => {
                keep(&mut out, at, hunk.start.max(at))?;
                for index in hunk.from..hunk.to {
                    let offset = index - hunk.from;
                    out.push(Piece::Take(if from_head {
                        Source::Head(index)
                    } else {
                        Source::Mine {
                            at: index,
                            replaces: (hunk.start + offset < hunk.end)
                                .then_some(hunk.start + offset),
                        }
                    }));
                }
                at = at.max(hunk.end);
            }
            Event::Conflict(region) => {
                keep(&mut out, at, region.base.start.max(at))?;
                at = at.max(region.base.end);
                out.push(Piece::Conflict(region));
            }
        }
    }
    keep(&mut out, at, base.len())?;
    Ok(out)
}

/// 한 목록을 다른 목록으로 바꾸는 편집 하나. 자리는 0부터 센다.
///
/// 고치기는 `before_at` 과 `after_at` 이 모두 있고, 지우기는 `after_at` 이, 넣기는 `before_at` 이 없다.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Edit {
    pub before_at: Option<usize>,
    pub after_at: Option<usize>,
}

/// `before` 를 `after` 로 바꾸는 편집. 가장 긴 공통 부분열 밖의 덩어리마다, 앞에서부터 같은 수만큼은 고치기로 짝짓고
/// 남은 것은 지우기나 넣기로 둔다. 편집은 덩어리의 차례(목록의 앞에서 뒤로)다.
pub fn edits<T: PartialEq>(before: &[T], after: &[T]) -> Result<Vec<Edit>, SequenceError> {
    let mapping = matches(before, after)?;
    let mut out = Vec::new();
    for hunk in hunks(before.len(), after.len(), &mapping) {
        let (removed, added) = (hunk.end - hunk.start, hunk.to - hunk.from);
        for k in 0..removed.max(added) {
            out.push(Edit {
                before_at: (k < removed).then_some(hunk.start + k),
                after_at: (k < added).then_some(hunk.from + k),
            });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn resolve(sources: &[Source], head: &[String], mine: &[String]) -> Vec<String> {
        sources
            .iter()
            .map(|source| match source {
                Source::Head(at) => head[*at].clone(),
                Source::Mine { at, .. } => mine[*at].clone(),
            })
            .collect()
    }

    fn list(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| item.to_string()).collect()
    }

    #[test]
    fn 앞뒤가_같은_긴_목록은_바뀐_가운데만_견준다() {
        let base: Vec<String> = (0..200_000).map(|n| format!("p{n}")).collect();
        let mut head = base.clone();
        head[10] = "head".into();
        let mut mine = base.clone();
        mine[150_000] = "mine".into();
        let merged = merge(&base, &head, &mine, InsertPolicy::Conflict).expect("합친다");
        let out = resolve(&merged, &head, &mine);
        assert_eq!((out[10].as_str(), out[150_000].as_str()), ("head", "mine"));
        assert_eq!(out.len(), base.len());
    }

    #[test]
    fn 가운데가_상한보다_크게_바뀌면_견주지_않는다() {
        let base: Vec<String> = (0..1_001).map(|n| format!("b{n}")).collect();
        let other: Vec<String> = (0..1_001).map(|n| format!("o{n}")).collect();
        assert_eq!(matches(&base, &other), Err(SequenceError::TooLarge));
        let small: Vec<String> = (0..998).map(|n| format!("o{n}")).collect();
        assert!(matches(&base[..998], &small).is_ok());
    }

    #[test]
    fn mine_에서_가져온_항목은_갈아_끼운_base_의_자리를_함께_알린다() {
        let (base, head) = (list(&["a", "b"]), list(&["a", "b"]));
        let mine = list(&["a", "B", "c"]);
        assert_eq!(
            merge(&base, &head, &mine, InsertPolicy::Conflict),
            Ok(vec![
                Source::Head(0),
                Source::Mine {
                    at: 1,
                    replaces: Some(1)
                },
                Source::Mine {
                    at: 2,
                    replaces: None
                },
            ])
        );
    }

    #[test]
    fn 같은_자리에_다른_항목을_넣으면_충돌_정책에서는_충돌이다() {
        let base = list(&["a", "b"]);
        assert_eq!(
            merge(
                &base,
                &list(&["a", "h", "b"]),
                &list(&["a", "m", "b"]),
                InsertPolicy::Conflict
            ),
            Err(SequenceError::Overlap { at: 1 })
        );
    }

    #[test]
    fn 같은_자리에_다른_항목을_넣으면_합집합_정책에서는_head_뒤에_mine_을_잇는다() {
        let (base, head, mine) = (
            list(&["a", "b"]),
            list(&["a", "h1", "h2", "b"]),
            list(&["a", "m", "b"]),
        );
        let merged = merge(&base, &head, &mine, InsertPolicy::Union).expect("합친다");
        assert_eq!(
            resolve(&merged, &head, &mine),
            list(&["a", "h1", "h2", "m", "b"])
        );
    }

    #[test]
    fn 합집합_정책에서는_고친_항목_뒤에_더한_항목도_head_가_같은_자리에_넣은_항목_뒤에_둔다() {
        let (base, head, mine) = (
            list(&["a", "b"]),
            list(&["a", "b", "h"]),
            list(&["a", "B", "m"]),
        );
        let merged = merge(&base, &head, &mine, InsertPolicy::Union).expect("합친다");
        assert_eq!(resolve(&merged, &head, &mine), list(&["a", "B", "h", "m"]));
    }

    #[test]
    fn 충돌_정책에서는_고친_항목_뒤에_더한_항목을_나누지_않는다() {
        let (base, head, mine) = (
            list(&["a", "b"]),
            list(&["a", "b", "h"]),
            list(&["a", "B", "m"]),
        );
        let merged = merge(&base, &head, &mine, InsertPolicy::Conflict).expect("합친다");
        assert_eq!(resolve(&merged, &head, &mine), list(&["a", "B", "m", "h"]));
    }

    #[test]
    fn 합집합_정책에서_mine_이_head_와_같은_항목을_먼저_넣었으면_그_항목은_한_번만_남는다() {
        let base = list(&["a"]);
        let head = list(&["a", "n"]);
        let mine = list(&["a", "n", "m"]);
        let merged = merge(&base, &head, &mine, InsertPolicy::Union).expect("합친다");
        assert_eq!(resolve(&merged, &head, &mine), list(&["a", "n", "m"]));
        // 거꾸로 head 가 더 넣었으면 mine 의 넣기는 모두 head 에 이미 있다.
        let merged = merge(&base, &mine, &head, InsertPolicy::Union).expect("합친다");
        assert_eq!(resolve(&merged, &mine, &head), list(&["a", "n", "m"]));
    }

    #[test]
    fn 합집합_정책이어도_같은_항목을_고치면_충돌이다() {
        let base = list(&["a", "b"]);
        assert_eq!(
            merge(
                &base,
                &list(&["a", "h"]),
                &list(&["a", "m"]),
                InsertPolicy::Union
            ),
            Err(SequenceError::Overlap { at: 1 })
        );
    }

    #[test]
    fn 겹친_자리는_멈추지_않고_base_의_범위와_양쪽의_항목으로_남는다() {
        let base = list(&["a", "b", "c", "d"]);
        let head = list(&["a", "B", "c", "D"]);
        let mine = list(&["a", "b2", "c", "D2"]);
        let pieces = merge_pieces(&base, &head, &mine, InsertPolicy::Conflict).expect("견줌");
        assert_eq!(
            pieces,
            vec![
                Piece::Take(Source::Head(0)),
                Piece::Conflict(Region {
                    base: 1..2,
                    head: vec![1],
                    mine: vec![1],
                    at: 1
                }),
                Piece::Take(Source::Head(2)),
                Piece::Conflict(Region {
                    base: 3..4,
                    head: vec![3],
                    mine: vec![3],
                    at: 3
                }),
            ]
        );
    }

    proptest! {
        // 오라클: 조각을 이은 head 의 자리와 mine 의 자리는 각각 그 목록의 차례를 지키고 한 번씩만 나온다(덩어리를 셈하지 않는다).
        #[test]
        fn 어떤_세_목록이든_조각은_양쪽의_차례를_지키고_겹친_자리가_없으면_merge_와_같다(
            base in prop::collection::vec("[ab]", 0..7),
            head in prop::collection::vec("[ab]", 0..7),
            mine in prop::collection::vec("[ab]", 0..7),
        ) {
            for policy in [InsertPolicy::Conflict, InsertPolicy::Union] {
                let pieces = merge_pieces(&base, &head, &mine, policy).expect("작은 목록");
                let (mut heads, mut mines) = (Vec::new(), Vec::new());
                for piece in &pieces {
                    match piece {
                        Piece::Take(Source::Head(at)) => heads.push(*at),
                        Piece::Take(Source::Mine { at, .. }) => mines.push(*at),
                        Piece::Conflict(region) => {
                            heads.extend(&region.head);
                            mines.extend(&region.mine);
                        }
                    }
                }
                prop_assert!(heads.windows(2).all(|pair| pair[0] < pair[1]), "{:?}", pieces);
                prop_assert!(mines.windows(2).all(|pair| pair[0] < pair[1]), "{:?}", pieces);
                if !pieces.iter().any(|piece| matches!(piece, Piece::Conflict(_))) {
                    let sources: Vec<Source> = pieces.iter().map(|piece| match piece {
                        Piece::Take(source) => *source,
                        Piece::Conflict(_) => unreachable!(),
                    }).collect();
                    prop_assert_eq!(merge(&base, &head, &mine, policy), Ok(sources));
                } else {
                    prop_assert!(merge(&base, &head, &mine, policy).is_err());
                }
            }
        }

        // 오라클은 덩어리를 셈하지 않는다. 항목 i 와 j 를 고쳤으면 답은 두 항목을 바꾼 base 그대로다.
        #[test]
        fn 서로_다른_항목을_고치면_어떤_목록에서든_두_고침이_모두_남는다(
            len in 2usize..12,
            i in 0usize..12,
            j in 0usize..12,
        ) {
            let (i, j) = (i % len, j % len);
            prop_assume!(i != j);
            let base: Vec<String> = (0..len).map(|n| format!("p{n}")).collect();
            let mut head = base.clone();
            head[i] = format!("head-{i}");
            let mut mine = base.clone();
            mine[j] = format!("mine-{j}");
            let mut expected = base.clone();
            expected[i] = head[i].clone();
            expected[j] = mine[j].clone();
            let merged = merge(&base, &head, &mine, InsertPolicy::Conflict).expect("합친다");
            prop_assert_eq!(resolve(&merged, &head, &mine), expected);
        }

        #[test]
        fn 같은_항목을_다르게_고치면_어떤_목록에서든_충돌이다(len in 1usize..12, i in 0usize..12) {
            let i = i % len;
            let base: Vec<String> = (0..len).map(|n| format!("p{n}")).collect();
            let mut head = base.clone();
            head[i] = "head".into();
            let mut mine = base.clone();
            mine[i] = "mine".into();
            for policy in [InsertPolicy::Conflict, InsertPolicy::Union] {
                let overlapped = matches!(
                    merge(&base, &head, &mine, policy),
                    Err(SequenceError::Overlap { .. })
                );
                prop_assert!(overlapped);
            }
        }

        #[test]
        fn 한쪽만_바꿨으면_어떤_변경이든_그쪽이_결과다(
            base in prop::collection::vec("[abc]", 0..8),
            other in prop::collection::vec("[abcd]", 0..8),
        ) {
            for policy in [InsertPolicy::Conflict, InsertPolicy::Union] {
                let merged = merge(&base, &other, &base, policy).expect("head 만 바꿨다");
                prop_assert_eq!(resolve(&merged, &other, &base), other.clone());
                let merged = merge(&base, &base, &other, policy).expect("mine 만 바꿨다");
                prop_assert_eq!(resolve(&merged, &base, &other), other.clone());
            }
        }
    }
}
