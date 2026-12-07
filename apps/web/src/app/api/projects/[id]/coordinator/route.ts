import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { setProjectCoordinator } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 코디네이터 바꾸기. 프로젝트의 코디네이터는 늘 하모니라(2026-11-17) 바꾸지 못하고 409 다. 없거나 볼 수 없는 프로젝트는 404 다.
 * 창구는 확장 · 앱 · e2e 가 부를 수 있어 지우지 않고 거절만 한다(`.claude/rules/data-fetching.md`).
 */
const Body = Schema.Struct({ coordinator: Actor });

export const PUT = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "코디네이터를 선택해 주세요." }, { status: 400 });
    }

    const result = await setProjectCoordinator((await params).id, body.value.coordinator, kernel);

    return result === undefined
        ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 })
        : Response.json({ error: "프로젝트의 코디네이터는 늘 하모니라 바꿀 수 없어요.", reason: "fixed" }, { status: 409 });
});
