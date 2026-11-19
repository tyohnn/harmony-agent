import { connection } from "next/server";

import { appCatalog } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 조직이 설치한 앱마다 앱 카드의 값(2026-11-18): 이름 · 로고의 자리 · 그 앱이 모델에 내놓는 도구의 이름 · 앱에 든 스킬의 이름 · 앱 서버의 주소.
 * 에이전트 정의의 「앱」 칸과 원본 보기가 읽는다.
 *
 * ⚠ 도구는 앱 서버의 목록을 호출한 사람의 연결로 읽는다. 닿지 않거나 연결하지 않은 앱은 도구가 비고 `toolsRead: false` 다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await appCatalog(kernel));
});
