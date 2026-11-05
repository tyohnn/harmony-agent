import { connection } from "next/server";

import { getApp, removeApp } from "@os-playground/kernel";

type Params = { params: Promise<{ id: string }> };

/** 설치한 앱 하나와 그 앱 지우기. 지우기 전에 그 앱이 배포를 깨우던 이벤트 구독을 끊는다 */
export async function GET(_request: Request, { params }: Params): Promise<Response>
{
    await connection();

    const app = getApp((await params).id);

    return app === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(app);
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response>
{
    return (await removeApp((await params).id)) ? new Response(null, { status: 204 }) : Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 });
}
