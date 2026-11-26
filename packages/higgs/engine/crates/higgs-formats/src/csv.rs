//! CSV: 첫 열을 행의 열쇠로 삼아 칸마다 합친다.
//!
//! - 첫 행은 머리 행이다. 머리 행이 세 쪽에서 같아야 합친다(열을 더하거나 바꾼 변경은 합치지 않는다).
//! - 행은 첫 칸(열쇠)으로 맞춘다. 한 파일 안에 같은 열쇠가 둘이면 합치지 않는다.
//! - 칸마다 세 갈래로 본다. 한쪽만 바꿨으면 그쪽, 양쪽이 같게 바꿨으면 그 값, 다르게 바꿨으면 충돌이다.
//! - 한쪽이 지운 행을 다른 쪽이 그대로 두었으면 지우고, 고쳤으면 충돌이다.
//! - 결과의 행 순서는 head 의 순서이고, mine 이 새로 더한 행은 그 뒤에 mine 의 순서로 붙는다.
//! - 결과는 정해진 모양으로 다시 쓴다(필요한 칸만 따옴표). 줄 끝은 head 를 따른다(`\r\n` 이 있으면 `\r\n`, 아니면 `\n`).
//!   머리의 BOM 은 첫 칸의 글자로 남아 그대로 다시 쓰인다.

use std::collections::BTreeMap;

use crate::resolve::{
    Answer, ConflictUnit, FormatResolve, Pick, Resolution, UnitConflict, answer_for,
};
use crate::{FormatMerge, MergeError};

pub struct Csv;

impl FormatMerge for Csv {
    fn name(&self) -> &'static str {
        "csv"
    }

    fn merge(&self, base: Option<&[u8]>, head: &[u8], mine: &[u8]) -> Result<Vec<u8>, MergeError> {
        self.resolve(base, head, mine, &[])?.merged()
    }
}

