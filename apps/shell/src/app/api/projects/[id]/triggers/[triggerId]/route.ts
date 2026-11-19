import { Option, Schema } from "effect";

import { changeProjectTrigger, type TriggerSubscribeFailure } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../_lib/viewOnly";

/**
 * 프로젝트의 트리거 한 줄을 켜고 끄거나 말 · 스케줄을 고친다(2026-11-18). 준 칸만 바꾼다.
 *
 * ⚠ 없거나 볼 수 없는 줄은 404, 고칠 수 없는 사람은 403 · `reason: "view-only"`(만든 사람만 다룬다), 말을 비우거나 읽지 못하는 스케줄러면 400 이다.
 * ⚠ 앱 이벤트 줄을 켜면 앱에 구독을 신청한다. 앱이 받지 않으면 줄은 꺼진 채이고, 앱 쪽 문제는 409, 닿지 않거나 거절하면 502 다(`reason` 에 이유).
 */
type Params = { params: Promise<{ id: string; triggerId: string }> };

const Body = Schema.Struct({
    enabled: Schema.optionalKey(Schema.Boolean),
    message: Schema.optionalKey(Schema.String),
    cron: Schema.optionalKey(Schema.String),
    timezone: Schema.optionalKey(Schema.String),
});

const ISSUES = {
    empty_message: "실행할 때 보낼 메시지를 적어 주세요.",
    bad_cron: "스케줄을 읽지 못했어요. cron 다섯 칸을 확인해 주세요.",
    bad_timezone: "시간대를 읽지 못했어요. 예: Asia/Seoul",
} as const;

const UNSUBSCRIBED: Readonly<Record<TriggerSubscribeFailure, { readonly status: number; readonly error: string }>> = {
    "missing-app": { status: 409, error: "설치한 앱이 아니에요. 앱을 설치한 뒤 켜 주세요." },
    permission: { status: 409, error: "설치할 때 에이전트 실행 권한을 받지 않은 앱이에요." },
    unsupported: { status: 409, error: "이벤트를 보내지 않는 앱이에요." },
    "unknown-event": { status: 409, error: "앱이 보내지 않는 이벤트예요. 에이전트 정의의 이벤트 이름을 확인해 주세요." },
    unreachable: { status: 502, error: "앱에 연결하지 못했어요. 잠시 뒤 다시 켜 주세요." },
    callback: { status: 502, error: "앱이 이 창의 주소를 확인하지 못했어요. 앱에서 닿는 주소인지 확인해 주세요." },
    invalid: { status: 502, error: "앱이 구독 요청을 받지 않았어요." },
    forbidden: { status: 502, error: "앱이 구독을 허락하지 않았어요." },
    rejected: { status: 502, error: "앱이 구독을 거절했어요. 잠시 뒤 다시 켜 주세요." },
};

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "고칠 칸을 보내 주세요." }, { status: 400 });
    }

    const { id, triggerId } = await params;
    const changed = await changeProjectTrigger(id, triggerId, body.value, kernel);

    switch (changed.kind)
    {
        case "saved":
            return Response.json(changed.trigger);
        case "missing":
            return Response.json({ error: "트리거가 없어요." }, { status: 404 });
        case "view-only":
            return viewOnlyResponse("트리거를 고칠");
        case "invalid":
            return Response.json({ error: ISSUES[changed.issue] }, { status: 400 });
        case "unsubscribed":
            return Response.json({ error: UNSUBSCRIBED[changed.reason].error, reason: changed.reason }, { status: UNSUBSCRIBED[changed.reason].status });
    }
});
