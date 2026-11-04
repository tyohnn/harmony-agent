import { Option, Schema } from "effect";

import { startSession } from "@os-playground/kernel";

/**
 * 새 세션을 연다. 첫 말을 받아 커널에 넘기고 세션 번호를 돌려준다. 사건은 `events` 창구로 흘러나온다.
 *
 * ⚠ 로그인이 없다. 0~3단계의 창은 한 사람이 자기 컴퓨터에서 띄우는 서버다(`apps/shell/CLAUDE.md`).
 */
const Body = Schema.Struct({ prompt: Schema.String });

export async function POST(request: Request): Promise<Response>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.prompt.trim() === "")
    {
        return Response.json({ error: "보낼 말을 적어 주세요." }, { status: 400 });
    }

    return Response.json(startSession(body.value.prompt.trim()), { status: 201 });
}