impl FormatResolve for Csv {
    fn name(&self) -> &'static str {
        "csv"
    }

    /// 양쪽이 다르게 고친 칸과, 한쪽은 지우고 다른 쪽은 고친 행이 충돌 사항이다. 칸에는 둘 다가 없고, 행을 직접 쓸 때는 CSV 한 줄로 쓰며
    /// 열쇠가 같아야 한다. 머리 행이 바뀌었거나 행의 차례를 바꾼 표는 칸으로 고르지 못한다(파일 통째의 충돌).
    fn resolve(
        &self,
        base: Option<&[u8]>,
        head: &[u8],
        mine: &[u8],
        answers: &[Answer],
    ) -> Result<Resolution, MergeError> {
        let newline = if head.windows(2).any(|pair| pair == b"\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let head = Table::read(head)?;
        let mine = Table::read(mine)?;
        let base = match base {
            Some(bytes) => Table::read(bytes)?,
            None => Table {
                header: head.header.clone(),
                rows: Vec::new(),
            },
        };
        if base.header != head.header || base.header != mine.header {
            return Err(MergeError::Unsupported(
                "머리 행이 바뀌어 칸을 맞출 수 없습니다".into(),
            ));
        }

        let width = head.header.len();
        for side in [&head, &mine] {
            if !keeps_order(&base, side) {
                return Err(MergeError::Unsupported(
                    "행의 순서를 바꾼 변경은 합치지 않습니다".into(),
                ));
            }
        }

        // head 의 순서에, mine 이 새로 넣은 행(과 head 가 지운 행을 mine 이 고친 행)을 mine 에서 바로 앞에 있던 행 뒤에 끼운다.
        let mut keys: Vec<&String> = head.rows.iter().map(|row| &row[0]).collect();
        let mut previous: Option<&String> = None;
        for key in mine.rows.iter().map(|row| &row[0]) {
            let new_in_mine = base.find(key).is_none();
            let revived = base.find(key).is_some() && base.find(key) != mine.find(key);
            if head.find(key).is_none() && (new_in_mine || revived) {
                let mut at = previous
                    .and_then(|p| keys.iter().position(|k| *k == p))
                    .map_or(0, |i| i + 1);
                // 같은 자리에 head 도 새 행을 넣었으면 head 의 행이 먼저다.
                while at < keys.len()
                    && base.find(keys[at]).is_none()
                    && head.find(keys[at]).is_some()
                {
                    at += 1;
                }
                keys.insert(at, key);
            }
            if keys.contains(&key) {
                previous = Some(key);
            }
        }

        let line = |row: Option<&Vec<String>>| {
            row.map(|row| write_lines(std::slice::from_ref(row), "").to_owned())
        };
        let mut open = Vec::new();
        let mut out = vec![head.header.clone()];
        for key in keys {
            let (b, h, m) = (base.find(key), head.find(key), mine.find(key));
            match three_way(b, h, m) {
                RowPick::Same(Some(row)) => out.push(row.clone()),
                RowPick::Same(None) => {}
                RowPick::Cells(b, h, m) => {
                    let mut row = Vec::with_capacity(width);
                    for i in 0..width {
                        let (hb, hh, hm) = (b.map(|row| &row[i]), &h[i], &m[i]);
                        if hh == hm || hb == Some(hm) {
                            row.push(hh.clone());
                        } else if hb == Some(hh) {
                            row.push(hm.clone());
                        } else {
                            let conflict = UnitConflict {
                                unit: ConflictUnit::Cell {
                                    key: key.clone(),
                                    column: head.header[i].clone(),
                                    column_index: i,
                                },
                                message: format!(
                                    "열쇠 {key} 의 {} 번째 칸을 양쪽이 다르게 고쳤습니다",
                                    i + 1
                                ),
                                base: hb.cloned(),
                                current: Some(hh.clone()),
                                proposed: Some(hm.clone()),
                                choices: vec![Pick::Current, Pick::Proposed, Pick::Custom],
                            };
                            match answer_for(answers, &conflict) {
                                Some(answer) => row.push(match answer.pick {
                                    Pick::Proposed => hm.clone(),
                                    Pick::Custom => answer.text.clone().unwrap_or_default(),
                                    _ => hh.clone(),
                                }),
                                None => {
                                    open.push(conflict);
                                    row.push(hh.clone());
                                }
                            }
                        }
                    }
                    out.push(row);
                }
                RowPick::DeleteModify => {
                    let conflict = UnitConflict {
                        unit: ConflictUnit::Row { key: key.clone() },
                        message: format!("열쇠 {key} 의 행을 한쪽은 지우고 한쪽은 고쳤습니다"),
                        base: line(b),
                        current: line(h),
                        proposed: line(m),
                        choices: vec![Pick::Current, Pick::Proposed, Pick::Custom],
                    };
                    let Some(answer) = answer_for(answers, &conflict) else {
                        open.push(conflict);
                        continue;
                    };
                    let row = match answer.pick {
                        Pick::Proposed => m.cloned(),
                        Pick::Custom => {
                            let text = answer.text.as_deref().unwrap_or_default();
                            if text.is_empty() {
                                None
                            } else {
                                Some(custom_row(text, key, width)?)
                            }
                        }
                        _ => h.cloned(),
                    };
                    out.extend(row);
                }
            }
        }
        if !open.is_empty() {
            return Ok(Resolution::Open(open));
        }
        Ok(Resolution::Merged(write_lines(&out, newline).into_bytes()))
    }
}

/// 직접 쓴 행. CSV 한 줄이고 칸 수가 머리 행과 같고 열쇠가 그 행의 열쇠여야 한다.
fn custom_row(text: &str, key: &str, width: usize) -> Result<Vec<String>, MergeError> {
    let mut rows = parse(text)?;
    match (rows.len(), rows.first()) {
        (1, Some(row)) if row.len() == width && row[0] == key => Ok(rows.remove(0)),
        _ => Err(MergeError::Unsupported(format!(
            "직접 쓴 행은 열쇠 {key} 로 시작하는 CSV 한 줄이고 칸이 {width} 개여야 합니다"
        ))),
    }
}

