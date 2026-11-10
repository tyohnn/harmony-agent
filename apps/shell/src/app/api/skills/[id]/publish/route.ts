import { Schema } from "effect";

import { submitSkillToStore } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 독립 스킬을 스토어에 올린다(2026-11-10). 조직 소유자만 올리고, 지금 판의 글 파일이 심사 줄로 선다. 심사자가 게시하면 모든 조직의 탐색에 선다.
 * 본문 `{ categories?: string[] }` 는 표 밖의 값을 버리고 네 개까지 둔다.
 */
const Body = Schema.Struct({ categories: Schema.optionalKey(Schema.Array(Schema.String)) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownSync(Body)(await request.json().catch(() => ({})));
    const made = await submitSkillToStore((await params).id, body.categories ?? [], kernel);

    return made.ok ? Response.json({ id: made.value.id, status: made.value.status }, { status: 201 }) : Response.json({ error: made.reason }, { status: made.status });
});
