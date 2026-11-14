import { connection } from "next/server";

import { githubStatus, removeGithubInstall } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 조직의 깃허브 앱 설치(2026-11-08). 깃허브 앱이 켜졌는지 · 조직의 설치 · 호출한 사람이 설치를 붙이고 풀 수 있는지(소유자)를 준다. `DELETE` 는 우리 쪽 설치를 푼다.
 *
 * ⚠ 깃허브에 설치된 앱 자체는 사람이 깃허브에서 푼다. 여기서 풀면 이 조직이 그 설치를 쓰지 않을 뿐이다.
 */
export const GET = asPerson(async (_request, _context: object, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await githubStatus(kernel));
});

export const DELETE = asPerson(async (_request, _context: object, kernel): Promise<Response> =>
{
    const removed = await removeGithubInstall(kernel);

    return removed === "forbidden" ? Response.json({ error: "조직 소유자만 연결을 끊을 수 있어요." }, { status: 403 }) : Response.json({ removed: removed === "removed" });
});
