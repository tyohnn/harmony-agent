import { connection } from "next/server";
import { Option, Schema } from "effect";

import { deleteSession, renameSession, sessionSummary, setSessionFlags } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { viewOnlyResponse } from "../../_lib/viewOnly";

/**
 * 세션 하나의 꼬리표. 이름 바꾸기 · 보관 · 고정 · 삭제.
 *
 * ⚠ 다른 사람이 만든 프로젝트의 세션은 이름 바꾸기 · 보관 · 삭제가 403 · `reason: "view-only"` 다(2026-11-18). 고정은 보는 사람 누구나 한다.
 */
const Patch = Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    archived: Schema.optionalKey(Schema.Boolean),
    pinned: Schema.optionalKey(Schema.Boolean),
});

type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const summary = await sessionSummary((await params).id, kernel);

    return summary === undefined ? Response.json({ error: "세션이 없어요." }, { status: 404 }) : Response.json(summary);
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "고칠 것의 형식이 맞지 않아요." }, { status: 400 });
    }

    const renamed = body.value.title === undefined || await renameSession(id, body.value.title, kernel);

    if (renamed === "view-only")
    {
        return viewOnlyResponse("이름을 바꿀");
    }

    const flagged = (body.value.archived === undefined && body.value.pinned === undefined) || await setSessionFlags(id, {
        ...(body.value.archived === undefined ? {} : { archived: body.value.archived }),
        ...(body.value.pinned === undefined ? {} : { pinned: body.value.pinned }),
    }, kernel);

    if (flagged === "view-only")
    {
        return viewOnlyResponse("보관할");
    }

    return renamed && flagged ? new Response(null, { status: 204 }) : Response.json({ error: "세션이 없어요." }, { status: 404 });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const deleted = await deleteSession((await params).id, kernel);

    if (deleted === "view-only")
    {
        return viewOnlyResponse("삭제할");
    }

    return deleted ? new Response(null, { status: 204 }) : Response.json({ error: "세션이 없어요." }, { status: 404 });
});
