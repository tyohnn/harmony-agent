//! 제안의 판정: 드라이브 규칙이 무엇을 제안으로 만들고, 누가 제안을 반영 · 반려 · 수정 요청할 수 있는가.
//!
//! ⚠ **규칙이 정하고, 누가 세션을 열었는지는 따지지 않는다.** commit 이 제안이 되는지는 드라이브 규칙과 그 commit 이 건드린 경로로만
//! 정하고, 반영할 수 있는지는 규칙과 제안의 사실(버전 · 쓴 이 · 승인 · 사람 확인)과 부른 이로만 정한다. 토큰이 「나는 제안하지 않겠다」거나
//! 「나는 검토자다」라고 고를 칸은 없다(`docs/decisions/2026-11-25-제안은-드라이브-규칙이-정한다.md`).

use serde::{Deserialize, Serialize};

use crate::path::DrivePath;
use crate::scope::{DenyReason, DriveId, Operation, Request, Scope, Verdict, judge};

/// 무엇을 제안으로 만드는가.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProposalMode {
    /// 쓰기 토큰의 commit 은 모두 제안이 된다.
    All,
    /// 보호 경로를 건드린 commit 만 제안이 된다. 규칙을 정하지 않은 드라이브의 동작이다.
    #[default]
    Protected,
    /// 제안을 만들지 않는다. 보호 경로를 건드린 commit 도 main 에 바로 들어간다.
    None,
}

/// 드라이브 규칙. host 가 서비스 키로 정한다. 정하지 않은 드라이브는 `Rules::default()` 이고, 그것은 규칙이 생기기 전의 동작과 같다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "RawRules")]
pub struct Rules {
    pub proposals: ProposalMode,
    /// 반영에 드는 서로 다른 쓴 이의 승인 수. 1 이상이다.
    pub required_approvals: u32,
    /// 버전이 이보다 많아지면 사람 확인이 필요해진다. 없으면 서버의 기본값이다.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_versions: Option<u32>,
    /// 에이전트(토큰)가 반영 · 반려할 수 있는가. 아니면 서비스 키만 반영 · 반려한다(에이전트는 수정 요청과 사람에게 넘기기만 한다).
    ///
    /// ⚠ 기본은 `false` 다. 규칙이 생기기 전에는 서비스 키만 승인 · 거절했으므로, 규칙을 정하지 않은 드라이브에서 토큰이 보호 경로의 제안을
    /// 반영하게 되면 v1 의 판정이 느슨해진다(`docs/decisions/2026-11-25-v1-하위-호환-약속.md`).
    pub agents_may_apply: bool,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            proposals: ProposalMode::Protected,
            required_approvals: 1,
            max_versions: None,
            agents_may_apply: false,
        }
    }
}

/// JSON 에서 읽는 규칙. 빠진 칸은 기본값이다.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawRules {
    #[serde(default)]
    proposals: ProposalMode,
    #[serde(default = "one")]
    required_approvals: u32,
    #[serde(default)]
    max_versions: Option<u32>,
    #[serde(default)]
    agents_may_apply: bool,
}

fn one() -> u32 {
    1
}

impl TryFrom<RawRules> for Rules {
    type Error = String;

    fn try_from(raw: RawRules) -> Result<Self, Self::Error> {
        if raw.required_approvals == 0 {
            return Err("required_approvals 는 1 이상이어야 합니다".into());
        }
        if raw.max_versions == Some(0) {
            return Err("max_versions 는 1 이상이어야 합니다".into());
        }
        Ok(Self {
            proposals: raw.proposals,
            required_approvals: raw.required_approvals,
            max_versions: raw.max_versions,
            agents_may_apply: raw.agents_may_apply,
        })
    }
}

impl Rules {
    /// commit 이 제안이 되는가. `touched_protected` 는 그 commit 이 보호 경로를 건드렸는가다.
    pub fn makes_proposal(&self, touched_protected: bool) -> bool {
        match self.proposals {
            ProposalMode::All => true,
            ProposalMode::Protected => touched_protected,
            ProposalMode::None => false,
        }
    }

    /// 버전이 `versions` 개인 제안에 사람 확인이 필요한가. 규칙에 없으면 `default_max` 를 쓴다.
    pub fn too_many_versions(&self, versions: u32, default_max: u32) -> bool {
        versions > self.max_versions.unwrap_or(default_max)
    }

