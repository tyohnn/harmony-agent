import type { Invariant } from "@os-playground/shared/invariants/types";

/**
 * 발송기의 불변식.
 *
 * 도메인마다 자기 카탈로그를 갖고, 남의 도메인 id 를 선언하면 인용 검사가 막는다.
 * 정본과 판정 기준은 `docs/decisions/2026-09-14-약어-규약.md` 에 있다.
 */
export const DISPATCH_INVARIANTS: ReadonlyArray<Invariant> = [
    {
        id: "INV-DISPATCH-01",
        statement: "봉투 하나는 한 번에 한 발송기만 집는다.",
        rationale:
            "발송기는 커밋 직후의 처리기와 cron 이 겹쳐 돌 수 있다. 둘이 같은 봉투를 집으면 고객에게 같은 메일이 "
            + "두 번 가고 에이전트가 같은 자문을 두 번 돈다.",
        kind: "데이터",
        enforcedAt: "서버 경로",
        status: "enforced",
        apps: ["web"],
    },
    {
        id: "INV-DISPATCH-02",
        statement: "봉투는 `sending` 일 때만 닫힌다.",
        rationale:
            "멈춘 것으로 보여 다른 발송기가 다시 집은 봉투에 앞 발송기의 늦은 답이 오면, 그 답이 뒤의 결과를 덮어 "
            + "나간 메일이 안 나간 것으로 적히거나 그 반대가 된다.",
        kind: "데이터",
        enforcedAt: "서버 경로",
        status: "enforced",
        apps: ["web"],
    },
    {
        id: "INV-DISPATCH-03",
        statement: "같은 열쇠로 쌓은 봉투는 하나다.",
        rationale:
            "같은 업무 쓰기가 다시 시도되거나 이관이 두 번 돌아도 밖으로 나가는 것은 한 번이어야 한다.",
        kind: "데이터",
        enforcedAt: "유일 인덱스",
        status: "enforced",
        apps: ["web"],
    },
];