impl crate::diff::FormatDiff for Csv {
    fn name(&self) -> &'static str {
        "csv"
    }

    /// 칸마다 견준다. 머리 행이 바뀌었거나 열쇠가 겹치는 표는 칸을 맞출 수 없어 오류다(바이트가 바뀐 것만 알린다).
    /// 행의 차례만 바꾼 것은 칸의 변경으로 나오지 않는다.
    fn diff(
        &self,
        before: Option<&[u8]>,
        after: Option<&[u8]>,
    ) -> Result<Vec<crate::diff::Unit>, MergeError> {
        let (before, after) = match (before, after) {
            (Some(b), Some(a)) => (Table::read(b)?, Table::read(a)?),
            (Some(b), None) => {
                let b = Table::read(b)?;
                let empty = Table::empty(&b.header);
                (b, empty)
            }
            (None, Some(a)) => {
                let a = Table::read(a)?;
                (Table::empty(&a.header), a)
            }
            (None, None) => return Ok(Vec::new()),
        };
        if before.header != after.header {
            return Err(MergeError::Unsupported(
                "머리 행이 바뀌어 칸을 맞출 수 없습니다".into(),
            ));
        }
        let header = &before.header;
        let cell =
            |key: &str, i: usize, b: Option<&String>, a: Option<&String>| crate::diff::Unit::Cell {
                key: key.to_owned(),
                column: header[i].clone(),
                column_index: i,
                before: b.cloned(),
                after: a.cloned(),
            };
        let mut out = Vec::new();
        for row in &before.rows {
            let key = &row[0];
            match after.find(key) {
                None => out.extend((0..header.len()).map(|i| cell(key, i, Some(&row[i]), None))),
                Some(next) => out.extend(
                    (1..header.len())
                        .filter(|i| row[*i] != next[*i])
                        .map(|i| cell(key, i, Some(&row[i]), Some(&next[i]))),
                ),
            }
        }
        for row in after
            .rows
            .iter()
            .filter(|row| before.find(&row[0]).is_none())
        {
            out.extend((0..header.len()).map(|i| cell(&row[0], i, None, Some(&row[i]))));
        }
        Ok(out)
    }
}

impl crate::anchor::FormatUnits for Csv {
    fn name(&self) -> &'static str {
        "csv"
    }

    /// 머리 행과 행들. 칸 수가 맞지 않거나 열쇠가 겹치는 표는 읽지 않는다(칸을 가리킬 수 없다).
    fn read(&self, bytes: &[u8]) -> Result<crate::anchor::Doc, MergeError> {
        let table = Table::read(bytes)?;
        Ok(crate::anchor::Doc::Table {
            header: table.header,
            rows: table.rows,
        })
    }

    /// 앵커의 칸 하나를 바꾼다. 표는 정해진 모양으로 다시 쓰고(합치기와 같다) 줄 끝은 원래 표를 따른다. 열쇠 칸은 바꾸지 않는다.
    fn replace(
        &self,
        bytes: &[u8],
        anchor: &crate::anchor::Anchor,
        text: &str,
    ) -> Result<Vec<u8>, MergeError> {
        let crate::anchor::Anchor::Cell {
            key,
            column,
            column_index,
        } = anchor
        else {
            return Err(MergeError::Unsupported("칸이 아닌 단위입니다".into()));
        };
        if *column_index == 0 {
            return Err(MergeError::Unsupported(
                "열쇠 칸은 바꾸지 않습니다. 행을 지우고 새로 더해 주세요".into(),
            ));
        }
        let newline = if bytes.windows(2).any(|pair| pair == b"\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let mut table = Table::read(bytes)?;
        if table.header.get(*column_index) != Some(column) {
            return Err(MergeError::Conflict(format!("{column} 칸이 없습니다")));
        }
        let Some(row) = table.rows.iter_mut().find(|row| row[0] == *key) else {
            return Err(MergeError::Conflict(format!("열쇠 {key} 의 행이 없습니다")));
        };
        row[*column_index] = text.to_owned();
        let mut out = vec![table.header];
        out.extend(table.rows);
        Ok(write_lines(&out, newline).into_bytes())
    }
}

/// 표를 열쇠 → (칸 이름 → 값) 으로 읽는다. 행의 차례는 버린다. 변경 사항을 시험할 때 견주는 모양이다.
pub fn cells(bytes: &[u8]) -> Result<BTreeMap<String, BTreeMap<String, String>>, MergeError> {
    let table = Table::read(bytes)?;
    Ok(table
        .rows
        .iter()
        .map(|row| {
            let named = table
                .header
                .iter()
                .cloned()
                .zip(row.iter().cloned())
                .collect();
            (row[0].clone(), named)
        })
        .collect())
}

