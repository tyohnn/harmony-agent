"use client";

import { Fragment, type ReactNode } from "react";
import Link from "next/link";

import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

/**
 * Console 의 상세 화면 틀. 머리 줄의 이동 경로(「에이전트 / 이름」), 아이콘과 큰 제목, 한 줄 설명, 번호(고정폭) · 마지막 업데이트 ·
 * 만든 사람, 오른쪽의 단추들, 그 아래 본문(탭)이 선다. 에이전트 상세와 템플릿 상세가 함께 쓴다.
 *
 * ⚠ 이동 경로의 마지막 마디는 지금 화면이라 고리가 없다.
 * ⚠ 만든 사람은 지금 창의 사람(「나」) 하나다. 로그인이 들어오면 정의 · 템플릿을 만든 사람이 된다.
 */
export interface Crumb
{
    readonly label: string;
    readonly href?: string;
}

export function DetailFrame({ crumbs, icon, title, description, id, updated, actions, children }: {
    readonly crumbs: ReadonlyArray<Crumb>;
    readonly icon: ReactNode;
    readonly title: string;
    readonly description?: string;
    /** 고정폭으로 적는 번호(`agent_…` · `template_…`) */
    readonly id: string;
    /** 「마지막 업데이트:」 뒤에 적는 때. 그리기 전에는 빈 글이다 */
    readonly updated: string;
    readonly actions: ReactNode;
    readonly children: ReactNode;
})
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <nav aria-label="이동 경로" className="flex min-w-0 items-center gap-2 text-[length:var(--ui-text-sm)]">
                    {crumbs.map((crumb, index) => (
                        <Fragment key={`${crumb.label}-${index}`}>
                            {index === 0 ? null : <span className="text-muted-foreground">/</span>}
                            {crumb.href === undefined
                                ? <span className="truncate">{crumb.label}</span>
                                : <Link href={crumb.href} className="shrink-0 text-muted-foreground hover:text-foreground">{crumb.label}</Link>}
                        </Fragment>
                    ))}
                </nav>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col px-6 pt-4">
                    <div className="flex items-start gap-3">
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <h1 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold">{icon}{title}</h1>
                            {description === undefined || description === "" ? null : <p className="text-muted-foreground">{description}</p>}
                            <p className="flex flex-wrap items-center gap-3 text-[length:var(--ui-text-sm)] text-muted-foreground">
                                <span className="font-mono">{id}</span>
                                <span>마지막 업데이트: {updated}</span>
                                <span className="flex items-center gap-1.5"><Avatar size="sm"><AvatarFallback>나</AvatarFallback></Avatar>나</span>
                            </p>
                        </div>
                        {actions}
                    </div>
                    {children}
                </div>
            </div>
        </div>
    );
}
