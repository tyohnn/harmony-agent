import type { Invariant } from "@os-playground/shared/invariants/types";

/**
 * 에이전트 도메인(`packages/agents`)의 불변식. 인용 표기는 `INV-AGENT-<두 자리>` 다(`.claude/rules/invariants.md`).
 */
export const AGENT_INVARIANTS: readonly Invariant[] =
[
    {
        id: "INV-AGENT-01",
        statement: "Higgs 세션으로 들어가는 변경은 그 세션의 드라이브 판정을 지난 파일뿐이고, 공간 전체의 Higgs 접근은 드라이브 판정보다 넓지 않다.",
        rationale: "Higgs 는 Harmony 를 모르고 토큰의 접근만 본다. 쓰기 세션의 토큰은 서버만 쥐고 판정을 지난 파일만 넣으므로, 「고치기」로 공유받은 파일 하나도 쓰기 세션으로 넣되 그 밖의 파일 · 사본은 넣지 않는다. 공간 전체의 접근(`higgsAccess`)을 넓게 주면 청중이 볼 수 없는 공간이 보인다.",
        kind: "앱",
        enforcedAt: "도메인 함수",
        status: "enforced",
        apps: ["shell"],
    },
    {
        id: "INV-AGENT-02",
        statement: "프로젝트의 일하는 세션은 (작업, 고용한 에이전트)마다 하나이고, 세션은 같은 프로젝트의 작업만 가리킨다.",
        rationale: "담당자가 작업을 놓았다 다시 담당해도 그 작업의 제 세션을 다시 실행하지 않고, 작업 감시자가 그 작업에 세션이 있는 에이전트를 다시 고르지 않는 것(보안 리뷰 2026-11-23)이 이 하나에 기댄다. 같은 프로젝트인지는 외래 키 `(task_id, tenant_id, project_id)` 가 지킨다.",
        kind: "데이터",
        enforcedAt: "유일 인덱스",
        status: "enforced",
        apps: ["shell"],
    },
    {
        id: "INV-AGENT-03",
        statement: "사람이 말하지 않은 턴은 코디네이터 자신의 일하는 세션을 열지 않고, 끝나지 않은 자기 세션은 프로젝트마다 셋까지다.",
        rationale: "스레드 끝 알림 · 시계 · 전한 말로 시작한 턴이 자기 세션을 열 수 있으면 세션 끝 → 실행하기 → 새 세션의 고리가 사람 없이 끝없이 돈다. 사람이 말한 턴 하나도 여러 번 열 수 있어 상한(`OWN_THREAD_LIMIT`)을 함께 둔다(보안 리뷰 2026-11-11).",
        kind: "앱",
        enforcedAt: "도메인 함수",
        status: "enforced",
        apps: ["shell"],
    },
];
