import { connection } from "next/server";

import { installApp, listApps } from "@os-playground/kernel";

/**
 * 설치한 앱의 목록과 앱 설치. 설치는 매니페스트(앱 번호 · 이름 · MCP 서버 주소 · 웹훅 · 권한)를 받는다.
 *
 * ⚠ 같은 번호로 다시 설치하면 매니페스트를 바꾼다. 로그인이 없는 창이라 누구나 설치한다(`apps/shell/CLAUDE.md`).
 */
export async function GET(): Promise<Response>
{
    await connection();

    return Response.json(listApps());
}

export async function POST(request: Request): Promise<Response>
{
    const result = installApp(await request.json().catch(() => null));

    return result.ok ? Response.json(result.manifest, { status: 201 }) : Response.json({ error: result.reason }, { status: 400 });
}
