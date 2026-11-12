"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { PATCH as sessionPatch } from "@/app/api/sessions/[id]/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 세션 꼬리표의 바꾸기(Server Action, 2026-11-12). 검색 창의 「고정」 · 「고정 해제」가 `useTransition` 안에서 부른다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 부르지 않고 창구의 처리기를 그대로 부른다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    창구의 몸으로 실어 관문 · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 실패해도 `refresh()` 한다. 그사이 세션이 지워졌을 수 있어 서버가 다시 그려야 맞다.
 */
export async function pinSessionAction(sessionId: string, pinned: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, sessionPatch, paths.sessionApi(sessionId), { method: "PATCH", params: { id: sessionId }, body: { pinned } });

    refresh();

    return sent;
}
