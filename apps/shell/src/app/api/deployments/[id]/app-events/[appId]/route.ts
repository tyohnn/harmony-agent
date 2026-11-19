import { Option, Schema } from "effect";

import { subscribeAppEvents, unsubscribeAppEvents, type AppEventsFailure } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 앱 하나가 이 배포를 실행하는 MCP Events 구독. `PUT` 은 선택한 이벤트로 구독하거나 바꾸고, `DELETE` 는 끊는다.
 *
 * ⚠ 구독하는 동안 앱이 이 창의 콜백(`/api/apps/<앱>/events/<구독>`)에 확인 요청을 보낸다. 그래서 창의 바깥 주소(`OS_PUBLIC_URL`)가
 *    앱에서 닿는 주소여야 한다.
 */
const Body = Schema.Struct({ events: Schema.Array(Schema.String) });

type Params = { params: Promise<{ id: string; appId: string }> };

const FAILURES: Readonly<Record<AppEventsFailure, { readonly status: number; readonly error: string }>> = {
    "missing-app": { status: 404, error: "설치한 앱이 아니에요." },
    "missing-deployment": { status: 404, error: "배포가 없어요." },
    permission: { status: 403, error: "설치할 때 배포 실행 권한을 받지 않은 앱이에요." },
    archived: { status: 409, error: "보관한 배포는 구독할 수 없어요." },
    managed: { status: 409, error: "하모니는 바꿀 수 없어요." },
    "view-only": { status: 403, error: "프로젝트를 만든 사람만 이 배포의 앱 이벤트를 바꿀 수 있어요." },
    empty: { status: 400, error: "받을 이벤트를 하나 이상 선택해 주세요." },
    "unknown-event": { status: 400, error: "앱이 보내지 않는 이벤트예요. 목록을 다시 불러와 주세요." },
    unsupported: { status: 422, error: "이벤트를 보내지 않는 앱이에요." },
    unreachable: { status: 502, error: "앱에 연결하지 못했어요. 잠시 뒤 다시 해 주세요." },
    callback: { status: 502, error: "앱이 이 창의 주소를 확인하지 못했어요. 앱에서 닿는 주소인지 확인해 주세요." },
    invalid: { status: 502, error: "앱이 구독 요청을 받지 않았어요." },
    forbidden: { status: 403, error: "앱이 구독을 허락하지 않았어요." },
    rejected: { status: 502, error: "앱이 구독을 거절했어요. 잠시 뒤 다시 해 주세요." },
};

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: FAILURES.empty.error, reason: "empty" }, { status: 400 });
    }

    const { id, appId } = await params;
    const result = await subscribeAppEvents(appId, id, body.value.events, kernel);

    if (!result.ok)
    {
        const failure = FAILURES[result.reason];

        return Response.json({ error: failure.error, reason: result.reason }, { status: failure.status });
    }

    return Response.json(result.value);
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, appId } = await params;
    const result = await unsubscribeAppEvents(appId, id, kernel);

    if (result === "view-only")
    {
        return Response.json({ error: FAILURES["view-only"].error, reason: "view-only" }, { status: FAILURES["view-only"].status });
    }

    return result === undefined ? Response.json({ error: "구독하지 않은 앱이에요." }, { status: 404 }) : Response.json(result);
});
