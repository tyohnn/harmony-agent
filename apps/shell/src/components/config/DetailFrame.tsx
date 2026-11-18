"use client";

import { Fragment, type ReactNode } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { MobileSidebarTrigger } from "@/components/screen/MobileSidebarTrigger";

/**
 * Console 의 상세 화면 프레임. 제목 위 한 줄의 이동 경로(「에이전트 / 이름」), 아이콘과 큰 제목, 한 줄 설명, 번호(고정폭) · 마지막 업데이트 ·
 * 만든 사람, 오른쪽의 단추들, 그 아래 본문(탭)이 선다. 에이전트 상세와 템플릿 상세가 함께 쓴다.
 *
 * ⚠ 위쪽 머리 줄(사이드바 접기 · 이동 경로)은 두지 않는다(2026-11-11, `ScreenFrame` 과 같다). 이동 경로는 본문 안 제목 위에 선다.
 * ⚠ 이동 경로의 마지막 마디는 지금 화면이라 고리가 없다.
 * ⚠ 만든 사람은 지금 창의 사람(「나」) 하나다. 로그인이 들어오면 에이전트 정의 · 템플릿을 만든 사람이 된다.
 */
export interface Crumb
{
    readonly label: string;
    readonly href?: string;
}

export function DetailFrame({ crumbs, icon, title, description, id, updated, actions, children, pending = false }: {
    readonly crumbs: ReadonlyArray<Crumb>;
    readonly icon: ReactNode;
    readonly title: ReactNode;
    readonly description?: ReactNode;
    /** 고정폭으로 적는 번호(`agent_…` · `template_…`) */
    readonly id: ReactNode;
    /** 「마지막 업데이트:」 뒤에 적는 때. 그리기 전에는 빈 글이다 */
    readonly updated: ReactNode;
    readonly actions: ReactNode;
    readonly children: ReactNode;
    /** 값이 오기 전. 바깥 프레임이 기다림을 알린다(`aria-busy`) */
    readonly pending?: boolean;
})
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy={pending || undefined}>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col px-6 pt-8">
                    <nav aria-label="이동 경로" className="mb-3 flex min-w-0 items-center gap-2 text-[length:var(--ui-text-sm)]">
                        <MobileSidebarTrigger />
                        {crumbs.map((crumb, index) => (
                            <Fragment key={`${crumb.label}-${index}`}>
                                {index === 0 ? null : <span className="text-muted-foreground">/</span>}
                                {crumb.href === undefined
                                    ? <span className="truncate">{crumb.label === "" ? <PendingText length={6} /> : crumb.label}</span>
                                    : <Link href={crumb.href} className="shrink-0 text-muted-foreground hover:text-foreground">{crumb.label}</Link>}
                            </Fragment>
                        ))}
                    </nav>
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

/**
 * 값이 오기 전의 `DetailFrame`. 이동 경로의 앞 마디 · 아이콘 · 단추 · 탭처럼 값을 기다리지 않는 것은 그대로 서고, 제목 · 설명 · 번호 ·
 * 마지막 업데이트 자리만 막대로 선다. 주소의 번호를 기다리는 `<Suspense>` 의 fallback 과 화면이 첫 값을 읽는 동안이 같은 얼굴이다.
 *
 * ⚠ 설명은 있는 경우가 많아 한 줄을 세운다. 설명이 없는 것이면 값이 올 때 그 줄만큼 올라간다.
 */
export function DetailFramePending({ crumbs, icon, actions, children }: {
    readonly crumbs: ReadonlyArray<Crumb>;
    readonly icon: ReactNode;
    readonly actions?: ReactNode;
    readonly children: ReactNode;
})
{
    return (
        <DetailFrame
            pending
            crumbs={[...crumbs, { label: "" }]}
            icon={icon}
            title={<PendingText length={8} />}
            description={<PendingText length={24} />}
            id={<PendingText length={14} />}
            updated={<PendingText length={4} />}
            actions={actions}
        >
            {children}
        </DetailFrame>
    );
}
