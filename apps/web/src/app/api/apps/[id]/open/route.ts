import { connection } from "next/server";

import { openTarget } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 딥링크 「앱 열기」가 갈 곳(7c-4, ChatGPT 의 `?open_in_app` 에 해당). 이 조직에 설치했으면 새 세션에 넣을 첫 메시지을, 설치하지 않은 스토어의 앱이면
 * 그 슬러그를 준다. 세션은 열지 않는다(사람이 화면에서 연다).
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const prompt = new URL(request.url).searchParams.get("prompt") ?? undefined;

    return Response.json(await openTarget((await params).id, prompt, kernel));
});
