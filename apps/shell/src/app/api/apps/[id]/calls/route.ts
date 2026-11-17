import { connection } from "next/server";

import { appCalls, getApp } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 앱이 한 일(9단계). 조직의 사람이 그 앱이 언제 무엇을 호출했고 어떻게 답받았는지 본다. 최근 것이 앞이고 100줄까지다.
 *
 * ⚠ 기록에는 내용이 없고 대상(경로 · 공간 · 도구 이름)만 있다. 내용은 메모리와 드라이브의 버전에서 읽는다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;

    return (await getApp(id, kernel)) === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(await appCalls(id, kernel));
});
