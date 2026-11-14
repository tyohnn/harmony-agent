import { connection } from "next/server";
import { Option, Schema } from "effect";

import { canManageToolPermissions } from "@os-playground/agents";
import { ToolPolicySchema } from "@os-playground/apps";
import { changeToolPermissions, getApp, toolPermissionsOf } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 커넥터(설치한 앱)의 도구 권한(2026-11-08). `GET` 은 조직이 정한 도구별 정책(정하지 않은 도구는 싣지 않는다)과 호출한 사람이 고칠 수 있는지,
 * `PUT { changes: [{ tool, policy? }] }` 는 도구마다 정책을 적는다(`policy` 를 비우면 정하지 않은 상태로 실행한다).
 *
 * ⚠ 읽기는 조직의 누구나 한다. 고치는 것은 조직 소유자만이고 아니면 403 이다. 설치하지 않은 앱은 404, 도구 이름이나 줄 수가 틀리면 400 이다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ changes: Schema.Array(Schema.Struct({ tool: Schema.String, policy: Schema.optionalKey(ToolPolicySchema) })) });

const MISSING = { error: "설치한 앱이 아니에요." } as const;

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;

    if ((await getApp(id, kernel)) === undefined)
    {
        return Response.json(MISSING, { status: 404 });
    }

    return Response.json({ policies: await toolPermissionsOf(id, kernel), canManage: canManageToolPermissions(kernel.principal) });
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "바꿀 도구와 정책을 목록으로 보내 주세요." }, { status: 400 });
    }

    const result = await changeToolPermissions((await params).id, body.value.changes, kernel);

    if (result.ok)
    {
        return Response.json({ policies: result.policies, canManage: true });
    }

    switch (result.reason)
    {
        case "forbidden":
            return Response.json({ error: "조직 소유자만 도구 권한을 바꿀 수 있어요." }, { status: 403 });
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "invalid":
            return Response.json({ error: "도구 이름이나 바꿀 줄 수가 올바르지 않아요." }, { status: 400 });
    }
});
