"use client";

import { startTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { withParams } from "@/lib/urlState";

/**
 * 주소의 탭 · 창 값을 바꾼다(`lib/urlState.ts`). 서버가 바뀐 주소로 연 탭 · 창의 값을 읽어 다시 그린다.
 *
 * ⚠ 이동은 transition 이라 지금 화면이 다음 값이 올 때까지 그대로 선다. 스크롤은 옮기지 않는다.
 */
export const useUrlParams = (): ((changes: Readonly<Record<string, string | undefined>>) => void) =>
{
    const router = useRouter();
    const pathname = usePathname();
    const search = useSearchParams();

    return (changes) => startTransition(() => router.push(`${pathname}${withParams(search.toString(), changes)}`, { scroll: false }));
};
