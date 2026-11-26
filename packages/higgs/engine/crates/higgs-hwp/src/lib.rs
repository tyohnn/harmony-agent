//! 한글 문서(HWP 5 · HWPX)의 형식 엔진. 문단을 단위로 세 갈래 합치기를 하고, 제안의 변경 사항도 문단마다 적는다.
//!
//! - 문서는 rhwp 로 읽는다. 구역마다 문단의 목록을 base · head · mine 에서 견주어, 서로 다른 문단을 고쳤으면 둘 다 받고 같은 문단을 다르게
//!   고쳤으면 충돌이다(충돌의 단위는 문단 하나다). 목록을 견주는 셈은 `higgs_formats::sequence` 가 하고, 같은 자리에 양쪽이 다른 문단을
//!   넣었으면 차례를 알 수 없어 충돌로 둔다.
//! - 합친 문서는 head 의 문서에 문단만 갈아 끼운 것이고, head 와 같은 형식(HWP 5 · HWPX)으로 쓴다.
//! - ⚠ **내용을 잃으며 합치지 않는다.** rhwp 의 손실 보고가 비지 않았거나, 쓴 문서를 다시 읽은 문단의 지문이 합친 문단과 다르면 합치지 않는다(사람이 고른다).
//! - ⚠ **문단 밖은 head 의 것을 쓴다.** 그래서 mine 이 문단 밖(글자 · 문단 모양의 정의, 쪽 설정, 그림, 문서 속성)을 바꿨으면 합치지 않는다.
//!   저장할 때마다 바뀌는 칸(캐럿 위치, 미리 보기, 요약 정보, HWPX 의 settings.xml, 줄 배치)은 견주지 않는다.
//! - 다루지 않는 것(합치지 않고 충돌로 둔다): 구역 수가 다른 문서, base 와 다른 표 · 그림 같은 컨트롤이 든 문단을 mine 에서 가져와야 할 때, mine 이 head 에 없는
//!   글자 · 문단 모양을 쓸 때, 배포용 · 암호 문서, 바뀐 문단이 너무 많아 견주는 데 메모리가 많이 드는 문서.
//!
//! 이 crate 는 어댑터 층이다. rhwp 가 무거워 도메인(`higgs-formats`)에 두지 않는다(`scripts/check-layers.mjs`).

use higgs_core::DrivePath;
use higgs_formats::anchor::{Anchor, Doc, FormatUnits, Para};
use higgs_formats::resolve::{
    Answer, ConflictUnit, FormatResolve, Pick, Resolution, UnitConflict, answer_for, joined,
};
use higgs_formats::sequence::{self, InsertPolicy, Piece, SequenceError, Source};
use higgs_formats::{FormatDiff, FormatMerge, MergeError, Unit};
use rhwp::model::document::Document;
use rhwp::model::paragraph::Paragraph;
use sha2::{Digest, Sha256};

/// 한글 문서의 엔진.
pub struct Hwp;

/// 경로의 확장자로 한글 문서의 엔진을 고른다.
pub fn for_path(path: &DrivePath) -> Option<&'static dyn FormatMerge> {
    let name = path.as_str().rsplit('/').next().unwrap_or_default();
    let extension = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase());
    match extension.as_deref() {
        Some("hwp") | Some("hwpx") => Some(&Hwp),
        _ => None,
    }
}

/// 경로의 확장자로 한글 문서의 변경 사항 엔진을 고른다.
pub fn diff_for_path(path: &DrivePath) -> Option<&'static dyn FormatDiff> {
    for_path(path).map(|_| &Hwp as &'static dyn FormatDiff)
}

