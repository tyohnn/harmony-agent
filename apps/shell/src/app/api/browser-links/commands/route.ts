import { connection } from "next/server";

import { kernelEnv, LONG_POLL_MS, nextBrowserCommand } from "@os-playground/kernel";

import { bearerOf, UNAUTHORIZED } from "../../_lib/browserLinkToken";

/**
 * 확장이 다음 명령을 묻는다(2026-11-09, 긴 폴링). 기다리는 명령이 있으면 바로 `{ command }`, 없으면 `?wait=` 밀리초(25초까지) 뒤 `{ command: null }` 이다.
 *
 * ⚠ 사람의 쿠키 없이 들어온다. 잇기 열쇠(`Authorization: Bearer osb_…`)만 보고, 맞지 않거나 거둔 열쇠면 401 이다.
 * ⚠ 명령에는 조직 · 세션 · 사람의 번호를 싣지 않는다(`OutgoingCommand`). 확장은 그것을 알 까닭이 없다.
 */
export async function GET(request: Request): Promise<Response>
{
    await connection();

    const wait = Number(new URL(request.url).searchParams.get("wait") ?? "0");
    const next = await nextBrowserCommand(bearerOf(request), Number.isFinite(wait) ? wait : 0, kernelEnv().store);

    if (next === "unauthorized")
    {
        return Response.json(UNAUTHORIZED, { status: 401 });
    }

    return Response.json({ command: next ?? null, waitMs: LONG_POLL_MS }, { headers: { "Cache-Control": "no-store" } });
}
