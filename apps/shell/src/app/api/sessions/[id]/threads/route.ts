import { connection } from "next/server";
import { Option, Schema } from "effect";

import { dmThreadsOf, openDmThread } from "@os-playground/kernel";
import { TurnOptions } from "@os-playground/session";

import { asPerson } from "../../../_lib/kernel";

/**
 * DM 의 스레드(2026-11-08). 목록과, 사람이 제 DM 의 답에서 스레드 열기.
 *
 * ⚠ 볼 수 없는 DM · DM 이 아닌 세션은 404 다. 남의 DM 에는 열지 못하고 그것도 404 다(거절과 없음을 구분하지 않는다).
 * ⚠ `turn` 은 스레드를 연 DM 의 답의 차례(0 부터)이고, 본문에서 그 답 아래 「n 답글」로 선다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({
    text: Schema.String,
    turn: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))),
    options: Schema.optionalKey(TurnOptions),
    excerpts: Schema.optionalKey(Schema.Array(Schema.String)),
});

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const threads = await dmThreadsOf((await params).id, kernel);

    return threads === undefined ? Response.json({ error: "DM이 없어요." }, { status: 404 }) : Response.json(threads);
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.text.trim() === "")
    {
        return Response.json({ error: "보낼 메시지를 적어 주세요." }, { status: 400 });
    }

    const { text, turn, options, excerpts } = body.value;
    const opened = await openDmThread((await params).id, {
        text: text.trim(),
        ...(turn === undefined ? {} : { turn }),
        ...(options === undefined ? {} : { options }),
        ...(excerpts === undefined ? {} : { excerpts }),
    }, kernel);

    return opened === "missing" ? Response.json({ error: "DM이 없어요." }, { status: 404 }) : Response.json(opened, { status: 201 });
});
