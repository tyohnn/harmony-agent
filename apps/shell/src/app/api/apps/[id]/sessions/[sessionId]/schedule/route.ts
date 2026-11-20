import { appSchedule } from "@os-playground/kernel";

import { asApp, bodyOf, callerOf, type SessionParams } from "../../../../../_lib/appApi";

/**
 * 앱 API · 재실행(9단계). `{ at, note? }` 로 앱을 호출한 고용한 에이전트를 30일 안의 정한 때에 한 번 실행한다. `schedule` 이 허용하고, 받으면 201 이다.
 * 메모는 실행한 세션에 파일(`app-schedule.json`)로 붙고 말이 되지 않는다.
 */
export async function POST(request: Request, context: SessionParams): Promise<Response>
{
    const caller = await callerOf(request, context);

    const body = await bodyOf(request);

    return asApp(caller, async (kernel) => appSchedule(caller, body, kernel));
}
