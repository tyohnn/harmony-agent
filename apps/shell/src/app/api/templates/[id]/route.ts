import { connection } from "next/server";
import { Option, Schema } from "effect";

import { Template } from "@os-playground/agents";
import { getTemplate, saveTemplate, templateVersions } from "@os-playground/kernel";

import { invalid, NO_TEMPLATE } from "../../_lib/templates";
import { asPerson } from "../../_lib/kernel";

/**
 * 템플릿 하나. 지금 버전과 버전의 내력(내용째)을 함께 주고, 고치면 새 버전이 선다.
 *
 * ⚠ 고칠 때 `version` 을 주면 지금 버전과 다를 때 409 로 거절한다(누가 먼저 고쳤다). 바뀐 것이 없으면 지금 버전을 그대로 준다.
 * ⚠ 검사를 지나지 못하면 저장하지 않고 고칠 곳을 422 로 돌려준다.
 */
type Params = { params: Promise<{ id: string }> };

const Patch = Schema.Struct({ content: Template, version: Schema.optionalKey(Schema.Number) });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const template = await getTemplate(id, kernel);

    if (template === undefined)
    {
        return Response.json(NO_TEMPLATE, { status: 404 });
    }

    const versions = await templateVersions(id, kernel);

    return Response.json({
        template: { id: template.id, version: template.version, content: template.content, createdAt: template.createdAt, updatedAt: template.updatedAt },
        versions: versions.map((version) => ({ version: version.version, createdAt: version.createdAt, content: version.content })),
    });
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "템플릿의 형식이 맞지 않아요." }, { status: 400 });
    }

    const saved = await saveTemplate(body.value.content, { templateId: (await params).id, ...(body.value.version === undefined ? {} : { expectedVersion: body.value.version }) }, kernel);

    switch (saved.kind)
    {
        case "saved":
            return Response.json({ id: saved.template.id, version: saved.template.version });
        case "invalid":
            return invalid(saved.issues);
        case "conflict":
            return Response.json({ error: "그사이 다른 곳에서 고쳤어요. 새로 읽고 다시 고쳐 주세요." }, { status: 409 });
        case "unknown_template":
            return Response.json(NO_TEMPLATE, { status: 404 });
    }
});
