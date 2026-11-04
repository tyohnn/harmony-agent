import { Option, Schema } from "effect";

import { hire } from "@os-playground/kernel";

/**
 * 배포를 만든다(코드 안에서는 고용 · 인스턴스). 정의 하나로 인스턴스를 세우고 그 홈 폴더와 메모리 저장소를 새로 만든다.
 *
 * ⚠ 칸은 Managed Agents 의 배포를 따른다: 이름 · 고정한 버전(없으면 최신) · 초기 메시지 · 예산 · 일정.
 */
const Body = Schema.Struct({
    name: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
    initialMessage: Schema.optionalKey(Schema.String),
    budgetUsd: Schema.optionalKey(Schema.Number),
    schedule: Schema.optionalKey(Schema.Struct({ type: Schema.Literal("cron"), expression: Schema.String, timezone: Schema.String })),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "배포의 이름을 적어 주세요." }, { status: 400 });
    }

    if (body.value.budgetUsd !== undefined && !(body.value.budgetUsd > 0))
    {
        return Response.json({ error: "예산은 0보다 커야 해요." }, { status: 400 });
    }

    const instance = await hire((await params).id, body.value);

    return instance === undefined ? Response.json({ error: "정의나 그 버전이 없어요." }, { status: 404 }) : Response.json(instance, { status: 201 });
}
