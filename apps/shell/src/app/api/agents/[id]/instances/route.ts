import { Option, Schema } from "effect";

import { validSchedule } from "@os-playground/agents";
import { chooseEnvironment, hire } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포를 만든다(코드 안에서는 고용 · 인스턴스). 정의 하나로 인스턴스를 세우고 그 홈 폴더와 메모리 저장소를 새로 만든다.
 *
 * ⚠ 칸은 Managed Agents 의 배포를 따른다: 이름 · 고정한 버전(없으면 최신) · 초기 메시지 · 예산 · 일정. 웹훅이 오면 할 일(새 세션 ·
 *    마지막 세션 잇기)을 더한다.
 * ⚠ 일정은 다섯 칸 cron 과 IANA 시간대를 둘 다 읽을 수 있어야 받는다.
 * ⚠ 환경을 선택하지 않으면 조직의 기본 환경을 가리킨다. 없는 환경은 404, 보관한 환경은 409 다(Managed Agents 의 보관한 환경과 같다).
 */
const Body = Schema.Struct({
    name: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
    initialMessage: Schema.optionalKey(Schema.String),
    budgetUsd: Schema.optionalKey(Schema.Number),
    schedule: Schema.optionalKey(Schema.Struct({ type: Schema.Literal("cron"), expression: Schema.String, timezone: Schema.String })),
    hookTarget: Schema.optionalKey(Schema.Literals(["new_session", "latest_session"])),
    environmentId: Schema.optionalKey(Schema.String),
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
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

    if (body.value.schedule !== undefined && !validSchedule(body.value.schedule))
    {
        return Response.json({ error: "일정을 읽지 못했어요. cron 다섯 칸과 시간대(예: Asia/Seoul)를 확인해 주세요." }, { status: 400 });
    }

    const environment = await chooseEnvironment(body.value.environmentId, kernel);

    if (environment.kind !== "usable")
    {
        return environment.kind === "missing" ? Response.json({ error: "환경이 없어요." }, { status: 404 }) : Response.json({ error: "보관한 환경은 선택할 수 없어요." }, { status: 409 });
    }

    const instance = await hire((await params).id, body.value, kernel);

    return instance === undefined ? Response.json({ error: "정의나 그 버전이 없어요." }, { status: 404 }) : Response.json(instance, { status: 201 });
});
