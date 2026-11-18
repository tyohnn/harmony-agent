import { connection } from "next/server";

import { triggerEventChoices } from "@os-playground/kernel";

import { EVENT_LIST_FAILURE } from "@/lib/appEvents";

import { asPerson } from "../../../_lib/kernel";

/**
 * 설치한 앱이 보내는 이벤트(2026-11-18). 에이전트 정의의 앱 이벤트 트리거가 앱을 고르면 읽어 이벤트 이름을 고른다. 웹훅으로 받는 이름만 설명과 함께 싣는다.
 *
 * ⚠ 그 조직이 설치한 앱만 읽는다. 설치하지 않은 앱 404, 이벤트를 보내지 않는 앱 409, 닿지 않는 앱 502 이고 몸의 `error` 가 그 이유다.
 * ⚠ 에이전트 실행 권한이 없는 앱도 목록은 200 으로 싣고 `canWake: false` 로 알린다. 그 권한이 없으면 줄을 켤 때 막힌다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const choices = await triggerEventChoices(id, kernel);

    if (!choices.ok)
    {
        const failure = EVENT_LIST_FAILURE[choices.reason];

        return Response.json({ error: failure.error, reason: choices.reason }, { status: failure.status });
    }

    return Response.json({ events: choices.events, canWake: choices.canWake });
});
