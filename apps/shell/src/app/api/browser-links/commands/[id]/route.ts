import { Option, Schema } from "effect";
import { connection } from "next/server";

import { answerBrowserCommand, browserLinkValid, kernelEnv } from "@os-playground/kernel";

import { bearerOf, UNAUTHORIZED } from "../../../_lib/browserLinkToken";

/**
 * 확장이 명령에 답한다(2026-11-09). 그 열쇠가 꺼낸 명령에 처음 온 답만 받고(202), 남의 명령 · 두 번째 답 · 끝난 명령은 409 다.
 *
 * ⚠ 쿠키 없이 연결 코드(잇기 열쇠)만 본다. 열쇠가 맞을 때만 본문을 읽는다. 답의 몸은 JSON 객체 하나이고 1MB(바이트)를 넘으면 받지 않는다.
 */
const Body = Schema.Struct({ result: Schema.Record(Schema.String, Schema.Unknown) });

const LIMIT = 1024 * 1024;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    await connection();

    const { id } = await params;
    const token = bearerOf(request);
    const store = kernelEnv().store;

    // ⚠ 열쇠를 먼저 본다. 열쇠 없는 요청의 본문은 읽지 않는다(보안 리뷰 2026-11-09). 크기는 글자 수가 아니라 바이트로 잰다
    if (!await browserLinkValid(token, store))
    {
        return Response.json(UNAUTHORIZED, { status: 401 });
    }

    if (Number(request.headers.get("content-length") ?? "0") > LIMIT)
    {
        return Response.json({ error: "답이 너무 커요." }, { status: 413 });
    }

    const bytes = await request.arrayBuffer();

    if (bytes.byteLength > LIMIT)
    {
        return Response.json({ error: "답이 너무 커요." }, { status: 413 });
    }

    const text = new TextDecoder().decode(bytes);

    const parsed: unknown = (() =>
    {
        try
        {
            return JSON.parse(text);
        }
        catch
        {
            return null;
        }
    })();
    const body = Schema.decodeUnknownOption(Body)(parsed);

    if (Option.isNone(body))
    {
        return Response.json({ error: "답의 모양이 맞지 않아요." }, { status: 400 });
    }

    const answered = await answerBrowserCommand(token, id, body.value.result, store);

    switch (answered)
    {
        case "unauthorized":
            return Response.json(UNAUTHORIZED, { status: 401 });
        case "ignored":
            return Response.json({ error: "이미 끝났거나 이 브라우저의 명령이 아니에요." }, { status: 409 });
        case "accepted":
            return new Response(null, { status: 202 });
    }
}
