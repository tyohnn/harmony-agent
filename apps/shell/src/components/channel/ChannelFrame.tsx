"use client";

import type { ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { Bell, ChevronDown, Hash, Lock, Plus, Search, Star } from "@os-playground/ui/icons";

/**
 * 채널 화면의 틀. Slack 의 채널을 따른다(화면 사진): 머리 줄(☆ · 🔒/# 채널 이름 · 팀 코디네이터 · 구성원 수 · 알림 · 찾기 · ⋮)과 그 아래 탭
 * (메시지 · 요약 · 파일 및 링크 · 「+」), 그리고 고른 탭의 본문. 「팀 코디네이터」(프로젝트 채널은 「코디네이터」)는 코디네이터의 채널 세션(채널마다 하나,
 * 10c-5)으로 가는 자리다.
 *
 * ⚠ 공개 채널은 #, 비공개 채널은 🔒 다(12b). 팀 채널이든 프로젝트 채널이든 같다.
 * ⚠ ☆ 는 프로젝트 채널의 고정이다. 고정할 수 없는 채널(팀 채널)은 ☆ 를 꺼 둔다.
 * ⚠ `onTitle` 을 넘기면 이름이 단추가 되어 ⌄ 와 함께 서고, 누르면 채널 정보 창을 연다(Slack 의 채널 이름). 팀 채널이 쓴다.
 * ⚠ 알림 · 채널 안 찾기 · 탭 더하기는 자리만 세웠다(꺼 둠). 쓸 수 있게 되면 켠다(`docs/findings.md`).
 */
export interface ChannelTab
{
    readonly value: string;
    readonly label: string;
    readonly icon: ReactNode;
    readonly content: ReactNode;
    /** 화면이 서기 전의 탭. 눌러도 실제 화면이 서면 처음 탭으로 돌아가므로 막아 둔다 */
    readonly disabled?: boolean;
}

function Idle({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <Tooltip>
            <TooltipTrigger render={<span />}><Button variant="ghost" size="icon-sm" aria-label={label} disabled>{children}</Button></TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

export function ChannelFrame({ closed, name, onTitle, starred, onStar, lead, members, menu, tabs, value, onValueChange }: {
    /** 🔒 로 선다(비공개 채널) */
    readonly closed: boolean;
    /** 채널 이름. 오기 전에는 막대(`PendingText`)를 넘긴다 */
    readonly name: ReactNode;
    /** 이름을 누르면 하는 일(채널 정보 창 열기). 없으면 이름은 글로만 선다 */
    readonly onTitle?: () => void;
    /** 고정 여부. `undefined` 면 ☆ 를 꺼 둔다 */
    readonly starred?: boolean;
    readonly onStar?: () => void;
    /** 머리 오른쪽의 코디네이터의 채널 세션 단추(「팀 코디네이터」 · 「코디네이터」). 없으면 서지 않는다 */
    readonly lead?: ReactNode;
    /** 머리 오른쪽의 구성원 수 단추 */
    readonly members: ReactNode;
    /** ⋮ 메뉴 */
    readonly menu: ReactNode;
    readonly tabs: ReadonlyArray<ChannelTab>;
    readonly value: string;
    readonly onValueChange: (value: string) => void;
})
{
    const Mark = closed ? Lock : Hash;

    return (
        <Tabs value={value} onValueChange={(next) => onValueChange(String(next))} className="flex h-full min-h-0 flex-col gap-0">
            <div data-slot="channel-header" className="flex h-12 shrink-0 items-center gap-1 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={starred === true ? "고정 풀기" : "채널 고정"}
                    aria-pressed={starred === true}
                    disabled={starred === undefined}
                    onClick={onStar}
                >
                    <Star aria-hidden className={starred === true ? "fill-current text-warning" : ""} />
                </Button>
                <h1 className="flex min-w-0 items-center gap-1 font-semibold">
                    <Mark className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    {onTitle === undefined
                        ? <span className="truncate">{name}</span>
                        : (
                            <button type="button" aria-haspopup="dialog" onClick={onTitle} className="flex min-w-0 items-center gap-0.5 rounded-md px-1 hover:bg-muted">
                                <span className="truncate">{name}</span>
                                <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                            </button>
                        )}
                </h1>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                    {lead}
                    {members}
                    <Idle label="알림"><Bell aria-hidden /></Idle>
                    <Idle label="채널에서 찾기"><Search aria-hidden /></Idle>
                    {menu}
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-1 border-b border-border px-3">
                <TabsList variant="line" className="h-9">
                    {tabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value} disabled={tab.disabled} className="gap-1.5 px-2">{tab.icon}{tab.label}</TabsTrigger>)}
                </TabsList>
                <Idle label="탭 추가"><Plus aria-hidden /></Idle>
            </div>
            {tabs.map((tab) => <TabsContent key={tab.value} value={tab.value} className="flex min-h-0 flex-1 flex-col">{tab.content}</TabsContent>)}
        </Tabs>
    );
}