/// 열쇠 → (칸 이름 → 값) 의 표에 칸 단위 변경을 적용한다. 뒤 값이 없는 칸은 지우고, 칸이 하나도 남지 않은 행은 지운다.
/// 앞 값이 표와 맞지 않거나 칸이 아닌 단위면 오류다.
pub fn apply_cells(
    table: &BTreeMap<String, BTreeMap<String, String>>,
    units: &[crate::diff::Unit],
) -> Result<BTreeMap<String, BTreeMap<String, String>>, crate::diff::ApplyError> {
    use crate::diff::{ApplyError, Unit};
    let mut out = table.clone();
    for unit in units {
        let Unit::Cell {
            key,
            column,
            before,
            after,
            ..
        } = unit
        else {
            return Err(ApplyError("칸이 아닌 단위입니다".into()));
        };
        let row = out.entry(key.clone()).or_default();
        if row.get(column) != before.as_ref() {
            return Err(ApplyError(format!(
                "열쇠 {key} 의 {column} 칸이 앞 판과 맞지 않습니다"
            )));
        }
        match after {
            Some(value) => row.insert(column.clone(), value.clone()),
            None => row.remove(column),
        };
        if row.is_empty() {
            out.remove(key);
        }
    }
    Ok(out)
}

/// `side` 가 base 와 함께 가진 행들을 base 와 같은 차례로 두었는가.
fn keeps_order(base: &Table, side: &Table) -> bool {
    let shared_in_side = side
        .rows
        .iter()
        .map(|row| &row[0])
        .filter(|key| base.find(key).is_some());
    let shared_in_base = base
        .rows
        .iter()
        .map(|row| &row[0])
        .filter(|key| side.find(key).is_some());
    shared_in_side.eq(shared_in_base)
}

struct Table {
    header: Vec<String>,
    rows: Vec<Vec<String>>,
}

impl Table {
    fn read(bytes: &[u8]) -> Result<Self, MergeError> {
        let text = std::str::from_utf8(bytes)
            .map_err(|_| MergeError::Unsupported("UTF-8 이 아닌 CSV 는 합치지 않습니다".into()))?;
        let mut rows = parse(text)?;
        if rows.is_empty() {
            return Err(MergeError::Unsupported(
                "머리 행이 없는 CSV 는 합치지 않습니다".into(),
            ));
        }
        let header = rows.remove(0);
        if header.is_empty() || rows.iter().any(|row| row.len() != header.len()) {
            return Err(MergeError::Unsupported(
                "칸 수가 머리 행과 다른 행이 있습니다".into(),
            ));
        }
        let mut seen = std::collections::HashSet::new();
        if let Some(row) = rows.iter().find(|row| !seen.insert(&row[0])) {
            return Err(MergeError::Unsupported(format!(
                "열쇠 {} 가 두 번 나옵니다",
                row[0]
            )));
        }
        Ok(Self { header, rows })
    }

    fn empty(header: &[String]) -> Self {
        Self {
            header: header.to_vec(),
            rows: Vec::new(),
        }
    }

    fn find(&self, key: &str) -> Option<&Vec<String>> {
        self.rows.iter().find(|row| row[0] == key)
    }
}

enum RowPick<'a> {
    /// 답이 하나다(없음이면 지운다).
    Same(Option<&'a Vec<String>>),
    /// 양쪽이 같은 행을 다르게 바꿨다. 칸마다 본다.
    Cells(Option<&'a Vec<String>>, &'a Vec<String>, &'a Vec<String>),
    DeleteModify,
}

fn three_way<'a>(
    b: Option<&'a Vec<String>>,
    h: Option<&'a Vec<String>>,
    m: Option<&'a Vec<String>>,
) -> RowPick<'a> {
    if h == m {
        RowPick::Same(h)
    } else if b == h {
        RowPick::Same(m)
    } else if b == m {
        RowPick::Same(h)
    } else {
        match (h, m) {
            (Some(h), Some(m)) => RowPick::Cells(b, h, m),
            _ => RowPick::DeleteModify,
        }
    }
}

