import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { getProject, inviteToProject } from "@os-playground/kernel";

/**
 * 함께하는 팀 밖의 사람이나 배포를 프로젝트에 따로 초대한다. 초대한 이는 그 프로젝트 공간을 읽고 쓰고, 진행 담당으로 고를 수 있다.
 *
 * ⚠ 조직 밖의 사람이나 없는 배포는 초대하지 않는다(400).
 */
const Body = Schema.Struct({ invitee: Actor });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "초대할 사람이나 배포를 골라 주세요." }, { status: 400 });
    }

    if (await getProject(id) === undefined)
    {
        return Response.json({ error: "프로젝트가 없어요." }, { status: 404 });
    }

    const project = await inviteToProject(id, body.value.invitee);

    return project === undefined ? Response.json({ error: "조직의 사람이나 배포만 초대할 수 있어요." }, { status: 400 }) : Response.json(project, { status: 201 });
}