impl FormatDiff for Hwp {
    fn name(&self) -> &'static str {
        "hwp"
    }

    /// 문단마다 견준다. 같은 문단인지는 합치기와 같은 지문으로 보고(모양만 바꾼 문단도 바뀐 것이다), 적는 글은 문단의 글자다.
    /// 구역은 차례대로 이어 한 목록으로 본다.
    fn diff(&self, before: Option<&[u8]>, after: Option<&[u8]>) -> Result<Vec<Unit>, MergeError> {
        let (before, after) = (paragraphs(before)?, paragraphs(after)?);
        let prints = |list: &[(String, String)]| -> Vec<String> {
            list.iter().map(|(print, _)| print.clone()).collect()
        };
        let edits = sequence::edits(&prints(&before), &prints(&after)).map_err(|_| {
            MergeError::Unsupported("바뀐 문단이 너무 많아 문단마다 견주지 않습니다".into())
        })?;
        Ok(edits
            .into_iter()
            .map(|edit| Unit::Paragraph {
                before_index: edit.before_at,
                after_index: edit.after_at,
                before: edit.before_at.map(|at| before[at].1.clone()),
                after: edit.after_at.map(|at| after[at].1.clone()),
            })
            .collect())
    }
}

/// 경로의 확장자로 한글 문서의 단위 엔진(의견의 앵커)을 고른다.
pub fn units_for_path(path: &DrivePath) -> Option<&'static dyn FormatUnits> {
    for_path(path).map(|_| &Hwp as &'static dyn FormatUnits)
}

impl FormatUnits for Hwp {
    fn name(&self) -> &'static str {
        "hwp"
    }

    /// 문단마다 지문의 해시와 글자. 변경 사항의 문단과 같은 번호(모든 구역을 이어 0부터)다.
    fn read(&self, bytes: &[u8]) -> Result<Doc, MergeError> {
        Ok(Doc::Paragraphs(
            paragraphs(Some(bytes))?
                .into_iter()
                .map(|(print, text)| Para {
                    print: hex(&Sha256::digest(print.as_bytes())),
                    text,
                })
                .collect(),
        ))
    }

    /// 문단 하나의 글을 바꾼다. 문단의 글을 지우고 새 글을 넣으므로 문단의 첫 글자 모양을 따른다. 표 · 그림이 든 문단과 줄바꿈이 든 글은 바꾸지 않고,
    /// 쓴 문서를 다시 읽어 그 문단이 새 글이고 다른 문단이 그대로일 때만 돌려준다(⚠ 내용을 잃으며 바꾸지 않는다).
    fn replace(&self, bytes: &[u8], anchor: &Anchor, text: &str) -> Result<Vec<u8>, MergeError> {
        let Anchor::Paragraph { index, print, .. } = anchor else {
            return Err(MergeError::Unsupported("문단이 아닌 단위입니다".into()));
        };
        if text.contains(['\n', '\r']) {
            return Err(MergeError::Unsupported(
                "문단의 글에는 줄바꿈을 넣지 못합니다".into(),
            ));
        }
        let format = format_of(bytes)?;
        let Doc::Paragraphs(before) = self.read(bytes)? else {
            return Err(MergeError::Unsupported("문단을 읽지 못했습니다".into()));
        };
        if before.get(*index).map(|para| &para.print) != Some(print) {
            return Err(MergeError::Conflict(format!(
                "{}번째 문단이 가리킨 문단과 다릅니다",
                index + 1
            )));
        }
        let mut core = rhwp::DocumentCore::from_bytes(bytes).map_err(|error| {
            MergeError::Unsupported(format!("한글 문서를 읽지 못했습니다: {error}"))
        })?;
        let (section, at) = locate(core.document(), *index)
            .ok_or_else(|| MergeError::Conflict("문단을 찾지 못했습니다".into()))?;
        let paragraph = &core.document().sections[section].paragraphs[at];
        if !paragraph.controls.is_empty() {
            return Err(MergeError::Unsupported(
                "표 · 그림이 든 문단의 글은 바꾸지 않습니다".into(),
            ));
        }
        let count = paragraph.text.chars().count();
        let edit = |error: rhwp::HwpError| {
            MergeError::Unsupported(format!("문단의 글을 바꾸지 못했습니다: {error}"))
        };
        if count > 0 {
            core.delete_text_native(section, at, 0, count)
                .map_err(edit)?;
        }
        if !text.is_empty() {
            core.insert_text_native(section, at, 0, text)
                .map_err(edit)?;
        }
        let saved = match format {
            Format::Hwp5 => rhwp::serializer::serialize_hwp_with_report(core.document()),
            Format::Hwpx => rhwp::serializer::serialize_hwpx_with_report(core.document()),
        }
        .map_err(|error| {
            MergeError::Unsupported(format!("바꾼 한글 문서를 쓰지 못했습니다: {error}"))
        })?;
        if !saved.content_loss().is_empty() {
            return Err(MergeError::Unsupported(
                "바꾸면 잃는 내용이 있어 바꾸지 않습니다".into(),
            ));
        }
        let out = saved.into_bytes();
        let Doc::Paragraphs(after) = self.read(&out)? else {
            return Err(MergeError::Unsupported("문단을 읽지 못했습니다".into()));
        };
        let others_kept = before.len() == after.len()
            && before
                .iter()
                .zip(&after)
                .enumerate()
                .all(|(i, (a, b))| i == *index || a.print == b.print);
        if !others_kept || after[*index].text != text {
            return Err(MergeError::Unsupported(
                "바꾼 한글 문서를 다시 읽은 문단이 다릅니다".into(),
            ));
        }
        Ok(out)
    }
}

