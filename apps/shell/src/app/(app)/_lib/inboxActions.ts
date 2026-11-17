"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { PATCH as readPatch } from "@/app/api/inbox/[id]/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 받은편지함의 바꾸기(Server Action, 2026-11-12). 「읽음으로 표시」와 「스레드 보기」 · 「채널 보기」가 알림 하나를 읽음으로 적는다(`useTransition` 안에서 호출한다).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 읽는 사람은 항상 세션에서 와서 남의 알림은 404 다.
 * ⚠ 실패해도 `refresh()` 한다. 그사이 알림이 사라졌을 수 있어 서버가 다시 그려야 맞다. 배지의 수도 이 다시 그리기와 신호가 맞춘다.
 */
export async function markReadAction(notificationId: string): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, readPatch, paths.notificationApi(notificationId), { method: "PATCH", params: { id: notificationId } });

    refresh();

    return sent;
}
