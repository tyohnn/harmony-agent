"use client";

import { useCallback, useSyncExternalStore } from "react";

import { ORG_RAIL_KEY } from "@/lib/orgRailScript";

/**
 * 조직 레일을 보이고 숨기는 상태. Slack 의 「워크스페이스 스위처 표시」(⌘⇧S)를 따른다. 화면에서는 「조직 목록」이라 부른다.
 *
 * ⚠ **상태는 문서의 `<html data-org-rail="hidden">` 하나다.** 레일은 CSS 로 숨고(`in-data-[org-rail=hidden]:hidden`), 이 훅은 단추의
 *    이름과 모양만 그 값으로 고른다. 그래서 서버가 구운 틀과 첫 그림 사이에 레일이 나타났다 사라지는 일이 없다.
 * ⚠ **이 브라우저에만 남는다**(`localStorage`). 첫 그림 전에 루트 레이아웃의 짧은 스크립트(`ORG_RAIL_SCRIPT`)가 값을 읽어 문서에 단다.
 *    저장소가 막힌 브라우저에서는 늘 보이는 채로 열린다.
 */
const EVENT = "org-rail-change";

const shown = (): boolean => document.documentElement.dataset.orgRail !== "hidden";

const subscribe = (onChange: () => void): (() => void) =>
{
    window.addEventListener(EVENT, onChange);

    return () => window.removeEventListener(EVENT, onChange);
};

export function useOrgRail(): { readonly open: boolean; readonly toggle: () => void }
{
    const open = useSyncExternalStore(subscribe, shown, () => true);

    const toggle = useCallback(() =>
    {
        const next = !shown();

        if (next)
        {
            delete document.documentElement.dataset.orgRail;
        }
        else
        {
            document.documentElement.dataset.orgRail = "hidden";
        }

        try
        {
            localStorage.setItem(ORG_RAIL_KEY, next ? "shown" : "hidden");
        }
        catch
        {
            // 저장소가 막혔으면 이 문서에서만 바뀐다
        }

        window.dispatchEvent(new Event(EVENT));
    }, []);

    return { open, toggle };
}