/// 모든 구역을 이은 문단 번호를 (구역, 구역 안의 번호)로 옮긴다.
fn locate(doc: &Document, mut index: usize) -> Option<(usize, usize)> {
    for (section, list) in doc.sections.iter().enumerate() {
        if index < list.paragraphs.len() {
            return Some((section, index));
        }
        index -= list.paragraphs.len();
    }
    None
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// 문서의 문단마다 (지문, 글자). 없는 문서는 문단이 없다.
fn paragraphs(bytes: Option<&[u8]>) -> Result<Vec<(String, String)>, MergeError> {
    let Some(bytes) = bytes else {
        return Ok(Vec::new());
    };
    let doc = read(bytes)?;
    if doc.header.distribution || doc.header.encrypted {
        return Err(MergeError::Unsupported(
            "배포용 · 암호 한글 문서는 견주지 않습니다".into(),
        ));
    }
    doc.sections
        .iter()
        .flat_map(|section| section.paragraphs.iter())
        .map(|paragraph| Ok((fingerprint(paragraph)?, paragraph.text.clone())))
        .collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Format {
    Hwp5,
    Hwpx,
}

fn format_of(bytes: &[u8]) -> Result<Format, MergeError> {
    if bytes.starts_with(b"PK\x03\x04") {
        Ok(Format::Hwpx)
    } else if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
        Ok(Format::Hwp5)
    } else {
        Err(MergeError::Unsupported(
            "한글 문서(HWP 5 · HWPX)가 아닙니다".into(),
        ))
    }
}

fn read(bytes: &[u8]) -> Result<Document, MergeError> {
    format_of(bytes)?;
    rhwp::parse_document(bytes)
        .map_err(|error| MergeError::Unsupported(format!("한글 문서를 읽지 못했습니다: {error}")))
}

/// 문단의 지문. 같으면 같은 문단으로 본다. 줄 배치처럼 조판이 다시 셈하는 칸과, 저장기가 자리로 다시 정하는 「목록의 마지막 문단」
/// 표시(`char_count_msb`)는 뺀다. 그 표시를 넣으면 마지막 문단 뒤에 문단을 더한 결과를 다시 읽은 문단이 달라 보인다.
fn fingerprint(paragraph: &Paragraph) -> Result<String, MergeError> {
    let mut value = serde_json::to_value(paragraph).map_err(|error| {
        MergeError::Unsupported(format!("한글 문서의 문단을 견주지 못했습니다: {error}"))
    })?;
    if let Some(fields) = value.as_object_mut() {
        for derived in ["line_segs", "char_offsets", "char_count_msb"] {
            fields.remove(derived);
        }
    }
    Ok(value.to_string())
}

/// `Debug` 로 쓴 글을 바로 해시에 넣는다. 그림처럼 큰 바이트를 글로 모으지 않는다.
struct Hashing(Sha256);

impl std::fmt::Write for Hashing {
    fn write_str(&mut self, text: &str) -> std::fmt::Result {
        self.0.update(text.as_bytes());
        Ok(())
    }
}

/// 저장할 때마다 바뀌는 보조 항목(미리 보기 · 요약 정보 · 캐럿을 담은 설정 · rhwp 가 적는 줄 배치).
fn volatile(name: &str) -> bool {
    name.starts_with("Preview/")
        || name.contains("RhwpLineSegTags")
        || name.ends_with("settings.xml")
        || name.contains("SummaryInformation")
        || name.contains("PrvImage")
        || name.contains("PrvText")
}

/// 문단 밖의 지문. 문단 목록과 원본 바이트, 저장할 때마다 바뀌는 칸은 뺀다.
fn outer_print(doc: &Document) -> [u8; 32] {
    use std::fmt::Write;
    let mut out = Hashing(Sha256::new());
    let header = &doc.header;
    let mut properties = doc.doc_properties.clone();
    properties.raw_data = None;
    (
        properties.caret_list_id,
        properties.caret_para_id,
        properties.caret_char_pos,
    ) = (0, 0, 0);
    let mut info = doc.doc_info.clone();
    info.raw_stream = None;
    info.raw_stream_dirty = false;
    info.raw_provenance = None;
    let _ = write!(
        out,
        "{:?}|{}|{}|{}|{:?}|{:?}|{:?}",
        header.version,
        header.compressed,
        header.encrypted,
        header.distribution,
        properties,
        info,
        doc.bin_data_content,
    );
    for (name, bytes) in doc.extra_streams.iter().chain(&doc.hwpx_aux_entries) {
        if !volatile(name) {
            let _ = write!(out, "|{name}:{:?}", Sha256::digest(bytes));
        }
    }
    for section in &doc.sections {
        let _ = write!(
            out,
            "|{:?}|{:?}",
            section.section_def, section.trailing_lists
        );
    }
    out.0.finalize().into()
}

/// 구역 하나의 문단 목록을 세 갈래로 합친다. 같은 자리에 양쪽이 다른 문단을 넣었으면 어느 차례가 맞는지 모르므로 충돌이다.
/// 겹친 자리는 멈추지 않고 조각으로 남긴다(충돌 사항).
fn merge_section(
    base: &[String],
    head: &[String],
    mine: &[String],
) -> Result<Vec<Piece>, MergeError> {
    sequence::merge_pieces(base, head, mine, InsertPolicy::Conflict).map_err(|error| {
        MergeError::Conflict(match error {
            SequenceError::TooLarge => "바뀐 문단이 너무 많아 합치지 않습니다".into(),
            SequenceError::Overlap { at } => {
                format!("{}번째 문단 둘레를 양쪽이 다르게 고쳤습니다", at + 1)
            }
            SequenceError::Unmatched => "문단을 맞추지 못했습니다".into(),
        })
    })
}

/// 문단의 컨트롤(표 · 그림 · 구역 정의 같은)을 견주는 글.
fn controls_print(paragraph: &Paragraph) -> Option<String> {
    serde_json::to_string(&paragraph.controls).ok()
}

/// mine 에서 가져오는 문단이 head 의 문서에서도 같은 뜻인가. 모양의 번호가 가리키는 정의가 같고, 컨트롤이 없거나 갈아 끼운
/// base 문단의 컨트롤과 같아야 한다(구역의 첫 문단은 구역 · 단 정의를 늘 담는다). 컨트롤을 가져올 때는 head 가 문단 밖(구역 정의 포함)을
/// 바꾸지 않았어야 한다. 바꿨으면 base 의 컨트롤이 head 의 정의를 되돌릴 수 있다.
fn portable(
    paragraph: &Paragraph,
    replaced: Option<&Paragraph>,
    head_outer_unchanged: bool,
    head: &Document,
    mine: &Document,
) -> bool {
    let same = |a: Option<String>, b: Option<String>| a.is_some() && a == b;
    let debug = |item: Option<&dyn std::fmt::Debug>| item.map(|item| format!("{item:?}"));
    let para = usize::from(paragraph.para_shape_id);
    let style = usize::from(paragraph.style_id);
    let controls_kept = paragraph.controls.is_empty()
        || head_outer_unchanged
            && replaced.is_some_and(|base| {
                controls_print(paragraph).is_some()
                    && controls_print(paragraph) == controls_print(base)
            });
    controls_kept
        && same(
            debug(
                head.doc_info
                    .para_shapes
                    .get(para)
                    .map(|s| s as &dyn std::fmt::Debug),
            ),
            debug(
                mine.doc_info
                    .para_shapes
                    .get(para)
                    .map(|s| s as &dyn std::fmt::Debug),
            ),
        )
        && same(
            debug(
                head.doc_info
                    .styles
                    .get(style)
                    .map(|s| s as &dyn std::fmt::Debug),
            ),
            debug(
                mine.doc_info
                    .styles
                    .get(style)
                    .map(|s| s as &dyn std::fmt::Debug),
            ),
        )
        && paragraph.char_shapes.iter().all(|shape| {
            let id = shape.char_shape_id as usize;
            same(
                debug(
                    head.doc_info
                        .char_shapes
                        .get(id)
                        .map(|s| s as &dyn std::fmt::Debug),
                ),
                debug(
                    mine.doc_info
                        .char_shapes
                        .get(id)
                        .map(|s| s as &dyn std::fmt::Debug),
                ),
            )
        })
}

impl FormatMerge for Hwp {
    fn name(&self) -> &'static str {
        "hwp"
    }

    fn merge(&self, base: Option<&[u8]>, head: &[u8], mine: &[u8]) -> Result<Vec<u8>, MergeError> {
        self.resolve(base, head, mine, &[])?.merged()
    }
}

