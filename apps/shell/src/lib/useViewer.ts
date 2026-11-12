"use client";

import { createContext, use } from "react";

import type { Me } from "./meApi";

/**
 * 셸이 서버에서 읽은 「나」(`(app)/_lib/loadShell.ts` 의 `loadMe`)의 약속. 레이아웃이 만들고 셸이 이 값으로 내려 보내(`AppShell`), 화면 어디서든 `useViewer` 로 읽는다.
 *
 * ⚠ 약속 그대로 둔다. 기다리지 않은 약속을 `use()` 로 읽는 잎이 가까운 `<Suspense>` 안에서 기다린다. 셸 밖의 화면(로그인 · 온보딩)에는 값이 없다.
 */
export const ViewerContext = createContext<Promise<Me | undefined> | null>(null);

/**
 * 들어온 사람의 번호(12b). 승인 카드가 내가 시작한 차례인지 가린다(`approvals.ts`). 셸 밖이거나 읽지 못한 때는 `undefined` 다.
 *
 * ⚠ 따로 읽지 않는다. 셸이 한 번 읽은 값을 받는다. 조직을 바꾸면 문서를 통째로 다시 읽으므로 사람이 바뀌는 일은 없다.
 */
export const useViewer = (): string | undefined =>
{
    const me = use(ViewerContext);

    return me === null ? undefined : use(me)?.user.id;
};
