import { Option, Schema } from "effect";

import { sendMessage } from "@os-playground/kernel";

/** 세션에 이어 말한다. 도는 차례가 있으면 409, 세션이 없으면 404 다 */
const Body = Schema.Struct({ text: Schema.String });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.text.trim() === "")
    {
        return Response.json({ error: "보낼 말을 적어 주세요." }, { status: 400 });
    }

    switch (sendMessage(id, body.value.text.trim()))
    {
        case "sent":
            return new Response(null, { status: 202 });
        case "busy":
            return Response.json({ error: "도는 차례가 끝난 뒤에 보내 주세요." }, { status: 409 });
        case "missing":
            return Response.json({ error: "세션이 없어요." }, { status: 404 });
    }
}
