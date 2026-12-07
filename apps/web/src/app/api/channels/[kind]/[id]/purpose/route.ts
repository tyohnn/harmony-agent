import { connection } from "next/server";
import { Option, Schema } from "effect";

import { channelPurpose, setChannelPurpose } from "@os-playground/kernel";

import { channelScopeOf } from "../../../../_lib/channels";
import { asPerson } from "../../../../_lib/kernel";

/**
 * 채널의 목적(2026-11-06). 팀 설정과 프로젝트 설정이 읽고 고친다. 읽기는 호출한 사람이 고칠 수 있는지(`editable`)를 함께 준다.
 *
 * ⚠ 목적을 적은 적 없는 지난 채널은 처음 읽을 때 그 채널 공간의 캔버스.md 첫 단락이 옮겨진다(커널의 `purposeOf`).
 * ⚠ 없거나 볼 수 없는 채널은 404, 그 채널 공간에 쓸 수 없는 사람(구성원이 아닌 사람)은 403 · `reason: "not-member"`(다른 사람이 만든 프로젝트의 채널이면 `reason: "view-only"`, 2026-11-18), 200자를 넘으면 400 이다.
 */
type Params = { params: Promise<{ kind: string; id: string }> };

const Body = Schema.Struct({ purpose: Schema.String });

const MISSING = { error: "채널이 없어요." };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const view = scope === undefined ? undefined : await channelPurpose(scope, kernel);

    return view === undefined ? Response.json(MISSING, { status: 404 }) : Response.json(view);
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "목적을 글로 보내 주세요." }, { status: 400 });
    }

    const changed = scope === undefined ? { kind: "missing" as const } : await setChannelPurpose(scope, body.value.purpose, kernel);

    switch (changed.kind)
    {
        case "saved":
            return Response.json({ purpose: changed.purpose, editable: true });
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "not-member":
            return Response.json({ error: "채널의 멤버만 목적을 고칠 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 목적을 고칠 수 있어요.", reason: "view-only" }, { status: 403 });
        case "too-long":
            return Response.json({ error: `목적은 ${changed.limit}자까지 적을 수 있어요.` }, { status: 400 });
    }
});
