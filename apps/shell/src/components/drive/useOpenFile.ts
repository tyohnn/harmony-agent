"use client";

import { startTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { withOpened, type OpenedFile } from "@/lib/driveOpen";

/**
 * 파일 칸에서 파일을 연다(주소의 `?file=` 을 바꾼다). 서버가 그 파일과 내력을 읽어 다시 그린다(`lib/driveOpen.ts`).
 *
 * ⚠ 주소를 바꾸는 이동은 transition 이라 지금 보던 파일이 다음 파일이 올 때까지 그대로 선다. 스크롤은 옮기지 않는다.
 */
export const useOpenFile = (): ((opened: OpenedFile | undefined) => void) =>
{
    const router = useRouter();
    const pathname = usePathname();
    const search = useSearchParams();

    return (opened) => startTransition(() => router.push(`${pathname}${withOpened(search.toString(), opened)}`, { scroll: false }));
};
