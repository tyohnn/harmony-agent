import { connection } from "next/server";
import { Option, Schema } from "effect";

import { getApp, removeApp, renameConnection } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

type Params = { params: Promise<{ id: string }> };

/**
 * 설치한 앱 하나 · 커넥터로 세운 연결의 이름 고치기 · 그 앱 삭제. 삭제 전에 그 앱이 배포된 에이전트를 실행하던 이벤트 구독을 끊는다.
 *
 * ⚠ 이름을 고쳐도 앱 번호는 그대로다. 앱 번호는 금고 · 동의 · 도구 이름의 키라 바꾸지 않는다(`renameConnection`).
 */
export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const app = await getApp((await params).id, kernel);

    return app === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(app);
});

const Rename = Schema.Struct({ label: Schema.String });

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Rename)(await request.json().catch(() => ({})));
    const renamed = await renameConnection((await params).id, Option.isSome(body) ? body.value.label : "", kernel);

    return renamed.ok ? new Response(null, { status: 204 }) : Response.json({ error: renamed.reason }, { status: renamed.status });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    return (await removeApp((await params).id, kernel)) ? new Response(null, { status: 204 }) : Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 });
});
