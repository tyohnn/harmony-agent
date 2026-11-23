import { Option, Schema } from "effect";

import { publishToMarket } from "@os-playground/kernel";

import { marketRefusalText } from "@/lib/agentMarket";

import { asPerson } from "../../../_lib/kernel";
import { ownMarketRow } from "../../../_lib/marketRow";

/**
 * 내 에이전트 정의의 지금 버전을 마켓플레이스에 올린다(2026-11-23). 본문 `{ categories }`. 올린 버전은 심사 중으로 서고, 심사를 통과해야 모든 조직에 선다
 * (커널의 `publishToMarket`). 앞서 통과한 버전은 새 버전의 심사 중에도 그대로 선다.
 *
 * ⚠ 남의 정의 · 하모니 · 없는 정의는 404, 보관한 정의와 이미 올린 버전은 409, 앱 칸이 없거나 스토어 앱이 아닌 앱을 쓰면 400(`apps` 에 빼야 할 앱)이다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ categories: Schema.optionalKey(Schema.Array(Schema.String)) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));

    if (Option.isNone(body))
    {
        return Response.json({ error: "분류를 골라 주세요." }, { status: 400 });
    }

    const published = await publishToMarket((await params).id, body.value.categories ?? [], kernel);

    if (published.ok)
    {
        return Response.json(ownMarketRow(published.listing), { status: 201 });
    }

    switch (published.reason)
    {
        case "missing":
            return Response.json({ error: marketRefusalText("missing") }, { status: 404 });
        case "archived":
        case "current":
            return Response.json({ error: marketRefusalText(published.reason) }, { status: 409 });
        case "apps-unset":
            return Response.json({ error: marketRefusalText("apps-unset"), reason: "apps-unset" }, { status: 400 });
        case "not-store":
            return Response.json({ error: marketRefusalText("not-store", published.apps), reason: "not-store", apps: published.apps }, { status: 400 });
    }
});
