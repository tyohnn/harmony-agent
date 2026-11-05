import { connection } from "next/server";

import { appMemory, appMemoryWrite } from "@os-playground/kernel";

import { answer, bodyOf, callerOf, type SessionParams } from "../../../../../_lib/appApi";

/**
 * 앱 API · 메모리(9단계). 앱을 부른 배포의 메모리. `GET` 은 목록(`?path=` 를 주면 파일 하나)이고 `memory.read` 가, `PUT` 은
 * `{ path, content }`(지우려면 `content: null`)로 앱 폴더(`apps/<앱>/`)에 쓰고 `memory.write` 가 허용한다.
 */
export async function GET(request: Request, context: SessionParams): Promise<Response>
{
    await connection();

    return answer(await appMemory(await callerOf(request, context), new URL(request.url).searchParams.get("path") ?? undefined));
}

export async function PUT(request: Request, context: SessionParams): Promise<Response>
{
    return answer(await appMemoryWrite(await callerOf(request, context), await bodyOf(request)));
}
