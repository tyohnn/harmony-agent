import { connection } from "next/server";
import { Option, Schema } from "effect";

import { Template } from "@os-playground/agents";
import { exportTeam, listTemplates, saveTemplate } from "@os-playground/kernel";

import { invalid } from "../_lib/templates";
import { asPerson } from "../_lib/kernel";

/**
 * 템플릿 목록과 새 템플릿. 팀 번호(`teamId`)를 주면 그 팀을 뽑아(`exportTeam`) 버전 1 로 저장하고, 내용(`content`)을 주면 그대로
 * 저장한다(복제).
 *
 * ⚠ 뽑은 초안의 채울 칸 · 승인 자리 · 필요한 앱 · 프로젝트 템플릿은 비어 있다. 만든 사람이 상세에서 채우고 새 버전으로 저장한다.
 * ⚠ 검사를 지나지 못하면 저장하지 않고 고칠 곳을 422 로 돌려준다(팀원이 없는 팀 등).
 */
const Body = Schema.Union([Schema.Struct({ teamId: Schema.String }), Schema.Struct({ content: Template })]);

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const templates = await listTemplates(kernel);

    return Response.json([...templates]
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .map((template) => ({
            id: template.id,
            name: template.content.name,
            ...(template.content.description === undefined ? {} : { description: template.content.description }),
            version: template.version,
            members: template.content.members.length,
            updatedAt: template.updatedAt,
        })));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "템플릿으로 만들 팀을 선택해 주세요." }, { status: 400 });
    }

    const draft = "teamId" in body.value ? await exportTeam(body.value.teamId, kernel) : body.value.content;

    if (draft === undefined)
    {
        return Response.json({ error: "팀이 없어요." }, { status: 404 });
    }

    const saved = await saveTemplate(draft, {}, kernel);

    switch (saved.kind)
    {
        case "saved":
            return Response.json({ id: saved.template.id, version: saved.template.version }, { status: 201 });
        case "invalid":
            return invalid(saved.issues);
        case "conflict":
        case "unknown_template":
            return Response.json({ error: "저장하지 못했어요. 다시 해 주세요." }, { status: 409 });
    }
});
