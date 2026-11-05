import { connection } from "next/server";

import { getApp, uninstallApp } from "@os-playground/kernel";

type Params = { params: Promise<{ id: string }> };

/** 설치한 앱 하나와 그 앱 지우기 */
export async function GET(_request: Request, { params }: Params): Promise<Response>
{
    await connection();

    const app = getApp((await params).id);

    return app === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(app);
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response>
{
    return uninstallApp((await params).id) ? new Response(null, { status: 204 }) : Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 });
}
