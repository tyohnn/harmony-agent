import { appNotify } from "@os-playground/kernel";

import { answer, appKernel, bodyOf, callerOf, type SessionParams } from "../../../../../_lib/appApi";

/** 앱 API · 알림(9단계). `{ title, body? }` 로 조직의 받은편지함에 알림 하나를 올린다. `notify` 가 허용하고, 올리면 201 이다 */
export async function POST(request: Request, context: SessionParams): Promise<Response>
{
    const caller = await callerOf(request, context);

    return answer(await appNotify(caller, await bodyOf(request), appKernel(caller)));
}
