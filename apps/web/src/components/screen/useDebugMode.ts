"use client";

import { useSyncExternalStore } from "react";

import { DEBUG_KEY, debugModeOf, debugValue } from "@/lib/debugMode";

/**
 * 디버그 모드를 읽고 바꾸는 훅(2026-11-17, 규칙은 `lib/debugMode.ts`). 브라우저 저장소가 바깥 시스템이라 `useSyncExternalStore` 로 읽고,
 * 같은 탭의 다른 화면은 이 모듈의 알림으로, 다른 탭은 `storage` 이벤트로 따라온다. 서버가 그릴 때는 고객 모드다.
 */
const listeners = new Set<() => void>();

const read = (): boolean =>
{
    try
    {
        return debugModeOf(window.localStorage.getItem(DEBUG_KEY));
    }
    catch
    {
        return false;
    }
};

const subscribe = (listener: () => void): (() => void) =>
{
    listeners.add(listener);
    window.addEventListener("storage", listener);

    return () =>
    {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
    };
};

export const setDebugMode = (on: boolean): void =>
{
    try
    {
        window.localStorage.setItem(DEBUG_KEY, debugValue(on));
    }
    catch
    {
        // ⚠ 저장소가 막혔으면 바꾸지 못한다. 고객 모드로 남는다
    }

    listeners.forEach((listener) => listener());
};

export const useDebugMode = (): boolean => useSyncExternalStore(subscribe, read, () => false);
