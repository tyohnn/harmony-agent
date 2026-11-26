//! 의견의 판정: 누가 의견을 보고 남기고 해결하고, 수정 제안을 받아들일 수 있는가.
//!
//! - 의견은 바꾼 파일의 단위(칸 · 줄 · 문단)나 파일 하나, 또는 제안 전체에 단다. 토큰은 경로 안 파일에 단 의견만 보고, 제안 전체에 단 의견은
//!   제안이 바꾼 파일을 하나라도 보면 본다(제안 하나를 보는 것과 같다).
//! - 닫힌 제안의 의견은 읽기만 한다. 본문의 크기와 제안 하나의 의견 수에는 한도가 있다.
//! - ⚠ 의견의 본문은 에이전트에게 믿을 수 없는 입력이다. 판정은 본문을 보지 않는다.

use crate::path::DrivePath;
use crate::proposal::{Caller, Refusal, Stage, sees_change};
use crate::scope::{DriveId, Scope};

/// 의견 본문의 가장 큰 크기(UTF-8 바이트).
pub const MAX_BODY_BYTES: usize = 8 * 1024;

/// 제안 하나에 남길 수 있는 의견의 가장 많은 수(해결한 의견과 지난 자리의 의견도 센다).
pub const MAX_COMMENTS: usize = 1000;

/// 의견을 남겨도 되는가. 닫힌 제안이면 `closed`, 본문과 수정 제안의 글을 합쳐 한도보다 길면 `too_long`, 의견이 한도만큼 있으면
/// `comment_limit` 이다. 수정 제안도 저장하는 글이라 함께 센다.
pub fn judge_comment(
    stage: Stage,
    body: &str,
    suggestion: Option<&str>,
    existing: usize,
) -> Result<(), Refusal> {
    if stage == Stage::Closed {
        Err(Refusal::Closed)
    } else if body.len() + suggestion.map_or(0, str::len) > MAX_BODY_BYTES {
        Err(Refusal::TooLong)
    } else if existing >= MAX_COMMENTS {
        Err(Refusal::CommentLimit)
    } else {
        Ok(())
    }
}

/// 토큰이 의견을 보는가. 파일에 단 의견은 그 파일이 경로 안일 때, 제안 전체에 단 의견은 바꾼 파일(`touched`)을 하나라도 볼 때 본다.
pub fn sees_comment(
    scope: &Scope,
    drive: &DriveId,
    path: Option<&DrivePath>,
    touched: &[DrivePath],
) -> bool {
    match path {
        Some(path) => sees_change(scope, drive, path),
        None => touched.iter().any(|path| sees_change(scope, drive, path)),
    }
}

/// 의견을 해결로 둘 수 있는가. 서비스 키, 의견을 쓴 이, 제안을 쓴 이(고쳐야 할 이)가 한다. 닫힌 제안의 의견은 바꾸지 못한다.
pub fn may_resolve(
    stage: Stage,
    caller: &Caller,
    comment_author: &str,
    proposal_authors: &[String],
) -> Result<(), Refusal> {
    if stage == Stage::Closed {
        return Err(Refusal::Closed);
    }
    match caller {
        Caller::Host { .. } => Ok(()),
        Caller::Agent { actor } if actor == comment_author || proposal_authors.contains(actor) => {
            Ok(())
        }
        Caller::Agent { .. } => Err(Refusal::NotAuthor),
    }
}

