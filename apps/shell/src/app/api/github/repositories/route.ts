import { connection } from "next/server";

import { listInstalledRepositories } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 조직의 깃허브 앱 설치가 닿는 저장소(2026-11-08). 환경 양식의 「저장소」 칸이 선택한다. 조직의 누구나 읽는다.
 *
 * ⚠ 상태(`kind`)를 그대로 담는다: 꺼짐 · 설치 없음 · 깃허브에서 풀림 · 깃허브가 답하지 않음 · 목록.
 */
export const GET = asPerson(async (_request, _context: object, kernel): Promise<Response> =>
{
    await connection();

    const listed = await listInstalledRepositories(kernel);

    return Response.json(listed.kind === "listed" ? { kind: "listed", account: listed.installation.account, repositories: listed.repositories } : { kind: listed.kind });
});
