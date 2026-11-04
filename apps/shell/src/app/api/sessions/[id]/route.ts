import { connection } from "next/server";
import { Option, Schema } from "effect";

import { deleteSession, renameSession, sessionSummary, setSessionFlags } from "@os-playground/kernel";

/** 세션 하나의 꼬리표. 이름 바꾸기 · 보관 · 고정 · 지우기 */
const Patch = Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    archived: Schema.optionalKey(Schema.Boolean),
    pinned: Schema.optionalKey(Schema.Boolean),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params): Promise<Response>
{
    await connection();

    const summary = await sessionSummary((await params).id);

    return summary === undefined ? Response.json({ error: "세션이 없어요." }, { status: 404 }) : Response.json(summary);
}

export async function PATCH(request: Request, { params }: Params): Promise<Response>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "고칠 것의 모양이 맞지 않아요." }, { status: 400 });
    }

    const renamed = body.value.title === undefined || await renameSession(id, body.value.title);
    const flagged = (body.value.archived === undefined && body.value.pinned === undefined) || await setSessionFlags(id, {
        ...(body.value.archived === undefined ? {} : { archived: body.value.archived }),
        ...(body.value.pinned === undefined ? {} : { pinned: body.value.pinned }),
    });

    return renamed && flagged ? new Response(null, { status: 204 }) : Response.json({ error: "세션이 없어요." }, { status: 404 });
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response>
{
    return await deleteSession((await params).id) ? new Response(null, { status: 204 }) : Response.json({ error: "세션이 없어요." }, { status: 404 });
}
