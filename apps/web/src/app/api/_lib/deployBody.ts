import { Option, Schema } from "effect";

/**
 * 에이전트 고용하기(`POST /api/agents/[id]/instances`)의 몸. 칸은 Managed Agents 의 배포를 따른다: 이름 · 고정한 버전(없으면 최신) · 초기 메시지 · 예산 · 환경.
 *
 * ⚠ 스케줄러 · 웹훅 · 앱 이벤트는 프로젝트의 트리거다(2026-11-18). 옛 몸의 `schedule` · `hookTarget` 은 조용히 버리지 않고 400 으로 거절한다
 *    (사람의 결정). 버리면 보낸 쪽은 일정이 걸린 줄 알고 기다린다. 값이 `null` 이어도 키가 있으면 거절한다.
 */
const Body = Schema.Struct({
    name: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
    initialMessage: Schema.optionalKey(Schema.String),
    budgetUsd: Schema.optionalKey(Schema.Number),
    environmentId: Schema.optionalKey(Schema.String),
});

export type DeployBody = typeof Body.Type;

const OLD_KEYS = ["schedule", "hookTarget"] as const;

export const readDeployBody = (raw: unknown): { readonly ok: true; readonly value: DeployBody } | { readonly ok: false; readonly error: string } =>
{
    if (typeof raw === "object" && raw !== null && OLD_KEYS.some((key) => key in raw))
    {
        return { ok: false, error: "스케줄러 · 웹훅은 프로젝트의 트리거에서 정해 주세요. schedule · hookTarget 을 빼고 다시 보내 주세요." }; // ux-writing: 창구를 부르는 쪽이 뺄 몸의 키 이름이다
    }

    const body = Schema.decodeUnknownOption(Body)(raw);

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return { ok: false, error: "고용한 에이전트의 이름을 적어 주세요." };
    }

    if (body.value.budgetUsd !== undefined && !(body.value.budgetUsd > 0))
    {
        return { ok: false, error: "예산은 0보다 커야 해요." };
    }

    return { ok: true, value: body.value };
};
