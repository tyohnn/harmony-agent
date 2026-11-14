import { Option, Schema } from "effect";

import { saveAppKey } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 설치한 앱에 API 키를 넣는다(7c-1). 키는 금고에 봉인하고 답에 싣지 않는다. 삭제하려면 「연결 끊기」(`DELETE /api/apps/[id]/oauth`)를 호출한다.
 *
 * ⚠ 키는 조직 공개 줄에 둔다(설치한 앱의 카드와 같은 주인). 그 연결을 맺을 수 없는 사람이면 403 이다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ key: Schema.String });

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));
    const saved = await saveAppKey((await params).id, Option.isSome(body) ? body.value.key : undefined, kernel);

    return saved.ok ? Response.json({ ok: true }) : Response.json({ error: saved.reason }, { status: saved.status });
});
