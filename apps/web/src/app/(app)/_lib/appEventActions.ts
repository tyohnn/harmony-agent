"use server";

import { GET as eventsGet } from "@/app/api/apps/[id]/events/route";
import { AppEventList } from "@/lib/appEvents";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 고를 때 읽는 앱의 이벤트(Server Action, 2026-11-18). 에이전트 정의의 앱 이벤트 트리거가 앱을 고르면 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 앱 서버를 부르는 느린 읽기라 첫 그림에 싣지 않는다. 창구의 처리기를 그대로 호출해 관문(`asPerson`)과 커널의 판정이 창구와 한 길이다.
 * ⚠ 읽기만 하므로 다시 그리지 않는다.
 */
export async function appEventsAction(appId: string): Promise<Sent<AppEventList>>
{
    return readRoute(AppEventList, eventsGet, paths.appEventsApi(appId), { params: { id: appId } });
}
