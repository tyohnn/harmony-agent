import { connection } from "next/server";

import { clearLinkDefault, linkDefaultsOf } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 「항상 이 앱으로 열기」를 모아 보고 삭제한다(2026-11-06). `GET` 은 호출한 사람의 줄을, `DELETE ?key=` 는 그 사람의 줄 하나를 삭제한다.
 *
 * ⚠ 그 사람의 줄만 다룬다. 다른 사람의 줄은 키를 알아도 삭제하지 못하고(404), 판정은 커널(`link-defaults.ts`)이 한다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json({ rows: await linkDefaultsOf(kernel) });
});

export const DELETE = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const key = new URL(request.url).searchParams.get("key") ?? "";

    if (key === "" || !(await clearLinkDefault(key, kernel)))
    {
        return Response.json({ error: "삭제할 설정을 찾지 못했어요." }, { status: 404 });
    }

    return Response.json({ removed: true });
});
