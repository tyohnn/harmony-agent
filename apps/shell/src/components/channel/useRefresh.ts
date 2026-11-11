"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";

/** 서버가 화면을 다시 그리게 한다. 이미 선 화면은 그대로 두고 값만 바꾼다(transition) */
export const useRefresh = (): (() => void) =>
{
    const router = useRouter();

    return () => startTransition(() => router.refresh());
};
