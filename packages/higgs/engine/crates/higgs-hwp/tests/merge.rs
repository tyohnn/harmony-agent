//! 한글 문서를 문단마다 합친다. 문서는 rhwp 로 빈 문서에 문단을 써서 만든다.

use higgs_formats::{FormatMerge, MergeError};
use higgs_hwp::Hwp;

/// 문단들로 한글 문서를 만든다(`hwpx` 면 HWPX, 아니면 HWP 5).
fn document(paragraphs: &[&str], hwpx: bool) -> Vec<u8> {
    let mut core = rhwp::DocumentCore::new_empty();
    core.create_blank_document_native().expect("빈 문서");
    for (index, text) in paragraphs.iter().enumerate() {
        if index > 0 {
            let end = paragraphs[index - 1].chars().count();
            core.split_paragraph_native(0, index - 1, end, None)
                .expect("문단 나누기");
        }
        core.insert_text_native(0, index, 0, text).expect("쓰기");
    }
    if hwpx {
        rhwp::serializer::serialize_hwpx(core.document()).expect("HWPX")
    } else {
        rhwp::serializer::serialize_hwp(core.document()).expect("HWP")
    }
}

fn hwp(paragraphs: &[&str]) -> Vec<u8> {
    document(paragraphs, false)
}

fn texts(bytes: &[u8]) -> Vec<String> {
    let doc = rhwp::parse_document(bytes).expect("읽기");
    doc.sections
        .iter()
        .flat_map(|section| section.paragraphs.iter().map(|p| p.text.clone()))
        .collect()
}

fn merge(base: &[&str], head: &[&str], mine: &[&str]) -> Result<Vec<String>, MergeError> {
    Hwp.merge(Some(&hwp(base)), &hwp(head), &hwp(mine))
        .map(|bytes| texts(&bytes))
}

fn conflict<T>(result: Result<T, MergeError>) -> bool {
    matches!(result, Err(MergeError::Conflict(_)))
}

#[test]
fn 서로_다른_문단을_고치면_둘_다_반영된다() {
    assert_eq!(
        merge(
            &["가", "나", "다"],
            &["가 고침", "나", "다"],
            &["가", "나", "다 고침"]
        ),
        Ok(vec!["가 고침".into(), "나".into(), "다 고침".into()])
    );
}

#[test]
fn 같은_문단을_다르게_고치면_충돌이다() {
    assert!(conflict(merge(
        &["가", "나"],
        &["가 머리", "나"],
        &["가 내것", "나"]
    )));
}

#[test]
fn 같은_문단을_같게_고치면_충돌이_아니다() {
    assert_eq!(
        merge(&["가", "나"], &["가!", "나"], &["가!", "나"]),
        Ok(vec!["가!".into(), "나".into()])
    );
}

#[test]
fn 한쪽이_더한_문단과_다른_쪽이_고친_문단이_함께_남는다() {
    assert_eq!(
        merge(
            &["가", "나", "다"],
            &["가", "나", "새 문단", "다"],
            &["가", "나", "다 고침"]
        ),
        Ok(vec![
            "가".into(),
            "나".into(),
            "새 문단".into(),
            "다 고침".into()
        ])
    );
}

#[test]
fn 양쪽이_같은_자리에_다른_문단을_더하면_충돌이다() {
    assert!(conflict(merge(
        &["가", "나"],
        &["가", "머리 문단", "나"],
        &["가", "내 문단", "나"]
    )));
}

#[test]
fn 한쪽이_지운_문단을_다른_쪽이_그대로_두면_지우고_고쳤으면_충돌이다() {
    assert_eq!(
        merge(&["가", "나", "다"], &["가", "다"], &["가", "나", "다!"]),
        Ok(vec!["가".into(), "다!".into()])
    );
    assert!(conflict(merge(
        &["가", "나", "다"],
        &["가", "다"],
        &["가", "나 고침", "다"]
    )));
}

#[test]
fn 양쪽이_따로_만든_문서는_합치지_않는다() {
    assert!(conflict(Hwp.merge(None, &hwp(&["가"]), &hwp(&["나"]))));
}

#[test]
fn hwpx_를_합치면_hwpx_로_낸다() {
    let (base, head, mine) = (
        document(&["가", "나"], true),
        document(&["가 고침", "나"], true),
        document(&["가", "나 고침"], true),
    );
    let merged = Hwp.merge(Some(&base), &head, &mine).expect("합치기");
    assert!(merged.starts_with(b"PK"), "HWPX 는 zip 이다");
    assert_eq!(
        texts(&merged),
        vec!["가 고침".to_owned(), "나 고침".to_owned()]
    );
}

#[test]
fn 한글_문서가_아니면_합치지_않는다() {
    let result = Hwp.merge(Some(b"not hwp"), b"not hwp either", b"nor this");
    assert!(
        matches!(result, Err(MergeError::Unsupported(_))),
        "{result:?}"
    );
}

#[test]
fn 같은_입력이면_같은_바이트를_낸다() {
    let (base, head, mine) = (hwp(&["가", "나"]), hwp(&["가!", "나"]), hwp(&["가", "나!"]));
    assert_eq!(
        Hwp.merge(Some(&base), &head, &mine),
        Hwp.merge(Some(&base), &head, &mine)
    );
}

