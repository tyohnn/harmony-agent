"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { DELETE as linkDelete } from "@/app/api/browser-links/[id]/route";
import { POST as linksPost } from "@/app/api/browser-links/route";
import { BrowserLinkCreated } from "@/lib/browserLinksApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 「브라우저 연결」의 바꾸기(Server Action, 2026-11-12). 「연결 코드 만들기」와 「연결 끊기」가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 사람의 키라 세션만 본다.
 * ⚠ 연결 코드의 원문은 만든 답에만 담긴다. 이 액션의 답으로 화면이 받아 상태에만 두고, 서버가 다시 그려도 사라지지 않는다. 코드를 기록하지 않는다.
 * ⚠ 실패해도(그사이 이미 끊은 404 도) `refresh()` 한다. 서버가 다시 그려야 목록이 맞다.
 */
export async function createLinkAction(label: string): Promise<Sent<typeof BrowserLinkCreated.Type>>
{
    const sent = await readRoute(BrowserLinkCreated, linksPost, paths.browserLinksApi(), { method: "POST", params: {}, body: { label } });

    refresh();

    return sent;
}

export async function revokeLinkAction(id: string): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, linkDelete, paths.browserLinkApi(id), { method: "DELETE", params: { id } });

    refresh();

    return sent;
}
