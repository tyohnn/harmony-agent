import { connection } from "next/server";
import { Option, Schema } from "effect";

import { deleteSession, renameSession, sessionSummary, setSessionFlags } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/** 세션 하나에 대한 작업. 이름 바꾸기 · 보관 · 고정 · 삭제 */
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
    const flagged = (body.value.archived === undefined && body.value.pinned === undefined) || await setSessionFlags(id, {
        ...(body.value.archived === undefined ? {} : { archived: body.value.archived }),
        ...(body.value.pinned === undefined ? {} : { pinned: body.value.pinned }),
    }, kernel);

    return renamed && flagged ? new Response(null, { status: 204 }) : Response.json({ error: "세션이 없어요." }, { status: 404 });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    return await deleteSession((await params).id, kernel) ? new Response(null, { status: 204 }) : Response.json({ error: "세션이 없어요." }, { status: 404 });
});
