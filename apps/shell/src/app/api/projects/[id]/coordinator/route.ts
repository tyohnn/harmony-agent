import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { setProjectCoordinator } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 진행 담당을 바꾸거나 비운다(`coordinator: null`). 함께하는 팀의 팀원이나 초대한 이 가운데서 고른다.
 *
 * ⚠ 그 밖의 이를 고르면 400 이다. 팀 밖의 이를 맡기려면 먼저 초대한다.
 */
const Body = Schema.Struct({ coordinator: Schema.NullOr(Actor) });

export const PUT = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "진행 담당을 골라 주세요." }, { status: 400 });
    }

    const project = await setProjectCoordinator((await params).id, body.value.coordinator, kernel);

    if (project === "outsider")
    {
        return Response.json({ error: "진행 담당은 프로젝트에 함께하는 사람이나 배포 가운데서 골라 주세요." }, { status: 400 });
    }

    return project === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json(project);
});
