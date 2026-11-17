import { Schema } from "effect";

import { submitSkillToStore } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 독립 스킬을 스토어에 올린다(2026-11-10). 조직 소유자만 올리고, 지금 버전의 텍스트 파일이 심사 줄로 선다. 심사자가 게시하면 모든 조직의 탐색에 선다.
 * 본문 `{ categories?: string[] }` 는 표 밖의 값을 버리고 네 개까지 둔다.
 */
const Body = Schema.Struct({ categories: Schema.optionalKey(Schema.Array(Schema.String)) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));

    if (body._tag === "None")
    {
        return Response.json({ error: "카테고리는 문자열 목록으로 보내 주세요." }, { status: 400 });
    }

    const made = await submitSkillToStore((await params).id, body.value.categories ?? [], kernel);

    return made.ok ? Response.json({ id: made.value.id, status: made.value.status }, { status: 201 }) : Response.json({ error: made.reason }, { status: made.status });
});