    /// 지금 규칙으로 보아 버전이 `versions` 개인 제안에 사람 확인이 필요한가. 규칙의 수를 나중에 낮춰도 맞게 답한다.
    ///
    /// `handed_back` 은 사람이 사람 확인을 풀어 에이전트에게 돌려준 버전이다. 사람이 본 버전까지는 다시 묻지 않고, 그 뒤 버전이 수를 넘으면 다시 묻는다.
    pub fn needs_human_for(
        &self,
        versions: u32,
        default_max: u32,
        handed_back: Option<u32>,
    ) -> bool {
        self.too_many_versions(versions, default_max)
            && handed_back.is_none_or(|seen| versions > seen)
    }
}

/// 제안을 다루는 이.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Caller {
    /// 서비스 키로 부른 host. 사람을 대신한다. `by` 는 host 가 적은 사람의 이름이다.
    Host { by: String },
    /// 토큰으로 부른 에이전트. `actor` 는 토큰의 쓴 이다.
    Agent { actor: String },
}

/// 제안에 하려는 일.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Decision {
    /// 수정 요청.
    Revise,
    /// 승인. 본 버전을 함께 낸다. 서비스 키는 버전 없이도 승인할 수 있다(v1 의 승인).
    Approve { version: Option<u32> },
    /// 반려.
    Reject,
    /// 사람에게 넘긴다.
    Escalate,
    /// 쓴 이가 제 제안을 거둔다. 반려와 같이 닫지만 규칙과 사람 확인과 관계없이 쓴 이만 한다.
    Withdraw,
    /// 사람이 사람 확인을 풀어 에이전트에게 돌려준다. 서비스 키만 한다.
    HandBack,
    /// 충돌 사항을 고른다. 본 버전을 함께 낼 수 있고, 주면 지금 버전이어야 한다. 반영할 수 있는 이만 하고, 고르기는 승인이 아니다.
    Choose { version: Option<u32> },
}

/// 버전 하나의 쓴 이에 관한 사실.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VersionAuthorship {
    /// 버전의 commit 을 쓴 이(`Author::actor`).
    pub actor: String,
    /// 이 버전이 받아들인 수정 제안을 남긴 이. 그 글은 그 이가 썼다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suggested_by: Option<String>,
    /// 충돌 사항에서 원본 · 제안 · 둘 다만 골라 만든 버전이다(글을 새로 쓰지 않았다).
    #[serde(default)]
    pub picked: bool,
}

/// 제안을 쓴 이들(`Facts::authors`): 어느 버전에든 글을 쓴 이. 겹치지 않게 처음 나온 차례로.
///
/// ⚠ 수정 제안을 남긴 이는 그 제안으로 만든 버전의 쓴 이다. 남긴 이가 받아들인 버전을 승인하면 제 글을 제가 반영하게 된다.
/// 고르기만 한 버전의 commit 을 쓴 이는 세지 않는다(원본과 제안의 글을 골랐을 뿐이다).
pub fn authors(versions: &[VersionAuthorship]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for version in versions {
        let wrote = (!version.picked).then_some(&version.actor);
        for actor in wrote.into_iter().chain(version.suggested_by.as_ref()) {
            if !out.contains(actor) {
                out.push(actor.clone());
            }
        }
    }
    out
}

/// 제안이 어느 단계인가.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Open,
    ReviseAsked,
    /// 합치는 중 · 반영함 · 반려함. 더 다루지 않는다.
    Closed,
}

/// 판정에 드는 제안의 사실.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Facts {
    pub stage: Stage,
    /// 지금 버전(1부터).
    pub version: u32,
    /// 모든 버전의 쓴 이(`Author::actor`).
    pub authors: Vec<String>,
    /// 지금 버전에 모인 승인의 쓴 이.
    pub approvals: Vec<String>,
    pub needs_human: bool,
}

/// 허락한 일이 낳는 것.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Effect {
    Revise,
    Escalate,
    Reject,
    /// 쓴 이가 제 제안을 거뒀다. 반려로 닫는다.
    Withdraw,
    /// 사람 확인을 풀었다.
    HandBack,
    /// 충돌 사항을 골라 새 버전을 낸다. 승인은 세지 않는다.
    Choose,
    /// 승인. `counted` 는 새 승인으로 셌는가(같은 쓴 이의 두 번째 승인은 세지 않는다), `apply` 는 이제 반영하는가다.
    Approve {
        counted: bool,
        apply: bool,
    },
}

