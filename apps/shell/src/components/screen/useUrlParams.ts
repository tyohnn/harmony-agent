"use client";

import { startTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

import { withParams } from "@/lib/urlState";

/**
 * 주소의 탭 · 창 값을 바꾼다(`lib/urlState.ts`). 새 값을 서버가 읽어야 하면(`load`, 기본) 바뀐 주소로 옮겨 서버가 연 탭 · 창의 값을 읽는다.
 *
 * ⚠ 이동은 transition 이라 지금 화면이 다음 값이 올 때까지 그대로 선다. 스크롤은 옮기지 않는다.
 * ⚠ 닫기처럼 서버가 더 읽을 것이 없으면(`load: false`) 이동하지 않고 `history.replaceState` 로 주소만 바꾼다. Next 가 바뀐 주소를 따라간다.
 *    ⚠ 상태 칸에는 `null` 을 넘긴다. Next 의 상태(`__NA`)를 넘기면 Next 가 제 기록으로 보고 바뀐 주소를 따라가지 않아, 그 뒤의 `refresh()`
 *    (Server Action · 바뀌었다는 신호)가 옛 주소로 되돌린다(2026-11-23, 보드의 `?task=` 가 담당하기 뒤 사라졌다). Next 가 제 상태를 옮겨 적는다.
 *    서버에 묻는 이동이 적을수록 바뀌었다는 신호의 `refresh()` 와 겹칠 일도 적다.
 * ⚠ 이 화면의 경로를 이미 떠났으면(다른 화면으로 옮긴 뒤 늦게 호출한 바꾸기) 무시한다. 그러지 않으면 떠난 화면으로 되돌아간다.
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

        const next = `${pathname}${withParams(here.search, changes)}`;

        if (options?.load === false)
        {
            window.history.replaceState(null, "", `${next}${here.hash}`);

            return;
        }

        startTransition(() => router.push(next, { scroll: false }));
    };
};
