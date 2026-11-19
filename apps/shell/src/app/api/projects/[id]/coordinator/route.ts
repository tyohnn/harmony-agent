import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { setProjectCoordinator } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 코디네이터를 바꾼다. 함께하는 팀의 에이전트나 초대한 에이전트 가운데서 선택하고, 비우지는 못한다.
 *
 * ⚠ 프로젝트를 만든 사람이 아니면 403 · `reason: "view-only"` 다(보안 리뷰 2026-11-06 · 2026-11-18).
 * ⚠ 사람을 선택하거나 그 밖의 에이전트를 선택하면 400 이다. 팀 밖의 에이전트를 맡기려면 먼저 초대한다.
 */
const Body = Schema.Struct({ coordinator: Actor });

export const PUT = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "코디네이터를 선택해 주세요." }, { status: 400 });
    }

    const project = await setProjectCoordinator((await params).id, body.value.coordinator, kernel);

    if (project === "view-only")
    {
        return Response.json({ error: "프로젝트를 만든 사람만 코디네이터를 바꿀 수 있어요.", reason: "view-only" }, { status: 403 });
    }

    if (project === "human")
    {
        return Response.json({ error: "코디네이터는 에이전트만 맡을 수 있어요." }, { status: 400 });
    }

    if (project === "taken")
    {
        return Response.json({ error: "이 코디네이터는 다른 사람이 만든 프로젝트를 맡고 있어요. 다른 에이전트를 선택해 주세요." }, { status: 409 });
    }

    if (project === "outsider")
    {
        return Response.json({ error: "코디네이터는 프로젝트에 함께하는 에이전트 가운데서 선택해 주세요." }, { status: 400 });
    }

    return project === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json(project);
});