/// 거절한 까닭.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Refusal {
    /// 이미 반영했거나 반려했거나 합치는 중이다.
    Closed,
    /// 에이전트의 승인에 본 버전이 없다.
    VersionRequired,
    /// 본 버전이 지금 버전이 아니다.
    StaleVersion,
    /// 제안의 어느 버전을 쓴 이가 제 제안을 승인하거나 수정 요청했다.
    OwnProposal,
    /// 제안의 쓴 이가 아니라 제안을 거두지 못한다.
    NotAuthor,
    /// 사람 확인이 필요한 제안이라 에이전트가 반영 · 반려하지 못한다.
    NeedsHuman,
    /// 규칙이 에이전트의 반영 · 반려를 허락하지 않는다.
    HumanOnly,
    /// 지금 버전에 수정 요청이 있어 에이전트가 승인하지 못한다. 새 버전을 기다린다.
    ReviseAsked,
    /// 의견의 본문이 한도(`comment::MAX_BODY_BYTES`)보다 길다.
    TooLong,
    /// 제안 하나의 의견이 한도(`comment::MAX_COMMENTS`)만큼 있다.
    CommentLimit,
    /// 의견이 가리킨 단위가 지금 버전에 없다(지난 자리). 수정 제안을 받아들이지 못한다.
    Outdated,
}

/// 제안에 그 일을 해도 되는가. 거절 까닭은 단계 → 버전 → 쓴 이 → 사람 확인 → 규칙 → 수정 요청 차례로 처음 걸린 하나다.
///
/// - 수정 요청은 쓴 이가 하지 못한다(`own_proposal`). 쓴 이가 제 제안을 수정 요청해 다른 이의 승인을 막지 못하게 한다.
/// - 쓴 이(에이전트)의 반려와 거두기는 규칙과 사람 확인과 관계없이 거두기다. 닫는 쪽이라 늘 안전하다.
pub fn decide(
    rules: &Rules,
    facts: &Facts,
    caller: &Caller,
    decision: &Decision,
) -> Result<Effect, Refusal> {
    if facts.stage == Stage::Closed {
        return Err(Refusal::Closed);
    }
    let agent = match caller {
        Caller::Host { .. } => None,
        Caller::Agent { actor } => Some(actor),
    };
    let author = agent.is_some_and(|actor| facts.authors.contains(actor));
    match decision {
        Decision::Revise if author => Err(Refusal::OwnProposal),
        Decision::Revise => Ok(Effect::Revise),
        Decision::Escalate => Ok(Effect::Escalate),
        Decision::HandBack if agent.is_some() => Err(Refusal::HumanOnly),
        Decision::HandBack => Ok(Effect::HandBack),
        Decision::Withdraw if author => Ok(Effect::Withdraw),
        Decision::Withdraw => Err(Refusal::NotAuthor),
        Decision::Reject if author => Ok(Effect::Withdraw),
        Decision::Reject => match agent {
            Some(_) if facts.needs_human => Err(Refusal::NeedsHuman),
            Some(_) if !rules.agents_may_apply => Err(Refusal::HumanOnly),
            _ => Ok(Effect::Reject),
        },
        Decision::Choose { version } => {
            if version.is_some_and(|seen| seen != facts.version) {
                return Err(Refusal::StaleVersion);
            }
            // 고르기는 반영할 수 있는 이만 한다(승인과 같은 문). 수정 요청을 받은 버전도 고른다(새 버전이 된다).
            match agent {
                None => Ok(Effect::Choose),
                Some(actor) if facts.authors.contains(actor) => Err(Refusal::OwnProposal),
                Some(_) if facts.needs_human => Err(Refusal::NeedsHuman),
                Some(_) if !rules.agents_may_apply => Err(Refusal::HumanOnly),
                Some(_) => Ok(Effect::Choose),
            }
        }
        Decision::Approve { version } => {
            match (version, agent) {
                (Some(seen), _) if *seen != facts.version => return Err(Refusal::StaleVersion),
                (None, Some(_)) => return Err(Refusal::VersionRequired),
                _ => {}
            }
            let Some(actor) = agent else {
                // 서비스 키의 승인은 사람의 결정이라 승인 수를 채운다.
                return Ok(Effect::Approve {
                    counted: true,
                    apply: true,
                });
            };
            if facts.authors.contains(actor) {
                return Err(Refusal::OwnProposal);
            }
            if facts.needs_human {
                return Err(Refusal::NeedsHuman);
            }
            if !rules.agents_may_apply {
                return Err(Refusal::HumanOnly);
            }
            if facts.stage == Stage::ReviseAsked {
                return Err(Refusal::ReviseAsked);
            }
            let counted = !facts.approvals.contains(actor);
            let total = facts.approvals.len() + usize::from(counted);
            Ok(Effect::Approve {
                counted,
                apply: total >= rules.required_approvals as usize,
            })
        }
    }
}

