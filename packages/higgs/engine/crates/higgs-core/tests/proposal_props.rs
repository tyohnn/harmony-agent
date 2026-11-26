//! 제안 판정의 속성 테스트(사다리 2단계).
//!
//! 「제 제안은 어떤 규칙이든 반영하지 못한다」 · 「어떤 범위든 범위 밖 파일의 변경 사항은 보이지 않는다」처럼 「어떤 ~이든」이 붙은 규칙을
//! 무작위 규칙 · 사실 · 범위로 본다. 기대값은 판정 함수를 다시 부르지 않고 규칙 문장을 그대로 옮긴 오라클로 계산한다.

use std::collections::BTreeSet;

use higgs_core::proposal::{
    Caller, Decision, Effect, Facts, ProposalMode, Reach, Refusal, Rules, Stage, decide,
    judge_review, sees_change,
};
use higgs_core::{Access, CommitId, ContentHash, DriveId, DrivePath, Scope, Verdict};
use proptest::prelude::*;

/// 쓴 이는 셋 가운데에서 골라, 같은 이가 쓰고 승인하는 경우가 자주 나오게 한다.
fn actor() -> impl Strategy<Value = String> {
    prop_oneof![Just("a"), Just("b"), Just("c")].prop_map(str::to_owned)
}

fn rules() -> impl Strategy<Value = Rules> {
    (
        prop_oneof![
            Just(ProposalMode::All),
            Just(ProposalMode::Protected),
            Just(ProposalMode::None)
        ],
        1u32..4,
        prop::option::of(1u32..4),
        any::<bool>(),
    )
        .prop_map(
            |(proposals, required_approvals, max_versions, agents_may_apply)| Rules {
                proposals,
                required_approvals,
                max_versions,
                agents_may_apply,
            },
        )
}

fn facts() -> impl Strategy<Value = Facts> {
    (
        prop_oneof![
            Just(Stage::Open),
            Just(Stage::ReviseAsked),
            Just(Stage::Closed)
        ],
        1u32..4,
        prop::collection::btree_set(actor(), 1..3),
        prop::collection::btree_set(actor(), 0..3),
        any::<bool>(),
    )
        .prop_map(|(stage, version, authors, approvals, needs_human)| Facts {
            stage,
            version,
            // 쓴 이의 승인은 세지 않으므로 모인 승인에도 들지 않는다.
            approvals: approvals.difference(&authors).cloned().collect(),
            authors: authors.into_iter().collect(),
            needs_human,
        })
}

fn segment() -> impl Strategy<Value = String> {
    "[ab]{1,2}"
}

fn path() -> impl Strategy<Value = DrivePath> {
    prop::collection::vec(segment(), 0..3).prop_map(|parts| {
        DrivePath::parse(&format!("/{}", parts.join("/"))).expect("만든 경로는 바르다")
    })
}

fn drive() -> impl Strategy<Value = DriveId> {
    prop_oneof![Just("d0"), Just("d1")].prop_map(|name| DriveId(name.into()))
}

fn scope() -> impl Strategy<Value = Scope> {
    (
        drive(),
        prop::collection::vec(path(), 0..3),
        prop_oneof![Just(Access::Read), Just(Access::ReadWrite)],
    )
        .prop_map(|(drive, paths, access)| Scope {
            drive,
            base: CommitId(ContentHash::of(b"base")),
            paths,
            access,
        })
}

/// 오라클: 경로를 조각으로 나눠, 폴더의 조각이 경로의 조각의 머리와 같으면 그 안이다.
fn oracle_within(path: &DrivePath, folder: &DrivePath) -> bool {
    let parts = |p: &DrivePath| -> Vec<String> {
        p.as_str()
            .split('/')
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect()
    };
    let (path, folder) = (parts(path), parts(folder));
    folder.len() <= path.len() && path[..folder.len()] == folder[..]
}

