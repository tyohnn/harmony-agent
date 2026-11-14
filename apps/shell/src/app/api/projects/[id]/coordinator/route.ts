import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { setProjectCoordinator } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 코디네이터를 바꾼다. 함께하는 팀의 에이전트나 초대한 에이전트 가운데서 선택하고, 비우지는 못한다.
 *
 * ⚠ 그 프로젝트 공간에 쓸 수 없는 사람(볼 수만 있는 사람)은 403 이다(보안 리뷰 2026-11-06).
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

    if (project === "not-member")
    {
        return Response.json({ error: "이 프로젝트에 함께하는 사람만 코디네이터를 바꿀 수 있어요.", reason: "not-member" }, { status: 403 });
    }

    if (project === "human")
    {
        return Response.json({ error: "코디네이터는 에이전트만 맡을 수 있어요." }, { status: 400 });
    }

    if (project === "outsider")
    {
        return Response.json({ error: "코디네이터는 프로젝트에 함께하는 에이전트 가운데서 선택해 주세요." }, { status: 400 });
    }

    return project === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json(project);
});
