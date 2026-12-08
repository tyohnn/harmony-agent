import { connection } from "next/server";
import { Option, Schema } from "effect";

import { coordinatorLines, getProject, projectThreads, updateProject } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { viewOnlyResponse } from "../../_lib/viewOnly";

/** 프로젝트 하나. 스레드 목록과 코디네이터의 대화를 함께 돌려준다 */
const Patch = Schema.Struct({ name: Schema.optionalKey(Schema.String), pinned: Schema.optionalKey(Schema.Boolean) });

type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const project = await getProject((await params).id, kernel);

    if (project === undefined)
    {
        return Response.json({ error: "프로젝트가 없어요." }, { status: 404 });
    }

    const threads = await projectThreads(project.id, kernel);

    return Response.json({ project, threads, lines: coordinatorLines(project, threads) });
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "고칠 것의 형식이 맞지 않아요." }, { status: 400 });
    }

    const project = await updateProject((await params).id, body.value, kernel);

    if (project === "view-only")
    {
        return viewOnlyResponse("이름을 바꾸거나 고정할");
    }

    return project === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json(project);
});
