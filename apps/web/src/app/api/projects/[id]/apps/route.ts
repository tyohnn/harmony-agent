import { connection } from "next/server";

import { projectMakerApps } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 프로젝트의 앱(2026-11-19). 프로젝트를 만든 사람이 추가한 앱의 번호와 이름이다. 프로젝트의 턴은 그 사람의 앱으로 돌아, 오른쪽 「앱」 탭은 보는 사람이 아니라
 * 이 목록으로 에이전트마다의 앱을 짓는다.
 *
 * ⚠ 그 사람의 연결 상태는 싣지 않는다. 상태는 만든 사람이 자기 연결(`GET /api/connections`)로 본다.
 * ⚠ 없거나 볼 수 없는 프로젝트는 404 다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const apps = await projectMakerApps((await params).id, kernel);

    return apps === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json({ apps });
});