proptest! {
    #[test]
    fn 어떤_규칙이든_제안의_어느_버전을_쓴_이의_승인으로는_반영되지_않는다(
        rules in rules(), facts in facts(), pick in 0usize..3,
    ) {
        let author = facts.authors[pick % facts.authors.len()].clone();
        let verdict = decide(&rules, &facts, &Caller::Agent { actor: author }, &Decision::Approve { version: Some(facts.version) });
        prop_assert!(!matches!(verdict, Ok(Effect::Approve { apply: true, .. })), "{verdict:?}");
        prop_assert!(!matches!(verdict, Ok(Effect::Approve { counted: true, .. })), "{verdict:?}");
    }

    #[test]
    fn 어떤_규칙이든_사람_확인이_필요한_제안은_에이전트가_반영하지_못한다(
        rules in rules(), mut facts in facts(), actor in actor(), version in 1u32..4,
    ) {
        facts.needs_human = true;
        let verdict = decide(&rules, &facts, &Caller::Agent { actor }, &Decision::Approve { version: Some(version) });
        prop_assert!(verdict.is_err(), "{verdict:?}");
    }

    #[test]
    fn 반영은_서로_다른_쓴_이의_승인이_규칙의_수에_닿을_때만_된다(
        rules in rules(), mut facts in facts(), actor in actor(),
    ) {
        facts.stage = Stage::Open;
        facts.needs_human = false;
        facts.authors.retain(|author| *author != actor);
        prop_assume!(!facts.authors.is_empty());
        let verdict = decide(&rules, &facts, &Caller::Agent { actor: actor.clone() }, &Decision::Approve { version: Some(facts.version) });
        if !rules.agents_may_apply {
            prop_assert_eq!(verdict, Err(Refusal::HumanOnly));
        } else {
            // 오라클: 모인 승인과 이번 승인의 쓴 이를 집합으로 모아 센다.
            let mut distinct: BTreeSet<&String> = facts.approvals.iter().collect();
            let fresh = distinct.insert(&actor);
            let reached = distinct.len() >= rules.required_approvals as usize;
            prop_assert_eq!(verdict, Ok(Effect::Approve { counted: fresh, apply: reached }));
        }
    }

    #[test]
    fn 어떤_사실이든_본_버전이_지금_버전이_아니면_누구도_반영하지_못한다(
        rules in rules(), facts in facts(), seen in 1u32..4, host in any::<bool>(), actor in actor(),
    ) {
        prop_assume!(seen != facts.version);
        let caller = if host { Caller::Host { by: actor } } else { Caller::Agent { actor } };
        let verdict = decide(&rules, &facts, &caller, &Decision::Approve { version: Some(seen) });
        prop_assert!(matches!(verdict, Err(Refusal::StaleVersion) | Err(Refusal::Closed)), "{verdict:?}");
    }

    #[test]
    fn 어떤_범위든_토큰은_다른_드라이브나_경로_밖_파일의_변경_사항을_보지_못한다(
        scope in scope(), drive in drive(), path in path(),
    ) {
        let expected = drive == scope.drive && scope.paths.iter().any(|folder| oracle_within(&path, folder));
        prop_assert_eq!(sees_change(&scope, &drive, &path), expected);
    }

    #[test]
    fn 어떤_범위든_반영과_반려를_하는_토큰은_그_드라이브의_쓰기_토큰이고_바꾼_파일이_모두_경로_안이다(
        scope in scope(), drive in drive(), touched in prop::collection::vec(path(), 0..3),
    ) {
        let expected = drive == scope.drive
            && scope.access == Access::ReadWrite
            && touched.iter().all(|path| scope.paths.iter().any(|folder| oracle_within(path, folder)));
        prop_assert_eq!(judge_review(&scope, &drive, &touched, Reach::WritesAll) == Verdict::Allow, expected);
    }

    #[test]
    fn 어떤_범위든_수정_요청은_바꾼_파일을_하나라도_보는_쓰기_토큰이_하고_사람에게_넘기기는_읽기_토큰도_한다(
        scope in scope(), drive in drive(), touched in prop::collection::vec(path(), 0..3),
    ) {
        let sees_one = drive == scope.drive
            && touched.iter().any(|path| scope.paths.iter().any(|folder| oracle_within(path, folder)));
        prop_assert_eq!(judge_review(&scope, &drive, &touched, Reach::SeesAny) == Verdict::Allow, sees_one);
        prop_assert_eq!(
            judge_review(&scope, &drive, &touched, Reach::WritesAny) == Verdict::Allow,
            sees_one && scope.access == Access::ReadWrite
        );
    }

    #[test]
    fn 어떤_규칙이든_제안을_쓴_이는_제_제안에_수정_요청하지_못한다(
        rules in rules(), facts in facts(), pick in 0usize..3,
    ) {
        let author = facts.authors[pick % facts.authors.len()].clone();
        let verdict = decide(&rules, &facts, &Caller::Agent { actor: author }, &Decision::Revise);
        prop_assert!(matches!(verdict, Err(Refusal::OwnProposal) | Err(Refusal::Closed)), "{verdict:?}");
    }

    #[test]
    fn 어떤_규칙과_사실이든_닫히지_않은_제안은_쓴_이가_거두고_쓴_이가_아니면_거두지_못한다(
        rules in rules(), facts in facts(), actor in actor(), reject in any::<bool>(),
    ) {
        let decision = if reject { Decision::Reject } else { Decision::Withdraw };
        let verdict = decide(&rules, &facts, &Caller::Agent { actor: actor.clone() }, &decision);
        if facts.stage == Stage::Closed {
            prop_assert_eq!(verdict, Err(Refusal::Closed));
        } else if facts.authors.contains(&actor) {
            prop_assert_eq!(verdict, Ok(Effect::Withdraw));
        } else {
            prop_assert_ne!(verdict, Ok(Effect::Withdraw));
        }
    }

    // 오라클은 규칙 문장이다: 충돌 사항은 반영할 수 있는 이만 고르고(승인과 같은 문이되 수정 요청을 받은 버전도 고른다), 고르기는 승인을 세지 않는다.
    #[test]
    fn 어떤_규칙과_사실이든_충돌_사항을_고르는_에이전트는_같은_버전을_승인할_수_있는_이이고_고르기는_승인이_아니다(
        rules in rules(), facts in facts(), actor in actor(),
    ) {
        let caller = Caller::Agent { actor: actor.clone() };
        let chosen = decide(&rules, &facts, &caller, &Decision::Choose { version: Some(facts.version) });
        let may_apply = facts.stage != Stage::Closed
            && !facts.authors.contains(&actor)
            && !facts.needs_human
            && rules.agents_may_apply;
        prop_assert_eq!(chosen.is_ok(), may_apply);
        if let Ok(effect) = chosen {
            prop_assert_eq!(effect, Effect::Choose);
            let approved = decide(&rules, &facts, &caller, &Decision::Approve { version: Some(facts.version) });
            prop_assert!(approved.is_ok() || approved == Err(Refusal::ReviseAsked));
        }
    }
}
