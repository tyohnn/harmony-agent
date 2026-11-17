import { connection } from "next/server";

import { listApps, toolPermissionsOfTenant } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 조직의 모든 설치한 앱의 도구 권한(2026-11-08). 에이전트 화면이 MCP 서버 줄마다 조직 한계를 한 번에 읽는다. 앱마다 이름 · 서버 주소 · 정한 정책을 담는다.
 *
 * ⚠ 정하지 않은 도구는 담지 않는다. 읽기는 조직의 누구나 한다.
 */
export const GET = asPerson(async (_request, _context: object, kernel): Promise<Response> =>
{
    await connection();

    const [apps, policies] = await Promise.all([listApps(kernel), toolPermissionsOfTenant(kernel)]);

    return Response.json({ apps: apps.map((app) => ({ appId: app.id, name: app.name, url: app.server.url, policies: policies[app.id] ?? {} })) });
});
