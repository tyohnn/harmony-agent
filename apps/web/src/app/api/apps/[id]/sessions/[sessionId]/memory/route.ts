import { connection } from "next/server";

import { appMemory, appMemoryWrite } from "@os-playground/kernel";

import { asApp, bodyOf, callerOf, type SessionParams } from "../../../../../_lib/appApi";

/**
 * 앱 API · 메모리(9단계). 앱을 호출한 고용한 에이전트의 메모리. `GET` 은 목록(`?path=` 를 주면 파일 하나)이고 `memory.read` 가, `PUT` 은
 * `{ path, content }`(삭제하려면 `content: null`)로 앱 폴더(`apps/<앱>/`)에 쓰고 `memory.write` 가 허용한다.
 */
export async function GET(request: Request, context: SessionParams): Promise<Response>
{
    await connection();

    const caller = await callerOf(request, context);

    return asApp(caller, async (kernel) => appMemory(caller, new URL(request.url).searchParams.get("path") ?? undefined, kernel));
}

export async function PUT(request: Request, context: SessionParams): Promise<Response>
{
    const caller = await callerOf(request, context);

    const body = await bodyOf(request);

    return asApp(caller, async (kernel) => appMemoryWrite(caller, body, kernel));
}
