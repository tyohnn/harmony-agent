import { Option, Schema } from "effect";
import { connection } from "next/server";

import { setSharePolicy, sharePolicy } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { shareResponse } from "../../_lib/shares";

/**
 * 조직의 공유 설정(2026-11-11, 7단계). 구성원 누구나 읽고(`canChange` 는 소유자에게만 참), 바꾸기는 소유자만 한다(403).
 *
 * ⚠ 공개 링크를 막으면 커널이 그 조직의 모든 공개 링크를 걷는다. 다시 허용해도 옛 링크는 살아나지 않는다.
 */
const Body = Schema.Struct({ publicLinks: Schema.Boolean });

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return shareResponse(await sharePolicy(kernel));
});

export const PUT = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "공개 링크를 허용할지 선택해 주세요." }, { status: 400 });
    }

    const changed = await setSharePolicy(body.value, kernel);

    return changed.ok || changed.reason !== "forbidden"
        ? shareResponse(changed)
        : Response.json({ error: "조직 소유자만 공개 링크를 허용하거나 막을 수 있어요." }, { status: 403 });
});
