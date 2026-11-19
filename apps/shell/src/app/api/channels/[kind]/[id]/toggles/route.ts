import { connection } from "next/server";
import { Option, Schema } from "effect";

import { channelToggles, setChannelToggle } from "@os-playground/kernel";

import { channelScopeOf } from "../../../../_lib/channels";
import { asPerson } from "../../../../_lib/kernel";

/**
 * 채널의 켜기 설정(2026-11-11, 세 층 가운데 켜기). `GET` 은 조직이 설치한 앱 · 스킬과 이 채널의 켜짐, 호출한 사람이 바꿀 수 있는지(`editable`),
 * `PUT { kind, id, on }` 은 하나를 켜고 끈다. 채널 하나에 설정 하나이고 그 채널의 모든 턴(코디네이터의 채널 세션 · 스레드 세션)에 걸린다.
 *
 * ⚠ 없거나 볼 수 없는 채널 · 설치하지 않은 앱 · 없는 스킬은 404, 채널의 목적을 고칠 수 없는 사람(구성원이 아닌 사람)은 403 · `reason: "not-member"`, 다른 사람이 만든 프로젝트의 채널이면 `reason: "view-only"` 다(2026-11-18).
 */
type Params = { params: Promise<{ kind: string; id: string }> };

const Body = Schema.Struct({ kind: Schema.Literals(["app", "skill"]), id: Schema.String, on: Schema.Boolean });

const MISSING = { error: "채널이나 그 커넥터 · 스킬을 찾지 못했어요." };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const view = scope === undefined ? undefined : await channelToggles(scope, kernel);

    return view === undefined ? Response.json(MISSING, { status: 404 }) : Response.json(view);
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "켜고 끌 커넥터나 스킬을 선택해 주세요." }, { status: 400 });
    }

    const changed = scope === undefined ? "missing" : await setChannelToggle(scope, { kind: body.value.kind, id: body.value.id }, body.value.on, kernel);

    switch (changed)
    {
        case "saved":
            return Response.json(body.value);
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "not-member":
            return Response.json({ error: "채널의 멤버만 바꿀 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 커넥터와 스킬을 켜고 끌 수 있어요.", reason: "view-only" }, { status: 403 });
    }
});