/// CSV 를 행과 칸으로 읽는다. 따옴표 안의 쉼표 · 줄바꿈 · 두 겹 따옴표를 다룬다.
pub fn parse(text: &str) -> Result<Vec<Vec<String>>, MergeError> {
    #[derive(PartialEq)]
    enum At {
        /// 칸이 시작하는 자리. 아직 아무 글자도 읽지 않았다.
        Start,
        Plain,
        Quoted,
        /// 닫는 따옴표 바로 뒤. 쉼표 · 줄바꿈 · 끝만 올 수 있다.
        Closed,
    }
    let malformed = |what: &str| {
        Err(MergeError::Unsupported(format!(
            "CSV 를 읽지 못했습니다: {what}"
        )))
    };
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut at = At::Start;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match (&at, c) {
            (At::Quoted, '"') if chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            (At::Quoted, '"') => at = At::Closed,
            (At::Quoted, _) => field.push(c),
            (At::Start, '"') => at = At::Quoted,
            (_, ',') => {
                row.push(std::mem::take(&mut field));
                at = At::Start;
            }
            (_, '\r') if chars.peek() == Some(&'\n') => {}
            (_, '\n') => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
                at = At::Start;
            }
            (At::Closed, _) => return malformed("닫는 따옴표 뒤에 글자가 있습니다"),
            (_, '"') => return malformed("칸 가운데에 따옴표가 있습니다"),
            (_, '\r') => return malformed("줄바꿈 없는 \\r 이 있습니다"),
            _ => {
                field.push(c);
                at = At::Plain;
            }
        }
    }
    if at == At::Quoted {
        return malformed("닫히지 않은 따옴표가 있습니다");
    }
    // 마지막 줄바꿈 뒤가 비어 있으면 행이 없다. 따옴표로 감싼 빈 칸은 행이다.
    if at != At::Start || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    Ok(rows)
}

/// 행과 칸을 CSV 로 쓴다. 줄 끝은 `\n` 이다.
pub fn write(rows: &[Vec<String>]) -> String {
    write_lines(rows, "\n")
}