impl FormatResolve for Hwp {
    fn name(&self) -> &'static str {
        "hwp"
    }

    /// 겹친 문단 덩어리마다 충돌 사항이다. 원본 · 제안 · 둘 다(원본의 문단 뒤에 제안의 문단)를 고르고, 직접 쓰기는 아직 없다.
    /// 제안의 문단을 가져올 때는 합치기와 같은 조건(표 · 그림 · 새 모양이 없음)을 본다.
    fn resolve(
        &self,
        base: Option<&[u8]>,
        head: &[u8],
        mine: &[u8],
        answers: &[Answer],
    ) -> Result<Resolution, MergeError> {
        let format = format_of(head)?;
        let Some(base) = base else {
            return Err(MergeError::Conflict(
                "양쪽이 따로 만든 한글 문서는 합치지 않습니다".into(),
            ));
        };
        let (base_doc, head_doc, mine_doc) = (read(base)?, read(head)?, read(mine)?);
        if [&base_doc, &head_doc, &mine_doc]
            .iter()
            .any(|doc| doc.header.distribution || doc.header.encrypted)
        {
            return Err(MergeError::Unsupported(
                "배포용 · 암호 한글 문서는 합치지 않습니다".into(),
            ));
        }
        let (base_outer, head_outer, mine_outer) = (
            outer_print(&base_doc),
            outer_print(&head_doc),
            outer_print(&mine_doc),
        );
        if mine_outer != base_outer && mine_outer != head_outer {
            return Err(MergeError::Conflict(
                "문단 밖(글자 · 문단 모양, 쪽 설정, 그림)을 고친 한글 문서는 합치지 않습니다"
                    .into(),
            ));
        }
        if base_doc.sections.len() != head_doc.sections.len()
            || base_doc.sections.len() != mine_doc.sections.len()
        {
            return Err(MergeError::Conflict(
                "구역의 수가 바뀐 한글 문서는 합치지 않습니다".into(),
            ));
        }

        let mut merged = head_doc.clone();
        let mut expected: Vec<Vec<String>> = Vec::new();
        let mut open = Vec::new();
        // 앞 구역들의 base 문단 수. 충돌 사항의 문단 번호는 모든 구역을 이어 센다.
        let mut offset = 0;
        for (index, section) in merged.sections.iter_mut().enumerate() {
            let prints = |doc: &Document| -> Result<Vec<String>, MergeError> {
                doc.sections[index]
                    .paragraphs
                    .iter()
                    .map(fingerprint)
                    .collect()
            };
            let pieces = merge_section(
                &prints(&base_doc)?,
                &prints(&head_doc)?,
                &prints(&mine_doc)?,
            )?;
            let (base_list, head_list, mine_list) = (
                &base_doc.sections[index].paragraphs,
                &head_doc.sections[index].paragraphs,
                &mine_doc.sections[index].paragraphs,
            );
            let portable_from_mine =
                |at: usize, replaces: Option<usize>| -> Result<Paragraph, MergeError> {
                    let paragraph = &mine_list[at];
                    let replaced = replaces.and_then(|at| base_list.get(at));
                    if !portable(
                        paragraph,
                        replaced,
                        head_outer == base_outer,
                        &head_doc,
                        &mine_doc,
                    ) {
                        return Err(MergeError::Conflict(
                            "표 · 그림이 든 문단이나 새 글자 · 문단 모양은 합치지 않습니다".into(),
                        ));
                    }
                    Ok(paragraph.clone())
                };
            let mut paragraphs = Vec::with_capacity(pieces.len());
            let mut changed = false;
            for piece in pieces {
                match piece {
                    Piece::Take(Source::Head(at)) => paragraphs.push(head_list[at].clone()),
                    Piece::Take(Source::Mine { at, replaces }) => {
                        paragraphs.push(portable_from_mine(at, replaces)?);
                        changed = true;
                    }
                    Piece::Conflict(region) => {
                        let texts = |list: &[Paragraph], at: &[usize]| {
                            let texts: Vec<&str> =
                                at.iter().map(|index| list[*index].text.as_str()).collect();
                            joined(&texts)
                        };
                        let base_at: Vec<usize> = region.base.clone().collect();
                        let conflict = UnitConflict {
                            unit: ConflictUnit::Paragraphs {
                                index: offset + region.base.start,
                            },
                            message: format!(
                                "{}번째 문단 둘레를 양쪽이 다르게 고쳤습니다",
                                region.at + 1
                            ),
                            base: texts(base_list, &base_at),
                            current: texts(head_list, &region.head),
                            proposed: texts(mine_list, &region.mine),
                            choices: vec![Pick::Current, Pick::Proposed, Pick::Both],
                        };
                        let Some(answer) = answer_for(answers, &conflict) else {
                            open.push(conflict);
                            continue;
                        };
                        if matches!(answer.pick, Pick::Current | Pick::Both) {
                            paragraphs.extend(region.head.iter().map(|at| head_list[*at].clone()));
                        }
                        if matches!(answer.pick, Pick::Proposed | Pick::Both) {
                            for (offset_in, at) in region.mine.iter().enumerate() {
                                let replaces = (region.base.start + offset_in < region.base.end)
                                    .then_some(region.base.start + offset_in);
                                paragraphs.push(portable_from_mine(*at, replaces)?);
                                changed = true;
                            }
                        }
                    }
                }
            }
            offset += base_list.len();
            if changed || paragraphs.len() != section.paragraphs.len() {
                section.paragraphs = paragraphs;
                // 원본 바이트를 다시 쓰지 않게 한다(문단을 바꿨다).
                section.raw_stream = None;
                section.raw_provenance = None;
            }
            expected.push(
                section
                    .paragraphs
                    .iter()
                    .map(fingerprint)
                    .collect::<Result<_, _>>()?,
            );
        }
        if !open.is_empty() {
            return Ok(Resolution::Open(open));
        }

        let saved = match format {
            Format::Hwp5 => rhwp::serializer::serialize_hwp_with_report(&merged),
            Format::Hwpx => rhwp::serializer::serialize_hwpx_with_report(&merged),
        }
        .map_err(|error| {
            MergeError::Unsupported(format!("합친 한글 문서를 쓰지 못했습니다: {error}"))
        })?;
        if !saved.content_loss().is_empty() {
            return Err(MergeError::Unsupported(
                "합치면 잃는 내용이 있어 합치지 않습니다".into(),
            ));
        }
        let bytes = saved.into_bytes();
        // 쓴 문서를 다시 읽어 합친 문단과 같은지 본다.
        let written = read(&bytes)?;
        let actual: Vec<Vec<String>> = written
            .sections
            .iter()
            .map(|section| section.paragraphs.iter().map(fingerprint).collect())
            .collect::<Result<_, _>>()?;
        if actual != expected {
            return Err(MergeError::Unsupported(
                "합친 한글 문서를 다시 읽은 문단이 다릅니다".into(),
            ));
        }
        Ok(Resolution::Merged(bytes))
    }
}

/// 경로의 확장자로 한글 문서의 충돌 사항 엔진을 고른다.
pub fn resolve_for_path(path: &DrivePath) -> Option<&'static dyn FormatResolve> {
    for_path(path).map(|_| &Hwp as &'static dyn FormatResolve)
}