/// 수정 제안을 새 버전으로 받아들일 수 있는가. 새 버전을 낼 수 있는 이(서비스 키, 제안을 쓴 이, 그 제안을 이어 쓰는 세션)만 한다.
/// `continues` 는 토큰이 이 제안을 이어 쓰는 세션의 토큰인가다. 경로에 쓸 수 있는지는 부르는 쪽이 `judge_review` 로 본다.
pub fn may_apply_suggestion(
    stage: Stage,
    caller: &Caller,
    proposal_authors: &[String],
    continues: bool,
) -> Result<(), Refusal> {
    if stage == Stage::Closed {
        return Err(Refusal::Closed);
    }
    match caller {
        Caller::Host { .. } => Ok(()),
        Caller::Agent { actor } if continues || proposal_authors.contains(actor) => Ok(()),
        Caller::Agent { .. } => Err(Refusal::NotAuthor),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commit::CommitId;
    use crate::hash::ContentHash;
    use crate::scope::Access;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    fn scope(paths: &[&str]) -> Scope {
        Scope {
            drive: DriveId("d".into()),
            base: CommitId(ContentHash::of(b"base")),
            paths: paths.iter().map(|raw| p(raw)).collect(),
            access: Access::Read,
        }
    }

    fn agent(name: &str) -> Caller {
        Caller::Agent { actor: name.into() }
    }

    #[test]
    fn 본문은_8kb_까지_받고_넘으면_too_long_이다() {
        assert_eq!(
            judge_comment(Stage::Open, &"가".repeat(MAX_BODY_BYTES / 3), None, 0),
            Ok(())
        );
        assert_eq!(
            judge_comment(Stage::Open, &"a".repeat(MAX_BODY_BYTES), None, 0),
            Ok(())
        );
        assert_eq!(
            judge_comment(Stage::Open, &"a".repeat(MAX_BODY_BYTES + 1), None, 0),
            Err(Refusal::TooLong)
        );
    }

    #[test]
    fn 수정_제안의_글도_본문과_합쳐_8kb_까지이고_넘으면_too_long_이다() {
        let half = "a".repeat(MAX_BODY_BYTES / 2);
        assert_eq!(judge_comment(Stage::Open, &half, Some(&half), 0), Ok(()));
        assert_eq!(
            judge_comment(Stage::Open, "x", Some(&"a".repeat(MAX_BODY_BYTES)), 0),
            Err(Refusal::TooLong)
        );
    }

    #[test]
    fn 제안_하나의_의견은_1000_개까지이고_닫힌_제안에는_남기지_못한다() {
        assert_eq!(
            judge_comment(Stage::ReviseAsked, "x", None, MAX_COMMENTS - 1),
            Ok(())
        );
        assert_eq!(
            judge_comment(Stage::Open, "x", None, MAX_COMMENTS),
            Err(Refusal::CommentLimit)
        );
        assert_eq!(
            judge_comment(Stage::Closed, "x", None, 0),
            Err(Refusal::Closed)
        );
    }

    #[test]
    fn 토큰은_경로_안_파일의_의견과_바꾼_파일을_하나라도_보는_제안의_전체_의견만_본다() {
        let drive = DriveId("d".into());
        let touched = [p("/reports/a.csv"), p("/notes/b.md")];
        let token = scope(&["/reports"]);
        assert!(sees_comment(
            &token,
            &drive,
            Some(&p("/reports/a.csv")),
            &touched
        ));
        assert!(!sees_comment(
            &token,
            &drive,
            Some(&p("/notes/b.md")),
            &touched
        ));
        assert!(sees_comment(&token, &drive, None, &touched));
        assert!(!sees_comment(&scope(&["/other"]), &drive, None, &touched));
        assert!(!sees_comment(&token, &DriveId("x".into()), None, &touched));
    }

    #[test]
    fn 의견은_서비스_키와_의견을_쓴_이와_제안을_쓴_이가_해결하고_다른_이는_하지_못한다() {
        let authors = vec!["agent:writer".to_owned()];
        let host = Caller::Host { by: "kim".into() };
        assert_eq!(may_resolve(Stage::Open, &host, "agent:r", &authors), Ok(()));
        assert_eq!(
            may_resolve(Stage::Open, &agent("agent:r"), "agent:r", &authors),
            Ok(())
        );
        assert_eq!(
            may_resolve(Stage::Open, &agent("agent:writer"), "agent:r", &authors),
            Ok(())
        );
        assert_eq!(
            may_resolve(Stage::Open, &agent("agent:x"), "agent:r", &authors),
            Err(Refusal::NotAuthor)
        );
        assert_eq!(
            may_resolve(Stage::Closed, &host, "agent:r", &authors),
            Err(Refusal::Closed)
        );
    }

    #[test]
    fn 수정_제안은_새_버전을_낼_수_있는_이만_받아들인다() {
        let authors = vec!["agent:writer".to_owned()];
        assert_eq!(
            may_apply_suggestion(Stage::Open, &agent("agent:writer"), &authors, false),
            Ok(())
        );
        assert_eq!(
            may_apply_suggestion(Stage::Open, &agent("agent:other"), &authors, true),
            Ok(())
        );
        assert_eq!(
            may_apply_suggestion(Stage::Open, &agent("agent:r"), &authors, false),
            Err(Refusal::NotAuthor)
        );
        assert_eq!(
            may_apply_suggestion(
                Stage::Open,
                &Caller::Host { by: "kim".into() },
                &authors,
                false
            ),
            Ok(())
        );
        assert_eq!(
            may_apply_suggestion(Stage::Closed, &agent("agent:writer"), &authors, false),
            Err(Refusal::Closed)
        );
    }
}
