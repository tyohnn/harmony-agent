"use client";

import type { ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { ExternalLink, X } from "@os-playground/ui/icons";

import type { ProjectTab } from "@/lib/projectTabs";

/**
 * 프로젝트 화면의 오른쪽 사이드 패널(2026-12-09). 클로드 데스크톱 앱 Code 탭의 오른쪽 패널 모양이다: 맨 위 한 줄에 탭이 「이름 건수」로 나란히 서고,
 * 오른쪽 끝에 크게 보기 · 닫기가 선다. 그 아래에 탭이 연 것의 머리(`head`, 연 세션 · 작업의 「‹ 제목」과 그 도구)가 있으면 서고, 그다음이 탭의 본문이다.
 *
 * ⚠ 탭은 「세션 · 보드 · 에이전트 · 컨텍스트 · 예정됨 · 앱」이다(`lib/projectTabs.ts`). 건수가 없는 탭(컨텍스트 · 예정됨 · 앱)은 이름만 선다.
 * ⚠ 크게 보기는 이 패널이 창의 가운데까지 다 쓰게 한다. 가운데 대화를 내리고 다시 세우는 일은 부르는 쪽(`ProjectWorkspace`)이 한다.
 * ⚠ 탭 하나의 본문만 그린다. 서버가 읽는 탭(컨텍스트 · 예정됨 · 앱)은 연 탭의 값만 있어서다(`ProjectTabValues`).
 */
export interface SideTab
{
    readonly key: ProjectTab;
    readonly label: string;
    /** 이름 옆 배지의 수. 없으면 배지를 세우지 않는다 */
    readonly count?: number;
    /** 배지 옆 점의 뜻(「내 답변을 기다리는 세션 2개」). 있으면 점이 선다 */
    readonly alert?: string;
}

export interface SideHead
{
    /** 연 세션 · 작업의 「‹ 제목」 */
    readonly title: ReactNode;
    readonly tools?: ReactNode;
}

const isTab = (tabs: ReadonlyArray<SideTab>, value: unknown): value is ProjectTab => tabs.some((tab) => tab.key === value);

export function ProjectSidePanel({ tabs, tab, head, body, label, maximized, onTab, onMaximize, onClose }: {
    readonly tabs: ReadonlyArray<SideTab>;
    readonly tab: ProjectTab;
    readonly head?: SideHead;
    readonly body: ReactNode;
    /** 패널 구역의 이름. 연 세션 · 작업이 있으면 그 제목이다 */
    readonly label: string;
    readonly maximized: boolean;
    readonly onTab: (tab: ProjectTab) => void;
    readonly onMaximize: () => void;
    readonly onClose: () => void;
})
{
    return (
        <Tabs
            value={tab}
            onValueChange={(next) => (isTab(tabs, next) ? onTab(next) : undefined)}
            data-slot="right-panels"
            className="flex h-full min-h-0 flex-col gap-0 border-l border-border"
        >
            <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border pr-2 pl-2">
                <TabsList variant="line" aria-label="사이드 패널" className="h-8 min-w-0 justify-start gap-0.5 overflow-x-auto">
                    {tabs.map((each) => (
                        <TabsTrigger
                            key={each.key}
                            value={each.key}
                            className="h-8 flex-none gap-1.5 rounded-md px-2.5 after:hidden hover:bg-muted/60 data-active:bg-secondary! data-active:text-card-foreground"
                        >
                            {each.label}
                            {each.count === undefined
                                ? null
                                : <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-muted px-1 text-[length:var(--ui-text-xs)] font-semibold tabular-nums text-card-foreground">{each.count}</span>}
                            {each.alert === undefined ? null : <span role="img" aria-label={each.alert} className="size-1.5 rounded-full bg-[var(--chart-3)]" />}
                        </TabsTrigger>
                    ))}
                </TabsList>
                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    <Button variant="ghost" size="icon-sm" aria-label={maximized ? "원래 크기로" : "크게 보기"} title={maximized ? "원래 크기로" : "크게 보기"} onClick={onMaximize}>
                        <ExternalLink aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="사이드 패널 닫기" title="사이드 패널 닫기" onClick={onClose}><X aria-hidden /></Button>
                </div>
            </header>
            <TabsContent value={tab} className="flex min-h-0 flex-1 flex-col">
                <section aria-label={label} className="flex min-h-0 flex-1 flex-col">
                {head === undefined
                    ? null
                    : (
                        <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border pr-2 pl-3">
                            <h2 className="min-w-0 truncate font-medium">{head.title}</h2>
                            {head.tools === undefined ? null : <div className="ml-auto flex shrink-0 items-center gap-0.5">{head.tools}</div>}
                        </div>
                    )}
                <div className="min-h-0 flex-1 overflow-auto">{body}</div>
                </section>
            </TabsContent>
        </Tabs>
    );
}
