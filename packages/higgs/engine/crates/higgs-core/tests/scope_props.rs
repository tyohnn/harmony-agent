//! 토큰 범위의 속성 테스트(사다리 2단계).
//!
//! 「범위 밖은 어떤 요청으로도 닿지 않는다」는 전칭 규칙이라 예시 몇 개로는 덮지 못한다. 여기서는 판정을
//! 조각 목록으로 따로 계산한 작은 오라클과 비교한다. 나중에 Lean 모델이 이 오라클의 자리에 들어온다.

use higgs_core::{
    Access, CommitId, ContentHash, DriveId, DrivePath, Operation, Request, Scope, Verdict, judge,
};
use proptest::prelude::*;

/// 형제 폴더가 이름을 나눠 쓰도록(`a` 와 `ab`) 글자를 좁게 둔다.
fn segment() -> impl Strategy<Value = String> {
    "[ab]{1,2}"
}

fn segments() -> impl Strategy<Value = Vec<String>> {
    prop::collection::vec(segment(), 0..4)
}

fn path() -> impl Strategy<Value = DrivePath> {
    segments().prop_map(|parts| {
        DrivePath::parse(&format!("/{}", parts.join("/"))).expect("만든 경로는 바르다")
    })
}

fn id(prefix: &'static str) -> impl Strategy<Value = String> {
    (0u8..2).prop_map(move |n| format!("{prefix}{n}"))
}

fn access() -> impl Strategy<Value = Access> {
    prop_oneof![Just(Access::Read), Just(Access::ReadWrite)]
}

fn operation() -> impl Strategy<Value = Operation> {
    prop_oneof![Just(Operation::Read), Just(Operation::Write)]
}

fn scope() -> impl Strategy<Value = Scope> {
    (
        id("d"),
        id("c"),
        prop::collection::vec(path(), 0..3),
        access(),
    )
        .prop_map(|(drive, base, paths, access)| Scope {
            drive: DriveId(drive),
            base: CommitId(ContentHash::of(base.as_bytes())),
            paths,
            access,
        })
}

fn request() -> impl Strategy<Value = Request> {
    (id("d"), id("c"), path(), operation()).prop_map(|(drive, commit, path, operation)| Request {
        drive: DriveId(drive),
        commit: CommitId(ContentHash::of(commit.as_bytes())),
        path,
        operation,
    })
}

/// `is_within` 을 쓰지 않고 조각 목록의 앞부분이 같은지로 따로 계산한다.
fn oracle_within(path: &DrivePath, folder: &DrivePath) -> bool {
    let split = |p: &DrivePath| {
        p.as_str()
            .split('/')
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect::<Vec<_>>()
    };
    let (inner, outer) = (split(path), split(folder));
    inner.len() >= outer.len() && inner[..outer.len()] == outer[..]
}

fn oracle_allows(scope: &Scope, request: &Request) -> bool {
    request.drive == scope.drive
        && request.commit == scope.base
        && scope
            .paths
            .iter()
            .any(|folder| oracle_within(&request.path, folder))
        && !(request.operation == Operation::Write && scope.access == Access::Read)
}

proptest! {
    #[test]
    fn 판정은_조각_단위로_따로_계산한_오라클과_언제나_같다(scope in scope(), request in request())
    {
        prop_assert_eq!(judge(&scope, &request) == Verdict::Allow, oracle_allows(&scope, &request));
    }

    #[test]
    fn 범위_밖의_경로는_어떤_요청으로도_허락되지_않는다(scope in scope(), request in request())
    {
        let outside = !scope.paths.iter().any(|folder| oracle_within(&request.path, folder));
        prop_assume!(outside);
        prop_assert_ne!(judge(&scope, &request), Verdict::Allow);
    }

    #[test]
    fn 읽기_전용_토큰은_어떤_경로에도_쓰지_못한다(mut scope in scope(), mut request in request())
    {
        scope.access = Access::Read;
        request.operation = Operation::Write;
        prop_assert_ne!(judge(&scope, &request), Verdict::Allow);
    }

    #[test]
    fn 경로를_다시_정규화해도_바뀌지_않는다(parts in prop::collection::vec(prop_oneof![segment(), Just(String::new()), Just(".".to_owned())], 0..6))
    {
        let once = DrivePath::parse(&format!("/{}", parts.join("/"))).expect("만든 경로는 바르다");
        let twice = DrivePath::parse(once.as_str()).expect("정규화한 경로는 바르다");
        prop_assert_eq!(once, twice);
    }

    #[test]
    fn 범위와_요청은_json_으로_오가도_판정이_같다(scope in scope(), request in request())
    {
        let scope_back: Scope = serde_json::from_str(&serde_json::to_string(&scope).expect("직렬화")).expect("역직렬화");
        let request_back: Request = serde_json::from_str(&serde_json::to_string(&request).expect("직렬화")).expect("역직렬화");
        prop_assert_eq!(judge(&scope_back, &request_back), judge(&scope, &request));
    }
}

#[test]
fn json_으로_들어온_상위_폴더_경로는_역직렬화에서_거절한다() {
    let commit = ContentHash::of(b"c0").to_hex();
    let request = |path: &str| {
        format!(r#"{{"drive":"d0","commit":"{commit}","path":"{path}","operation":"read"}}"#)
    };
    // 같은 모양에서 경로만 바꾸어, 거절의 까닭이 경로임을 확인한다.
    assert!(serde_json::from_str::<Request>(&request("/a/b")).is_ok());
    let error = serde_json::from_str::<Request>(&request("/a/../b")).expect_err("상위 폴더 경로");
    assert!(error.to_string().contains(".."), "{error}");

    let scope = |path: &str| {
        format!(r#"{{"drive":"d0","base":"{commit}","paths":["{path}"],"access":"read"}}"#)
    };
    assert!(serde_json::from_str::<Scope>(&scope("/a")).is_ok());
    assert!(serde_json::from_str::<Scope>(&scope("/../a")).is_err());
}
