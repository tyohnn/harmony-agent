import { connection } from "next/server";

import { appDriveList, appDriveRead, appDriveSpaces, appDriveWrite } from "@os-playground/kernel";

import { asApp, bodyOf, callerOf, type SessionParams } from "../../../../../_lib/appApi";

/**
 * 앱 API · 드라이브(9단계). 앱을 호출한 배포된 에이전트의 자격으로 판정받는다.
 *
 * | 요청 | 무엇 | 권한 |
 * |---|---|---|
 * | `GET` | 읽을 수 있는 공간(글 번호 · 이름 · 쓸 수 있는지) | `drive.read` |
 * | `GET ?space=` | 공간의 지금 파일 | `drive.read` |
 * | `GET ?space=&path=` | 파일 하나 | `drive.read` |
 * | `PUT { space, path, content, baseVersion? }` | 새 버전. 버전의 쓴 이는 앱이다 | `drive.write` |
 */
export async function GET(request: Request, context: SessionParams): Promise<Response>
{
    await connection();

    const caller = await callerOf(request, context);
    const query = new URL(request.url).searchParams;
    const space = query.get("space");
    const path = query.get("path");

    if (space === null)
    {
        return asApp(caller, async (kernel) => appDriveSpaces(caller, kernel));
    }

    return asApp(caller, async (kernel) => (path === null ? appDriveList(caller, space, kernel) : appDriveRead(caller, space, path, kernel)));
}

export async function PUT(request: Request, context: SessionParams): Promise<Response>
{
    const caller = await callerOf(request, context);

    const body = await bodyOf(request);

    return asApp(caller, async (kernel) => appDriveWrite(caller, body, kernel));
}
