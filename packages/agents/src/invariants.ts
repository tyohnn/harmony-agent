import type { Invariant } from "@os-playground/shared/invariants/types";

/**
 * 에이전트 도메인(`packages/agents`)의 불변식. 인용 표기는 `INV-AGENT-<두 자리>` 다(`.claude/rules/invariants.md`).
 */
export const AGENT_INVARIANTS: readonly Invariant[] =
[
    {
        id: "INV-AGENT-01",
        statement: "Higgs 세션의 접근은 그 세션의 드라이브 판정보다 넓지 않다.",
        rationale: "Higgs 는 Harmony 를 모르고 토큰의 접근만 본다. 접근을 넓게 주면 청중이 볼 수 없는 공간이나 보기만 하는 사람의 세션이 Higgs 에 바로 쓴다.",
        kind: "앱",
        enforcedAt: "도메인 함수",
        status: "enforced",
        apps: ["shell"],
    },
];