#[test]
fn 확장자로_한글_문서의_엔진을_고른다() {
    let p = |raw: &str| higgs_core::DrivePath::parse(raw).expect("경로");
    assert_eq!(
        higgs_hwp::for_path(&p("/보고서/계획.HWP")).map(|f| f.name()),
        Some("hwp")
    );
    assert_eq!(
        higgs_hwp::for_path(&p("/a.hwpx")).map(|f| f.name()),
        Some("hwp")
    );
    assert!(higgs_hwp::for_path(&p("/a.csv")).is_none());
}

/// 문서를 읽어 고친 뒤 같은 형식으로 다시 쓴다.
fn edited(bytes: &[u8], edit: impl FnOnce(&mut rhwp::model::document::Document)) -> Vec<u8> {
    let mut doc = rhwp::parse_document(bytes).expect("읽기");
    edit(&mut doc);
    for section in &mut doc.sections {
        section.raw_stream = None;
        section.raw_provenance = None;
    }
    doc.doc_info.raw_stream = None;
    doc.doc_info.raw_stream_dirty = true;
    rhwp::serializer::serialize_hwp(&doc).expect("HWP")
}

#[test]
fn 내것이_문단_밖의_글자_모양만_바꿨으면_그_고침을_버리지_않고_충돌로_둔다() {
    let base = hwp(&["가", "나"]);
    let head = hwp(&["가", "나 고침"]);
    let mine = edited(&base, |doc| {
        let shape = &mut doc.doc_info.char_shapes[0];
        shape.bold = !shape.bold;
        shape.base_size += 1000;
        shape.raw_data = None;
    });
    assert!(conflict(Hwp.merge(Some(&base), &head, &mine)));
}

#[test]
fn 머리가_문단_밖을_바꾸고_내것이_문단만_고쳤으면_합친다() {
    let base = hwp(&["가", "나"]);
    let head = page_start_moved(&hwp(&["가 고침", "나"]));
    let mine = hwp(&["가", "나 고침"]);
    let merged = Hwp.merge(Some(&base), &head, &mine).expect("합친다");
    assert_eq!(
        texts(&merged),
        vec!["가 고침".to_owned(), "나 고침".to_owned()]
    );
    let doc = rhwp::parse_document(&merged).expect("읽기");
    let head_doc = rhwp::parse_document(&head).expect("읽기");
    assert_eq!(
        doc.doc_properties.page_start_num,
        head_doc.doc_properties.page_start_num
    );
}

/// 쪽 번호의 시작을 옮긴다. 문단 밖의 고침이다.
fn page_start_moved(bytes: &[u8]) -> Vec<u8> {
    edited(bytes, |doc| {
        doc.doc_properties.page_start_num += 1;
        doc.doc_properties.raw_data = None;
    })
}

#[test]
fn 내것이_구역의_첫_문단을_고쳐도_구역_정의가_같으면_합친다() {
    assert_eq!(
        merge(&["가", "나"], &["가", "나 고침"], &["가 고침", "나"]),
        Ok(vec!["가 고침".into(), "나 고침".into()])
    );
}

#[test]
fn 내것이_구역의_첫_문단을_고치고_머리가_문단_밖을_바꿨으면_충돌이다() {
    let base = hwp(&["가", "나"]);
    let head = page_start_moved(&hwp(&["가", "나 고침"]));
    let mine = hwp(&["가 고침", "나"]);
    assert!(conflict(Hwp.merge(Some(&base), &head, &mine)));
}

/// 문단 `count` 개짜리 문서. 빈 문서의 첫 문단을 본떠 글만 바꾼다.
fn many(prefix: &str, count: usize) -> Vec<u8> {
    edited(&hwp(&["0"]), |doc| {
        let first = doc.sections[0].paragraphs[0].clone();
        let mut paragraphs = vec![first.clone()];
        for n in 1..count {
            let mut paragraph = first.clone();
            paragraph.controls.clear();
            paragraph.ctrl_data_records.clear();
            paragraph.text = format!("{prefix}{n}");
            paragraph.char_count = paragraph.text.chars().count() as u32 + 1;
            paragraph.char_offsets = (0..paragraph.text.chars().count() as u32).collect();
            paragraphs.push(paragraph);
        }
        doc.sections[0].paragraphs = paragraphs;
    })
}

#[test]
fn 문단이_너무_많이_바뀐_문서는_메모리를_쓰기_전에_충돌로_둔다() {
    let base = many("b", 1600);
    let mine = many("m", 1600);
    let started = std::time::Instant::now();
    assert!(conflict(Hwp.merge(Some(&base), &base, &mine)));
    assert!(started.elapsed() < std::time::Duration::from_secs(20));
}

mod changes {
    use super::hwp;
    use higgs_formats::{FormatDiff, Unit};
    use higgs_hwp::Hwp;

