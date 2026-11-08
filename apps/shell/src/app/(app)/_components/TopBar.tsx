"use client";

import { Suspense, use, useEffect } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Kbd, KbdGroup } from "@os-playground/ui/components/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { ArrowLeft, ArrowRight, PanelLeft, Search } from "@os-playground/ui/icons";

import type { Me } from "@/lib/meApi";

import { useOrgRail } from "./orgRailToggle";
import { requestSearch } from "./searchRequest";

/**
 * 맨 위 띠. Slack 의 창 머리를 따른다(화면 사진): 왼쪽에 조직 목록을 여닫는 단추, 뒤로 · 앞으로, 가운데에 검색칸.
 *
 * ⚠ **조직 목록(Slack 의 워크스페이스 스위처)은 이 단추와 ⌘⇧S(윈도 Ctrl+Shift+S)로 여닫는다**(`useOrgRail`). 숨기면 아이콘 줄 맨 위의 지금 조직 칸에서 조직을 고른다(`OrgSwitcher`).
 * ⚠ 검색칸은 사이드바의 검색 창(⌘K)을 띄운다. 창과 목록은 사이드바가 갖고, 이 띠는 `requestSearch` 로 부른다(`searchRequest`).
 * ⚠ 검색칸의 글은 지금 조직의 이름이다(「<조직> 검색」). 오기 전에는 「검색」만 선다.
 */
function SearchLabel({ me }: { readonly me: Promise<Me | undefined> })
{
    const name = use(me)?.current.name;

    return name === undefined ? "검색" : `${name} 검색`;
}

export function TopBar({ me }: { readonly me: Promise<Me | undefined> })
{
    const { open, toggle } = useOrgRail();
    const label = open ? "조직 목록 숨기기" : "조직 목록 보기";

    useEffect(() =>
    {
        const onKey = (event: KeyboardEvent): void =>
        {
            if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "s")
            {
                event.preventDefault();
                toggle();
            }
        };

        window.addEventListener("keydown", onKey);

        return () => window.removeEventListener("keydown", onKey);
    }, [toggle]);

    return (
        <header className="flex h-10 shrink-0 items-center gap-2 px-2">
            <div className="flex w-[calc(var(--org-rail-width)+var(--icon-nav-width)-0.5rem)] shrink-0 items-center justify-center">
                <Tooltip>
                    <TooltipTrigger
                        render={<Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={open} onClick={toggle} className="text-foreground/80" />}
                    >
                        <PanelLeft aria-hidden />
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="flex items-center gap-2">
                        {label}
                        <KbdGroup><Kbd>⌘</Kbd><Kbd>⇧</Kbd><Kbd>S</Kbd></KbdGroup>
                    </TooltipContent>
                </Tooltip>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="뒤로" onClick={() => window.history.back()} className="text-foreground/80"><ArrowLeft aria-hidden /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="앞으로" onClick={() => window.history.forward()} className="text-foreground/80"><ArrowRight aria-hidden /></Button>
            <button
                type="button"
                onClick={requestSearch}
                className="mx-auto flex h-7 w-full max-w-2xl min-w-0 items-center gap-2 rounded-md bg-foreground/10 px-3 text-left text-[length:var(--ui-text-sm)] text-foreground/70 hover:bg-foreground/15"
            >
                <Search aria-hidden className="size-4 shrink-0" />
                <span className="truncate"><Suspense fallback="검색"><SearchLabel me={me} /></Suspense></span>
                <Kbd className="ml-auto">⌘K</Kbd>
            </button>
            {/* 오른쪽은 비운다. 가운데 검색칸이 가운데에 서도록 왼쪽 단추들과 같은 폭을 둔다 */}
            <div aria-hidden className="w-[calc(var(--org-rail-width)+var(--icon-nav-width)+4rem)] shrink-0 max-md:hidden" />
        </header>
    );
}
