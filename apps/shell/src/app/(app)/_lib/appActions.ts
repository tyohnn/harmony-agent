"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { DELETE as defaultsDelete } from "@/app/api/drive/defaults/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 앱 화면들의 바꾸기(Server Action, 2026-11-12). `useTransition` 안에서 부른다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 부르지 않고 창구의 처리기를 그대로 부른다(`readRoute`). 인자는 브라우저가 보낸 값이라 창구의 몸으로 실어
 *    관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 그 자리에서 바뀌는 것은 `refresh()` 로 서버가 화면을 다시 그린다. 실패해도 다시 그린다(그사이 다른 창에서 바뀌었을 수 있다).
 */
const Removed = Schema.Struct({ removed: Schema.Boolean });

/** 「항상 이 앱으로 열기」로 고른 앱 하나를 잊는다. 다음에 열 때 다시 고르게 한다 */
export async function clearLinkDefaultAction(key: string): Promise<Sent<{ readonly removed: boolean }>>
{
    const sent = await readRoute(Removed, defaultsDelete, paths.linkDefaultsApi(key), { method: "DELETE", params: {} });

    refresh();

    return sent;
}