    fn paragraph(
        before_index: Option<usize>,
        after_index: Option<usize>,
        before: Option<&str>,
        after: Option<&str>,
    ) -> Unit {
        Unit::Paragraph {
            before_index,
            after_index,
            before: before.map(Into::into),
            after: after.map(Into::into),
        }
    }

    #[test]
    fn 고치고_더한_문단이_자리와_글로_나온다() {
        let units = Hwp
            .diff(
                Some(&hwp(&["가", "나", "다"])),
                Some(&hwp(&["가", "나 고침", "라", "다"])),
            )
            .expect("한글 문서");
        assert_eq!(
            units,
            vec![
                paragraph(Some(1), Some(1), Some("나"), Some("나 고침")),
                paragraph(None, Some(2), None, Some("라")),
            ]
        );
    }

    #[test]
    fn 같은_문서는_변경_사항이_없고_지운_문서는_모든_문단이_지운_것으로_나온다() {
        let doc = hwp(&["가", "나"]);
        assert_eq!(Hwp.diff(Some(&doc), Some(&doc)), Ok(vec![]));
        assert_eq!(
            Hwp.diff(Some(&doc), None),
            Ok(vec![
                paragraph(Some(0), None, Some("가"), None),
                paragraph(Some(1), None, Some("나"), None),
            ])
        );
    }

    #[test]
    fn 한글_문서가_아니면_문단으로_견주지_않는다() {
        assert!(Hwp.diff(Some(b"plain"), Some(b"text")).is_err());
    }
}

#[test]
fn 의견의_앵커는_문단_지문으로_새_판에서_다시_찾고_글이_바뀐_문단은_찾지_못한다() {
    use higgs_formats::anchor::{FormatUnits, UnitAt};
    let before = Hwp.read(&hwp(&["첫 문단", "둘째 문단"])).expect("읽기");
    let anchor = before
        .anchor(&UnitAt::Paragraph { index: 1 })
        .expect("둘째 문단");
    let after = Hwp
        .read(&hwp(&["머리 문단", "첫 문단", "둘째 문단"]))
        .expect("읽기");
    let found = after.relocate(&anchor, &before).expect("다시 찾는다");
    assert_eq!(after.content(&found).as_deref(), Some("둘째 문단"));
    let changed = Hwp
        .read(&hwp(&["첫 문단", "둘째 문단 고침"]))
        .expect("읽기");
    assert_eq!(changed.relocate(&anchor, &before), None);
}

#[test]
fn 문단의_글을_바꾸면_그_문단만_새_글이고_다른_문단은_그대로이며_줄바꿈과_지난_앵커는_받지_않는다()
{
    use higgs_formats::anchor::{FormatUnits, UnitAt};
    for hwpx in [false, true] {
        let bytes = document(&["첫 문단", "둘째 문단", "셋째"], hwpx);
        let anchor = Hwp
            .read(&bytes)
            .expect("읽기")
            .anchor(&UnitAt::Paragraph { index: 1 })
            .expect("둘째 문단");
        let changed = Hwp
            .replace(&bytes, &anchor, "둘째 문단 고침")
            .expect("바꾸기");
        assert_eq!(texts(&changed), vec!["첫 문단", "둘째 문단 고침", "셋째"]);
        assert!(Hwp.replace(&bytes, &anchor, "줄\n바꿈").is_err());
        // 지난 판의 앵커(지문이 다른 문단)로는 바꾸지 않는다.
        assert!(Hwp.replace(&changed, &anchor, "다시").is_err());
    }
}

#[test]
fn 같은_문단을_다르게_고치면_문단_충돌이고_원본_제안_둘_다를_고르며_직접_쓰기는_없다() {
    use higgs_formats::resolve::{Answer, ConflictUnit, FormatResolve, Pick, Resolution};
    let (base, head, mine) = (
        hwp(&["첫", "둘"]),
        hwp(&["첫", "둘 원본"]),
        hwp(&["첫", "둘 제안"]),
    );
    let Resolution::Open(conflicts) = Hwp.resolve(Some(&base), &head, &mine, &[]).expect("읽기")
    else {
        panic!("충돌이 남는다");
    };
    let unit = ConflictUnit::Paragraphs { index: 1 };
    assert_eq!(conflicts[0].unit, unit);
    assert_eq!(conflicts[0].current.as_deref(), Some("둘 원본"));
    assert_eq!(conflicts[0].proposed.as_deref(), Some("둘 제안"));
    assert!(!conflicts[0].choices.contains(&Pick::Custom));
    let pick = |pick| {
        let answers = [Answer {
            unit: unit.clone(),
            pick,
            text: None,
        }];
        match Hwp
            .resolve(Some(&base), &head, &mine, &answers)
            .unwrap_or_else(|error| panic!("{pick:?}: {error:?}"))
        {
            Resolution::Merged(bytes) => texts(&bytes),
            Resolution::Open(open) => panic!("모두 답했다: {open:?}"),
        }
    };
    assert_eq!(pick(Pick::Current), vec!["첫", "둘 원본"]);
    assert_eq!(pick(Pick::Proposed), vec!["첫", "둘 제안"]);
    assert_eq!(pick(Pick::Both), vec!["첫", "둘 원본", "둘 제안"]);
}
