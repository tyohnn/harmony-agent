import { connection } from "next/server";

import { decodeEnvironmentDraft } from "@os-playground/agents";
import { createEnvironment, listEnvironments } from "@os-playground/kernel";

import { environmentWritten } from "../_lib/environments";
import { asPerson } from "../_lib/kernel";

/**
 * 환경의 목록과 만들기(Managed Agents 의 `GET` · `POST /v1/environments`). 목록은 호출한 사람이 만든 환경만 만든 차례로 싣고, 그 사람의 기본 환경이 없으면
 * 이때 선다. 만든 환경은 만든 사람의 것이다(2026-11-19). 조직 소유자도 남의 환경은 보지 못한다.
 *
 * ⚠ 본문은 이름 · 설명 · Managed Agents 의 `config` · 우리 칸 `computer` 다. 모양이 다르면 400 이고, 검사(패키지와 패키지 관리자 허용,
 *    호스트 모양 등)에 걸리면 400 과 `issues` 다. Managed Agents 가 400 으로 막는 자리를 그대로 따른다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await listEnvironments(kernel));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const draft = decodeEnvironmentDraft(await request.json().catch(() => null));

    if (draft === undefined)
    {
        return Response.json({ error: "환경을 저장하지 못했어요. 이름과 설정을 다시 확인해 주세요." }, { status: 400 });
    }

    const written = await createEnvironment(draft, kernel);

    return environmentWritten(written, 201);
});
