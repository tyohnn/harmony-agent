import { Option, Schema } from "effect";

import { openProjectFromTemplate, personOf } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 팀이 실행되는 템플릿으로 프로젝트 열기. 그 팀이 연 팀이 되고 코디네이터는 팀 코디네이터이며, 프로젝트 공간에 폴더와 템플릿 파일이 서고 첫 메시지가 있으면
 * 프로젝트 채널 본문에 서서 코디네이터의 채널 세션이 받는다(`openProjectFromTemplate`). `threadId` 는 그 메시지(스레드의 뿌리)의 번호다.
 *
 * ⚠ 템플릿 파일을 쓰는 사람은 창의 사람이다. 그 프로젝트 공간에 쓸 수 없으면 403 이다.
 * ⚠ 템플릿 없이 만든 팀이거나 팀 코디네이터가 없는 팀이면 409 다. 프로젝트의 코디네이터를 맡을 에이전트가 없기 때문이다.
 */
const Body = Schema.Struct({ name: Schema.String });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
    }

    const opened = await openProjectFromTemplate((await params).id, body.value.name, personOf(kernel)?.userId ?? "", kernel);

    switch (opened.kind)
    {
        case "opened":
            return Response.json({ id: opened.project.id, files: opened.files, ...(opened.threadId === undefined ? {} : { threadId: opened.threadId }) }, { status: 201 });
        case "unknown_team":
            return Response.json({ error: "팀이 없어요." }, { status: 404 });
        case "no_template":
            return Response.json({ error: "템플릿으로 만든 팀이 아니에요." }, { status: 409 });
        case "no_lead":
            return Response.json({ error: "팀 코디네이터를 정하면 템플릿으로 프로젝트를 열 수 있어요." }, { status: 409 });
        case "denied":
            return Response.json({ error: "이 팀의 프로젝트 공간에 쓸 수 있는 사람만 열 수 있어요." }, { status: 403 });
        case "coordinator_taken":
            return Response.json({ error: "팀 코디네이터가 다른 사람이 만든 프로젝트를 맡고 있어서 이 템플릿으로 열 수 없어요." }, { status: 409 });
    }
});
