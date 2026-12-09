import { addCustomConnector } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 커스텀 커넥터 추가(2026-11-18). 「추가 ▾」의 「커스텀 커넥터 추가」가 부른다. 본문은 `{ url, name? }` 이고 원격 MCP 서버의 https 주소만 받는다.
 * 답은 앱 번호와 서버를 두드려 읽은 인증(`auth`: `none` · `oauth` · `unknown`)이고, 화면은 `oauth` 일 때만 곧바로 로그인으로 간다.
 */
export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const added = await addCustomConnector(await request.json().catch(() => null), kernel);

    return added.ok ? Response.json({ appId: added.appId, auth: added.auth }, { status: 201 }) : Response.json({ error: added.reason }, { status: added.status });
});