/// 토큰이 제안이 바꾼 파일 가운데 어디까지 닿아야 그 일을 하는가.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Reach {
    /// 하나라도 보면 된다. 읽기 토큰도 된다(사람에게 넘기기: 막는 쪽이라 안전하다).
    SeesAny,
    /// 쓰기 토큰이고 하나라도 보면 된다(수정 요청, 쓴 이의 거두기).
    WritesAny,
    /// 쓰기 토큰이고 모두 경로 안이어야 한다(승인, 쓴 이가 아닌 이의 반려).
    WritesAll,
}

/// 그 일에 토큰이 어디까지 닿아야 하는가. 쓴 이의 반려는 거두기라 하나만 보면 된다.
pub fn reach(decision: &Decision, facts: &Facts, caller: &Caller) -> Reach {
    let author = matches!(caller, Caller::Agent { actor } if facts.authors.contains(actor));
    match decision {
        Decision::Escalate => Reach::SeesAny,
        Decision::Revise | Decision::Withdraw => Reach::WritesAny,
        Decision::Reject if author => Reach::WritesAny,
        Decision::Reject
        | Decision::Approve { .. }
        | Decision::HandBack
        | Decision::Choose { .. } => Reach::WritesAll,
    }
}

/// 토큰으로 제안을 다뤄도(수정 요청 · 승인 · 반려 · 사람에게 넘기기 · 거두기) 되는가.
///
/// 그 드라이브의 토큰이어야 하고, 제안이 바꾼 파일(`touched`, 모든 버전)에 `reach` 만큼 닿아야 한다. 제안을 다루는 일은 토큰의 base 를
/// 읽거나 쓰는 일이 아니므로 commit 은 보지 않는다. 거절 까닭은 `judge` 와 같은 차례(드라이브 → 경로 → 쓰기 권한)다.
pub fn judge_review(
    scope: &Scope,
    drive: &DriveId,
    touched: &[DrivePath],
    reach: Reach,
) -> Verdict {
    let deny = |reason| Verdict::Deny { reason };
    if *drive != scope.drive {
        return deny(DenyReason::OtherDrive);
    }
    let read_write = scope.access == crate::scope::Access::ReadWrite;
    match reach {
        Reach::WritesAll => {
            let write = |path: &DrivePath| Request {
                drive: drive.clone(),
                commit: scope.base,
                path: path.clone(),
                operation: Operation::Write,
            };
            let first = touched
                .iter()
                .map(|path| judge(scope, &write(path)))
                .find(|verdict| *verdict != Verdict::Allow);
            match first {
                Some(denied) => denied,
                // 바꾼 파일이 없어도 읽기 토큰은 제안을 다루지 못한다.
                None if !read_write => deny(DenyReason::ReadOnly),
                None => Verdict::Allow,
            }
        }
        Reach::SeesAny | Reach::WritesAny => {
            if !touched.iter().any(|path| sees_change(scope, drive, path)) {
                deny(DenyReason::OutsidePaths)
            } else if reach == Reach::WritesAny && !read_write {
                deny(DenyReason::ReadOnly)
            } else {
                Verdict::Allow
            }
        }
    }
}

/// 토큰이 제안의 변경 사항에서 이 파일을 볼 수 있는가. 그 드라이브의 토큰이고 경로가 토큰의 경로 안이면 본다(읽기 토큰도 본다).
///
/// ⚠ 제안의 버전은 main 에서 닿지 않는 commit 이라 토큰의 base 가 아니다. 그래서 commit 은 보지 않고 드라이브와 경로만 본다.
/// 어느 commit 을 견줄지는 부르는 쪽이 그 제안의 버전에서만 고른다.
pub fn sees_change(scope: &Scope, drive: &DriveId, path: &DrivePath) -> bool {
    judge(
        scope,
        &Request {
            drive: drive.clone(),
            commit: scope.base,
            path: path.clone(),
            operation: Operation::Read,
        },
    ) == Verdict::Allow
}

