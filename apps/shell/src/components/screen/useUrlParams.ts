"use client";

import { startTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

import { withParams } from "@/lib/urlState";

/**
 * 주소의 탭 · 창 값을 바꾼다(`lib/urlState.ts`). 새 값을 서버가 읽어야 하면(`load`, 기본) 바꾼 주소로 서버가 다시 그린다.
 *
 * ⚠ **주소는 `history.pushState` 로 바꾸고 서버에는 `router.refresh()` 로 다시 그리게 한다.** Next 가 바뀐 주소를 따라가므로
 *    `useSearchParams` · 서버의 `searchParams` 가 새 주소다. `router.push` 로 옮기면 늦게 끝난 이동(바뀌었다는 신호의 `refresh()` 와
 *    겹친 것)이 그 뒤의 이동을 덮어 사람이 닫은 창이 다시 열리거나 다른 화면으로 옮긴 주소가 되돌아왔다. 다시 그리기는 주소를 바꾸지 않는다.
 * ⚠ 닫기처럼 서버가 더 읽을 것이 없으면 `load: false` 로 주소만 바꾼다.
 * ⚠ 이 화면의 경로를 이미 떠났으면(다른 화면으로 옮긴 뒤 늦게 부른 바꾸기) 무시한다.
 */
export const useUrlParams = (): ((changes: Readonly<Record<string, string | undefined>>, options?: { readonly load?: boolean }) => void) =>
{
    const router = useRouter();
    const pathname = usePathname();

    return (changes, options) =>
    {
        const here = window.location;

        if (here.pathname !== pathname)
        {
            return;
        }

        window.history.pushState(null, "", `${pathname}${withParams(here.search, changes)}${here.hash}`);

        if (options?.load !== false)
        {
            startTransition(() => router.refresh());
        }
    };
};