fn write_lines(rows: &[Vec<String>], newline: &str) -> String {
    let mut out = String::new();
    for row in rows {
        let cells: Vec<String> = row
            .iter()
            .map(|cell| {
                if cell.contains([',', '"', '\n', '\r']) {
                    format!("\"{}\"", cell.replace('"', "\"\""))
                } else {
                    cell.clone()
                }
            })
            .collect();
        out.push_str(&cells.join(","));
        out.push_str(newline);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merge(base: Option<&str>, head: &str, mine: &str) -> Result<String, MergeError> {
        Csv.merge(base.map(str::as_bytes), head.as_bytes(), mine.as_bytes())
            .map(|bytes| String::from_utf8(bytes).expect("utf-8"))
    }

    fn conflict(result: Result<String, MergeError>) -> bool {
        matches!(result, Err(MergeError::Conflict(_)))
    }

    const BASE: &str = "id,name,amount\n1,kim,100\n2,lee,200\n3,park,300\n";

    fn changes(before: &str, after: &str) -> Result<Vec<crate::diff::Unit>, MergeError> {
        use crate::diff::FormatDiff;
        Csv.diff(Some(before.as_bytes()), Some(after.as_bytes()))
    }

    fn cell(
        key: &str,
        column: &str,
        before: Option<&str>,
        after: Option<&str>,
    ) -> crate::diff::Unit {
        crate::diff::Unit::Cell {
            key: key.into(),
            column: column.into(),
            column_index: ["id", "name", "amount"]
                .iter()
                .position(|name| *name == column)
                .expect("BASE 의 칸"),
            before: before.map(Into::into),
            after: after.map(Into::into),
        }
    }

    #[test]
    fn 머리에_같은_이름의_칸이_둘이면_칸의_자리로_가린다() {
        assert_eq!(
            changes("id,x,x\n1,a,b\n", "id,x,x\n1,a,c\n"),
            Ok(vec![crate::diff::Unit::Cell {
                key: "1".into(),
                column: "x".into(),
                column_index: 2,
                before: Some("b".into()),
                after: Some("c".into()),
            }])
        );
    }

    #[test]
    fn 고친_칸만_열쇠와_칸_이름으로_나온다() {
        let after = "id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n";
        assert_eq!(
            changes(BASE, after),
            Ok(vec![cell("1", "amount", Some("100"), Some("150"))])
        );
    }

    #[test]
    fn 더하거나_지운_행은_열쇠_칸까지_모든_칸이_나온다() {
        let after = "id,name,amount\n1,kim,100\n2,lee,200\n4,choi,400\n";
        assert_eq!(
            changes(BASE, after),
            Ok(vec![
                cell("3", "id", Some("3"), None),
                cell("3", "name", Some("park"), None),
                cell("3", "amount", Some("300"), None),
                cell("4", "id", None, Some("4")),
                cell("4", "name", None, Some("choi")),
                cell("4", "amount", None, Some("400")),
            ])
        );
    }

    #[test]
    fn 행의_차례만_바꾼_표는_칸의_변경이_없다() {
        let after = "id,name,amount\n3,park,300\n1,kim,100\n2,lee,200\n";
        assert_eq!(changes(BASE, after), Ok(vec![]));
    }

    #[test]
    fn 머리_행이_바뀐_표는_칸으로_견주지_않는다() {
        let after = "id,name,total\n1,kim,100\n2,lee,200\n3,park,300\n";
        assert!(matches!(
            changes(BASE, after),
            Err(MergeError::Unsupported(_))
        ));
    }

    #[test]
    fn head_의_줄_끝이_crlf_이면_합친_결과도_crlf_로_쓴다() {
        let crlf = |text: &str| text.replace('\n', "\r\n");
        let head = crlf("id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n");
        let mine = crlf("id,name,amount\n1,kim,100\n2,lee,200\n3,park,350\n");
        assert_eq!(
            merge(Some(&crlf(BASE)), &head, &mine),
            Ok(crlf("id,name,amount\n1,kim,150\n2,lee,200\n3,park,350\n"))
        );
    }

    #[test]
    fn 머리에_bom_이_있는_파일은_합친_뒤에도_bom_이_남는다() {
        let bom = |text: &str| format!("\u{feff}{text}");
        let head = bom("id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n");
        let mine = bom("id,name,amount\n1,kim,100\n2,lee,200\n3,park,350\n");
        assert_eq!(
            merge(Some(&bom(BASE)), &head, &mine),
            Ok(bom("id,name,amount\n1,kim,150\n2,lee,200\n3,park,350\n"))
        );
    }

    #[test]
    fn 서로_다른_행을_고치면_둘_다_반영된다() {
        let head = "id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n";
        let mine = "id,name,amount\n1,kim,100\n2,lee,200\n3,park,350\n";
        assert_eq!(
            merge(Some(BASE), head, mine),
            Ok("id,name,amount\n1,kim,150\n2,lee,200\n3,park,350\n".into())
        );
    }

    #[test]
    fn 같은_행의_다른_칸을_고치면_칸마다_합친다() {
        let head = "id,name,amount\n1,KIM,100\n2,lee,200\n3,park,300\n";
        let mine = "id,name,amount\n1,kim,999\n2,lee,200\n3,park,300\n";
        assert_eq!(
            merge(Some(BASE), head, mine),
            Ok("id,name,amount\n1,KIM,999\n2,lee,200\n3,park,300\n".into())
        );
    }

    #[test]
    fn 같은_칸을_다르게_고치면_충돌이다() {
        let head = "id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n";
        let mine = "id,name,amount\n1,kim,175\n2,lee,200\n3,park,300\n";
        assert!(conflict(merge(Some(BASE), head, mine)));
    }

    #[test]
    fn 같은_칸을_같게_고치면_충돌이_아니다() {
        let both = "id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n";
        assert_eq!(merge(Some(BASE), both, both), Ok(both.into()));
    }

    #[test]
    fn 양쪽이_더한_새_행은_head_의_행_뒤에_mine_의_행이_붙는다() {
        let head = format!("{BASE}4,choi,400\n");
        let mine = format!("{BASE}5,jung,500\n");
        assert_eq!(
            merge(Some(BASE), &head, &mine),
            Ok(format!("{BASE}4,choi,400\n5,jung,500\n"))
        );
    }

    #[test]
    fn 양쪽이_같은_열쇠로_다른_행을_더하면_충돌이다() {
        let head = format!("{BASE}4,choi,400\n");
        let mine = format!("{BASE}4,choi,401\n");
        assert!(conflict(merge(Some(BASE), &head, &mine)));
    }

    #[test]
    fn 한쪽이_지운_행을_다른_쪽이_그대로_두면_지운다() {
        let head = "id,name,amount\n1,kim,100\n3,park,300\n";
        let mine = "id,name,amount\n1,kim,111\n2,lee,200\n3,park,300\n";
        assert_eq!(
            merge(Some(BASE), head, mine),
            Ok("id,name,amount\n1,kim,111\n3,park,300\n".into())
        );
    }

    #[test]
    fn 한쪽이_지운_행을_다른_쪽이_고치면_충돌이다() {
        let head = "id,name,amount\n1,kim,100\n3,park,300\n";
        let mine = "id,name,amount\n1,kim,100\n2,lee,250\n3,park,300\n";
        assert!(conflict(merge(Some(BASE), head, mine)));
    }

    #[test]
    fn 머리_행이_다르면_합치지_않는다() {
        let head = "id,name,amount,memo\n1,kim,100,\n2,lee,200,\n3,park,300,\n";
        assert!(matches!(
            merge(Some(BASE), head, BASE),
            Err(MergeError::Unsupported(_))
        ));
    }

    #[test]
    fn 한_파일에_같은_열쇠가_둘이면_합치지_않는다() {
        let head = "id,name,amount\n1,kim,100\n1,kim,101\n";
        assert!(matches!(
            merge(Some(BASE), head, BASE),
            Err(MergeError::Unsupported(_))
        ));
    }

    #[test]
    fn base_없이_양쪽이_만든_파일도_열쇠로_합친다() {
        let head = "id,v\n1,a\n";
        let mine = "id,v\n2,b\n";
        assert_eq!(merge(None, head, mine), Ok("id,v\n1,a\n2,b\n".into()));
    }

    #[test]
    fn 따옴표와_쉼표와_줄바꿈이_든_칸도_그대로_오간다() {
        let rows = vec![
            vec!["id".into(), "note".into()],
            vec!["1".into(), "a, \"b\"\nc".into()],
            vec!["2".into(), String::new()],
        ];
        let text = write(&rows);
        assert_eq!(text, "id,note\n1,\"a, \"\"b\"\"\nc\"\n2,\n");
        assert_eq!(parse(&text), Ok(rows));
        assert_eq!(
            parse("id,note\r\n1,x\r\n"),
            Ok(vec![
                vec!["id".into(), "note".into()],
                vec!["1".into(), "x".into()]
            ])
        );
    }

    #[test]
    fn 한쪽이_행의_순서를_바꾸면_합치지_않는다() {
        // 순서를 바꾼 편집을 head 의 순서로 덮으면 그 편집이 조용히 사라진다.
        let head = "id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n";
        let mine = "id,name,amount\n3,park,300\n2,lee,200\n1,kim,100\n";
        assert!(matches!(
            merge(Some(BASE), head, mine),
            Err(MergeError::Unsupported(_))
        ));
        assert!(matches!(
            merge(Some(BASE), mine, head),
            Err(MergeError::Unsupported(_))
        ));
    }

    #[test]
    fn mine_이_가운데에_넣은_새_행은_mine_에서_바로_앞에_있던_행_뒤에_들어간다() {
        let head = "id,name,amount\n1,kim,150\n2,lee,200\n3,park,300\n";
        let mine = "id,name,amount\n0,first,1\n1,kim,100\n2,lee,200\n9,mid,9\n3,park,300\n";
        assert_eq!(
            merge(Some(BASE), head, mine),
            Ok("id,name,amount\n0,first,1\n1,kim,150\n2,lee,200\n9,mid,9\n3,park,300\n".into())
        );
    }

    #[test]
    fn 마지막_행이_따옴표로_감싼_빈_칸_하나여도_읽는다() {
        assert_eq!(
            parse("id\n1\n\"\""),
            Ok(vec![
                vec!["id".into()],
                vec!["1".into()],
                vec![String::new()]
            ])
        );
    }

    #[test]
    fn 닫는_따옴표_뒤에_글자가_붙으면_읽지_않는다() {
        assert!(matches!(
            parse("a,\"b\"c\n"),
            Err(MergeError::Unsupported(_))
        ));
    }

    #[test]
    fn 닫히지_않은_따옴표는_읽지_않는다() {
        assert!(matches!(
            parse("id\n\"open\n"),
            Err(MergeError::Unsupported(_))
        ));
    }
}
