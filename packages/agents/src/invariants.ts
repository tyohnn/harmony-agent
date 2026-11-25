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
];
