"use server";

import { Schema } from "effect";

import { PUT as channelTogglePut } from "@/app/api/channels/[kind]/[id]/toggles/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import type { ToggleKind } from "@/lib/toggles";

import { readRoute } from "./route";

/**
 * 채널의 켜기 설정의 바꾸기(Server Action, 2026-11-12). 팀 설정과 프로젝트 채널의 「연결」 다이얼로그의 스위치가 `useTransition` 안에서 호출하고, 먼저 그린다(`useOptimistic`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 모르는 채널의 종류 · 채널의 구성원이 아닌 사람의 403 은 창구의 판정이다.
 * ⚠ 서버가 다시 그리지 않는다. 이 목록은 다이얼로그를 연 뒤 읽는 것이라 서버가 그린 화면에 없다. 다이얼로그가 받은 답으로 제 목록을 맞춘다.
 */
export async function saveChannelToggleAction(kind: "team" | "project", id: string, item: { readonly kind: ToggleKind; readonly id: string }, on: boolean): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, channelTogglePut, paths.channelTogglesApi(kind, id), { method: "PUT", params: { kind, id }, body: { kind: item.kind, id: item.id, on } });
}
