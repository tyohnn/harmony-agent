import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { getProject, inviteToProject } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/**
 * 조직의 고용한 에이전트를 프로젝트에 더한다(화면의 「에이전트」 탭 · 「에이전트 추가」). 더한 고용한 에이전트는 그 프로젝트 공간을 읽고 쓰고, 하모니가 일을 맡긴다.
 *
 * ⚠ 사람을 들이는 길은 없다(2026-11-17, 프로젝트의 사람은 연 사람 한 명이다). 사람을 보내면 없는 길로 404 다.
 * ⚠ 없는 고용한 에이전트와 남이 고용한 에이전트는 400 이다(프로젝트에는 만든 사람이 고용한 에이전트만 더한다, 2026-11-20). 하모니는 이미 코디네이터라 409 다. 만든 사람이 아니면 403 · `reason: "view-only"` 다(2026-11-19).
 */
const Body = Schema.Struct({ invitee: Actor });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "더할 에이전트를 선택해 주세요." }, { status: 400 });
    }

    if (await getProject(id, kernel) === undefined)
    {
        return Response.json({ error: "프로젝트가 없어요." }, { status: 404 });
    }

    const project = await inviteToProject(id, body.value.invitee, kernel);

    if (project === "person")
    {
        return Response.json({ error: "프로젝트에는 사람을 초대할 수 없어요. 에이전트만 더할 수 있어요." }, { status: 404 });
    }

    if (project === "view-only")
    {
        return viewOnlyResponse("에이전트를 더할");
    }

    if (project === "managed")
    {
        return Response.json({ error: "하모니는 이미 이 프로젝트의 코디네이터예요." }, { status: 409 });
    }

    return project === undefined || project === "agent_missing"
        ? Response.json({ error: "내가 고용한 에이전트만 추가할 수 있어요." }, { status: 400 })
        : Response.json(project, { status: 201 });
});
