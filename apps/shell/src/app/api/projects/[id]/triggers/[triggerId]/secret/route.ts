import { Option, Schema } from "effect";

import { projectTriggerSecret } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../../_lib/viewOnly";

/**
 * 프로젝트 웹훅 줄의 서명 비밀(2026-11-18). 없으면 이때 만들고, `rotate` 면 새로 만들어 앞의 것을 덮는다. 고칠 수 있는 사람만 읽는다.
 *
 * ⚠ 없거나 볼 수 없는 줄 · 스케줄러 줄은 404, 고칠 수 없는 사람은 403 · `reason: "view-only"`(만든 사람만 다룬다) 다.
 */
type Params = { params: Promise<{ id: string; triggerId: string }> };

const Body = Schema.Struct({ rotate: Schema.optionalKey(Schema.Boolean) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const { id, triggerId } = await params;
    const secret = await projectTriggerSecret(id, triggerId, { rotate: Option.isSome(body) && body.value.rotate === true }, kernel);

    if (secret === "missing")
    {
        return Response.json({ error: "웹훅이 없어요." }, { status: 404 });
    }

    return secret === "view-only" ? viewOnlyResponse("웹훅 비밀을 볼") : Response.json(secret);
});
