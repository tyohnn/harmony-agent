import { connection } from "next/server";

import { revokeShare, widgetSandbox, widgetShare } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { pageOrigin } from "../../_lib/pageOrigin";
import { shareResponse } from "../../_lib/shares";

/**
 * 공유한 앱 화면 하나(2026-11-10, 3a). `GET` 은 같은 조직의 누구에게나 복사본과 그 화면을 띄울 샌드박스 프록시 주소를 주고, `DELETE` 는 공유를 끝낸다
 * (만든 사람과 조직 소유자만, 남이면 403).
 *
 * ⚠ DB 만 읽고 앱 서버를 호출하지 않는다. 다른 조직의 공유는 404 다. 프록시 주소는 이 창의 출처를 부모로 서명한다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const outcome = await widgetShare(id, kernel);

    return outcome.ok
        ? Response.json({ share: outcome.value, sandbox: widgetSandbox(outcome.value.snapshot.appId, outcome.value.snapshot.resource.meta, pageOrigin(request)) })
        : shareResponse(outcome);
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;

    return shareResponse(await revokeShare(id, kernel));
});
