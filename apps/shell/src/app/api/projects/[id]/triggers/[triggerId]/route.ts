import { Option, Schema } from "effect";

import { changeProjectTrigger } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 프로젝트의 트리거 한 줄을 켜고 끄거나 말 · 일정을 고친다(2026-11-18). 준 칸만 바꾼다.
 *
 * ⚠ 없거나 볼 수 없는 줄은 404, 고칠 수 없는 사람은 403 · `reason: "not-member"`, 말을 비우거나 읽지 못하는 일정이면 400 이다.
 */
type Params = { params: Promise<{ id: string; triggerId: string }> };

const Body = Schema.Struct({
    enabled: Schema.optionalKey(Schema.Boolean),
    message: Schema.optionalKey(Schema.String),
    cron: Schema.optionalKey(Schema.String),
    timezone: Schema.optionalKey(Schema.String),
});

const ISSUES = {
    empty_message: "실행할 때 보낼 말을 적어 주세요.",
    bad_cron: "일정을 읽지 못했어요. cron 다섯 칸을 확인해 주세요.",
    bad_timezone: "시간대를 읽지 못했어요. 예: Asia/Seoul",
} as const;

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
        case "not-member":
            return Response.json({ error: "프로젝트의 멤버만 트리거를 고칠 수 있어요.", reason: "not-member" }, { status: 403 });
        case "invalid":
            return Response.json({ error: ISSUES[changed.issue] }, { status: 400 });
    }
});
