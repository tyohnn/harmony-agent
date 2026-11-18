import { connection } from "next/server";

import { projectTriggers } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 프로젝트의 트리거(2026-11-18). 스케줄러 · 웹훅 줄마다 어느 에이전트를 무슨 말로 실행할지와, 호출한 사람이 고칠 수 있는지(`editable`)를 준다.
 * 줄은 에이전트를 프로젝트에 더할 때 그 에이전트 정의의 트리거에서 복사된다. 웹훅의 비밀은 싣지 않는다(`…/[triggerId]/secret`).
 *
 * ⚠ 없거나 볼 수 없는 프로젝트는 404 다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const view = await projectTriggers((await params).id, kernel);

    return view === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json(view);
});
