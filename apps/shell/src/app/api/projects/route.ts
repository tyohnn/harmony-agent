import { connection } from "next/server";
import { Option, Schema } from "effect";

import { createProject, listProjects } from "@os-playground/kernel";

/** 프로젝트 목록과 새 프로젝트 */
const Body = Schema.Struct({ name: Schema.String });

export async function GET(): Promise<Response>
{
    await connection();

    return Response.json((await listProjects()).map(({ messages: _messages, ...project }) => project));
}

export async function POST(request: Request): Promise<Response>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
    }

    return Response.json(await createProject(body.value.name), { status: 201 });
}