/// 토큰이 제안이 바꾼 파일(`touched`)을 모두 볼 수 있는가. 수정 요청의 메모와 사람에게 넘긴 까닭처럼 어느 파일을 두고 쓴 글인지 모르는
/// 것은 이런 토큰에게만 보인다. 바꾼 파일이 없으면 드라이브만 본다.
pub fn sees_all_changes(scope: &Scope, drive: &DriveId, touched: &[DrivePath]) -> bool {
    *drive == scope.drive && touched.iter().all(|path| sees_change(scope, drive, path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commit::CommitId;
    use crate::hash::ContentHash;
    use crate::scope::Access;

    /// 에이전트도 반영하는 규칙.
    fn rules() -> Rules {
        Rules {
            agents_may_apply: true,
            ..Rules::default()
        }
    }

    fn facts() -> Facts {
        Facts {
            stage: Stage::Open,
            version: 2,
            authors: vec!["agent:writer".into()],
            approvals: vec![],
            needs_human: false,
        }
    }

    fn agent(name: &str) -> Caller {
        Caller::Agent { actor: name.into() }
    }

    fn host() -> Caller {
        Caller::Host {
            by: "person:kim".into(),
        }
    }

    fn approve(version: u32) -> Decision {
        Decision::Approve {
            version: Some(version),
        }
    }

    #[test]
    fn 규칙을_정하지_않은_드라이브는_보호_경로를_건드린_commit_만_제안이_된다() {
        assert!(rules().makes_proposal(true));
        assert!(!rules().makes_proposal(false));
    }

    #[test]
    fn 규칙이_모든_변경을_제안으로_하면_보호_경로가_아니어도_제안이_된다() {
        let all = Rules {
            proposals: ProposalMode::All,
            ..rules()
        };
        assert!(all.makes_proposal(false));
        let none = Rules {
            proposals: ProposalMode::None,
            ..rules()
        };
        assert!(!none.makes_proposal(true));
    }

    #[test]
    fn 규칙의_빈_칸은_기본값이고_승인_수와_버전_수는_1_이상이어야_한다() {
        let parsed: Rules = serde_json::from_str("{}").expect("빈 규칙");
        assert_eq!(parsed, Rules::default());
        assert!(!parsed.agents_may_apply);
        let all: Rules =
            serde_json::from_str(r#"{"proposals":"all","required_approvals":2}"#).expect("규칙");
        assert_eq!(all.required_approvals, 2);
        for bad in [
            r#"{"required_approvals":0}"#,
            r#"{"max_versions":0}"#,
            r#"{"proposal":"all"}"#,
        ] {
            assert!(serde_json::from_str::<Rules>(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn 버전이_정한_수를_넘으면_사람_확인이_필요하고_정한_수까지는_아니다() {
        assert!(!rules().too_many_versions(5, 5));
        assert!(rules().too_many_versions(6, 5));
        let three = Rules {
            max_versions: Some(3),
            ..rules()
        };
        assert!(three.too_many_versions(4, 5));
    }

    #[test]
    fn 사람이_돌려준_버전까지는_다시_사람_확인이_필요하지_않고_그_뒤_버전이_정한_수를_넘으면_다시_필요하다()
     {
        let two = Rules {
            max_versions: Some(2),
            ..rules()
        };
        assert!(!two.needs_human_for(2, 5, None));
        assert!(two.needs_human_for(3, 5, None));
        assert!(!two.needs_human_for(3, 5, Some(3)));
        assert!(two.needs_human_for(4, 5, Some(3)));
    }

    #[test]
    fn 사람_확인은_서비스_키만_풀고_에이전트는_풀지_못한다() {
        let escalated = Facts {
            needs_human: true,
            ..facts()
        };
        assert_eq!(
            decide(&rules(), &escalated, &host(), &Decision::HandBack),
            Ok(Effect::HandBack)
        );
        assert_eq!(
            decide(&rules(), &escalated, &agent("agent:r"), &Decision::HandBack),
            Err(Refusal::HumanOnly)
        );
    }

    #[test]
    fn 충돌_사항은_반영할_수_있는_이만_고르고_고르기는_승인이_아니다() {
        let choose = Decision::Choose { version: Some(2) };
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:r"), &choose),
            Ok(Effect::Choose)
        );
        assert_eq!(
            decide(&rules(), &facts(), &host(), &choose),
            Ok(Effect::Choose)
        );
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:writer"), &choose),
            Err(Refusal::OwnProposal)
        );
        assert_eq!(
            decide(&Rules::default(), &facts(), &agent("agent:r"), &choose),
            Err(Refusal::HumanOnly)
        );
        let escalated = Facts {
            needs_human: true,
            ..facts()
        };
        assert_eq!(
            decide(&rules(), &escalated, &agent("agent:r"), &choose),
            Err(Refusal::NeedsHuman)
        );
        assert_eq!(
            decide(
                &rules(),
                &facts(),
                &agent("agent:r"),
                &Decision::Choose { version: Some(1) }
            ),
            Err(Refusal::StaleVersion)
        );
        assert_eq!(
            reach(&choose, &facts(), &agent("agent:r")),
            Reach::WritesAll
        );
    }

    #[test]
    fn 수정_요청을_받은_버전의_충돌_사항도_고른다() {
        let asked = Facts {
            stage: Stage::ReviseAsked,
            ..facts()
        };
        assert_eq!(
            decide(
                &rules(),
                &asked,
                &agent("agent:r"),
                &Decision::Choose { version: None }
            ),
            Ok(Effect::Choose)
        );
    }

    #[test]
    fn 수정_제안을_남긴_이는_쓴_이이고_고르기만_한_이는_쓴_이가_아니다() {
        let version = |actor: &str, suggested_by: Option<&str>, picked| VersionAuthorship {
            actor: actor.into(),
            suggested_by: suggested_by.map(str::to_owned),
            picked,
        };
        assert_eq!(
            authors(&[
                version("agent:w", None, false),
                version("agent:w", Some("agent:r"), false),
                version("agent:c", None, true),
                version("agent:c", Some("agent:s"), true),
            ]),
            vec!["agent:w", "agent:r", "agent:s"]
        );
    }

    #[test]
    fn 제_제안은_반영하지_못한다() {
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:writer"), &approve(2)),
            Err(Refusal::OwnProposal)
        );
    }

    #[test]
    fn 반영은_본_버전이_지금_버전일_때만_된다() {
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:reviewer"), &approve(1)),
            Err(Refusal::StaleVersion)
        );
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:reviewer"), &approve(2)),
            Ok(Effect::Approve {
                counted: true,
                apply: true
            })
        );
        assert_eq!(
            decide(
                &rules(),
                &facts(),
                &agent("agent:reviewer"),
                &Decision::Approve { version: None }
            ),
            Err(Refusal::VersionRequired)
        );
    }

    #[test]
    fn 서비스_키는_버전_없이도_반영하고_버전을_주면_지금_버전이어야_한다() {
        let none = Decision::Approve { version: None };
        assert_eq!(
            decide(&rules(), &facts(), &host(), &none),
            Ok(Effect::Approve {
                counted: true,
                apply: true
            })
        );
        assert_eq!(
            decide(&rules(), &facts(), &host(), &approve(1)),
            Err(Refusal::StaleVersion)
        );
    }

    #[test]
    fn 승인이_정한_수만큼_모여야_반영된다() {
        let two = Rules {
            required_approvals: 2,
            ..rules()
        };
        assert_eq!(
            decide(&two, &facts(), &agent("agent:a"), &approve(2)),
            Ok(Effect::Approve {
                counted: true,
                apply: false
            })
        );
        let one_in = Facts {
            approvals: vec!["agent:a".into()],
            ..facts()
        };
        assert_eq!(
            decide(&two, &one_in, &agent("agent:b"), &approve(2)),
            Ok(Effect::Approve {
                counted: true,
                apply: true
            })
        );
    }

    #[test]
    fn 같은_쓴_이의_승인은_한_번만_센다() {
        let two = Rules {
            required_approvals: 2,
            ..rules()
        };
        let one_in = Facts {
            approvals: vec!["agent:a".into()],
            ..facts()
        };
        assert_eq!(
            decide(&two, &one_in, &agent("agent:a"), &approve(2)),
            Ok(Effect::Approve {
                counted: false,
                apply: false
            })
        );
    }

    #[test]
    fn 사람_확인이_필요한_제안은_에이전트가_반영하거나_반려하지_못하고_서비스_키는_한다() {
        let escalated = Facts {
            needs_human: true,
            ..facts()
        };
        assert_eq!(
            decide(&rules(), &escalated, &agent("agent:r"), &approve(2)),
            Err(Refusal::NeedsHuman)
        );
        assert_eq!(
            decide(&rules(), &escalated, &agent("agent:r"), &Decision::Reject),
            Err(Refusal::NeedsHuman)
        );
        assert!(decide(&rules(), &escalated, &host(), &approve(2)).is_ok());
        assert_eq!(
            decide(&rules(), &escalated, &agent("agent:r"), &Decision::Revise),
            Ok(Effect::Revise)
        );
    }

    #[test]
    fn 규칙을_정하지_않은_드라이브는_v1_처럼_서비스_키만_반영하고_반려한다() {
        let default = Rules::default();
        assert_eq!(
            decide(&default, &facts(), &agent("agent:r"), &approve(2)),
            Err(Refusal::HumanOnly)
        );
        assert_eq!(
            decide(&default, &facts(), &agent("agent:r"), &Decision::Reject),
            Err(Refusal::HumanOnly)
        );
        assert_eq!(
            decide(&default, &facts(), &agent("agent:r"), &Decision::Revise),
            Ok(Effect::Revise)
        );
        assert!(decide(&default, &facts(), &host(), &approve(2)).is_ok());
        assert!(decide(&default, &facts(), &host(), &Decision::Reject).is_ok());
    }

    #[test]
    fn 수정_요청을_받은_버전은_에이전트가_승인하지_못하고_서비스_키는_반영한다() {
        let asked = Facts {
            stage: Stage::ReviseAsked,
            ..facts()
        };
        assert_eq!(
            decide(&rules(), &asked, &agent("agent:r"), &approve(2)),
            Err(Refusal::ReviseAsked)
        );
        assert!(decide(&rules(), &asked, &host(), &approve(2)).is_ok());
    }

    #[test]
    fn 닫힌_제안에는_아무것도_하지_못한다() {
        let closed = Facts {
            stage: Stage::Closed,
            ..facts()
        };
        for decision in [
            Decision::Revise,
            Decision::Reject,
            Decision::Escalate,
            approve(2),
        ] {
            assert_eq!(
                decide(&rules(), &closed, &host(), &decision),
                Err(Refusal::Closed)
            );
        }
    }

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    fn scope(paths: &[&str], access: Access) -> Scope {
        Scope {
            drive: DriveId("d".into()),
            base: CommitId(ContentHash::of(b"base")),
            paths: paths.iter().map(|raw| p(raw)).collect(),
            access,
        }
    }

    #[test]
    fn 반영과_반려는_바꾼_파일이_모두_경로_안인_쓰기_토큰만_한다() {
        let drive = DriveId("d".into());
        let touched = [p("/reports/a.csv"), p("/notes/b.md")];
        assert_eq!(
            judge_review(
                &scope(&["/"], Access::ReadWrite),
                &drive,
                &touched,
                Reach::WritesAll
            ),
            Verdict::Allow
        );
        assert_eq!(
            judge_review(
                &scope(&["/reports"], Access::ReadWrite),
                &drive,
                &touched,
                Reach::WritesAll
            ),
            Verdict::Deny {
                reason: DenyReason::OutsidePaths
            }
        );
        assert_eq!(
            judge_review(
                &scope(&["/"], Access::Read),
                &drive,
                &touched,
                Reach::WritesAll
            ),
            Verdict::Deny {
                reason: DenyReason::ReadOnly
            }
        );
        assert_eq!(
            judge_review(
                &scope(&["/"], Access::ReadWrite),
                &DriveId("other".into()),
                &touched,
                Reach::WritesAll
            ),
            Verdict::Deny {
                reason: DenyReason::OtherDrive
            }
        );
    }

    #[test]
    fn 수정_요청과_거두기는_바꾼_파일을_하나라도_보는_쓰기_토큰이_하고_사람에게_넘기기는_읽기_토큰도_한다()
     {
        let drive = DriveId("d".into());
        let touched = [p("/reports/a.csv"), p("/notes/b.md")];
        let partial_write = scope(&["/reports"], Access::ReadWrite);
        let partial_read = scope(&["/reports"], Access::Read);
        let outside = scope(&["/other"], Access::ReadWrite);
        assert_eq!(
            judge_review(&partial_write, &drive, &touched, Reach::WritesAny),
            Verdict::Allow
        );
        assert_eq!(
            judge_review(&partial_read, &drive, &touched, Reach::WritesAny),
            Verdict::Deny {
                reason: DenyReason::ReadOnly
            }
        );
        assert_eq!(
            judge_review(&partial_read, &drive, &touched, Reach::SeesAny),
            Verdict::Allow
        );
        for reach in [Reach::SeesAny, Reach::WritesAny] {
            assert_eq!(
                judge_review(&outside, &drive, &touched, reach),
                Verdict::Deny {
                    reason: DenyReason::OutsidePaths
                }
            );
        }
    }

    #[test]
    fn 쓴_이의_반려만_하나라도_보면_되고_다른_이의_반려와_승인은_모두_보아야_한다() {
        let writer = agent("agent:writer");
        assert_eq!(
            reach(&Decision::Reject, &facts(), &writer),
            Reach::WritesAny
        );
        assert_eq!(
            reach(&Decision::Reject, &facts(), &agent("agent:r")),
            Reach::WritesAll
        );
        assert_eq!(reach(&approve(2), &facts(), &writer), Reach::WritesAll);
        assert_eq!(
            reach(&Decision::Escalate, &facts(), &agent("agent:r")),
            Reach::SeesAny
        );
        assert_eq!(
            reach(&Decision::Revise, &facts(), &agent("agent:r")),
            Reach::WritesAny
        );
    }

    #[test]
    fn 제안을_쓴_이는_제_제안에_수정_요청하지_못하고_다른_이와_서비스_키는_한다() {
        assert_eq!(
            decide(
                &rules(),
                &facts(),
                &agent("agent:writer"),
                &Decision::Revise
            ),
            Err(Refusal::OwnProposal)
        );
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:r"), &Decision::Revise),
            Ok(Effect::Revise)
        );
        assert_eq!(
            decide(&rules(), &facts(), &host(), &Decision::Revise),
            Ok(Effect::Revise)
        );
    }

    #[test]
    fn 제안을_쓴_이는_규칙과_사람_확인과_관계없이_제_제안을_거둔다() {
        let escalated = Facts {
            needs_human: true,
            ..facts()
        };
        for decision in [Decision::Withdraw, Decision::Reject] {
            assert_eq!(
                decide(
                    &Rules::default(),
                    &escalated,
                    &agent("agent:writer"),
                    &decision
                ),
                Ok(Effect::Withdraw)
            );
        }
    }

    #[test]
    fn 쓴_이가_아니면_서비스_키도_제안을_거두지_못한다() {
        assert_eq!(
            decide(&rules(), &facts(), &agent("agent:r"), &Decision::Withdraw),
            Err(Refusal::NotAuthor)
        );
        assert_eq!(
            decide(&rules(), &facts(), &host(), &Decision::Withdraw),
            Err(Refusal::NotAuthor)
        );
    }

    #[test]
    fn 바꾼_파일을_모두_보는_토큰만_제안의_글을_보고_하나라도_밖이면_보지_못한다() {
        let drive = DriveId("d".into());
        let touched = [p("/reports/a.csv"), p("/notes/b.md")];
        assert!(sees_all_changes(
            &scope(&["/"], Access::Read),
            &drive,
            &touched
        ));
        assert!(!sees_all_changes(
            &scope(&["/reports"], Access::ReadWrite),
            &drive,
            &touched
        ));
        assert!(!sees_all_changes(
            &scope(&["/"], Access::Read),
            &DriveId("x".into()),
            &touched
        ));
    }

    #[test]
    fn 읽기_토큰은_경로_안_파일의_변경_사항만_본다() {
        let token = scope(&["/reports"], Access::Read);
        let drive = DriveId("d".into());
        assert!(sees_change(&token, &drive, &p("/reports/a.csv")));
        assert!(!sees_change(&token, &drive, &p("/reports-2026/a.csv")));
        assert!(!sees_change(
            &token,
            &DriveId("x".into()),
            &p("/reports/a.csv")
        ));
    }
}
