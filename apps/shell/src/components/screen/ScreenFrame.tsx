"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { PageHeader } from "@os-playground/blocks/page-header";
import { PendingText } from "@os-playground/blocks/pending";
import { ArrowLeft } from "@os-playground/ui/icons";

import { PendingSection } from "./Pending";
import { MobileSidebarTrigger } from "./MobileSidebarTrigger";

/**
 * 루트 메뉴(에이전트 · 팀 · 앱 · 드라이브) 아래 화면의 프레임. 위쪽 머리 줄 없이 화면 제목(`PageHeader`)과 본문만 선다(2026-11-09).
 *
 * ⚠ 두 모양이다. `ScreenFrame` 은 본문을 가운데로 모으고 머리를 `PageHeader`(제목 · 단추)로 세운다.
 *    `FillScreenFrame` 은 본문을 모으지 않고 여백 없이 버전을 다 쓴다(드라이브처럼 칸이 둘로 나뉘는 화면).
 */
function CenteredBody({ children }: { readonly children: ReactNode })
{
    return (
        <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8"><MobileSidebarTrigger />{children}</div>
        </div>
    );
}

/**
 * `toolbar` 는 제목 밑의 한 줄이다(사용자 지정 · 앱 화면의 「내 항목 / 스토어」와 검색, `ViewSwitch`).
 * `back` 이 있으면 제목 위에 「← 이름」 링크가 선다(한 묶음만 펼친 목록처럼 한 겹 들어간 화면).
 */
export function ScreenFrame({ title, description, actions, toolbar, back, children }: { readonly title: string; readonly description?: string; readonly actions?: ReactNode; readonly toolbar?: ReactNode; readonly back?: { readonly label: string; readonly href: string }; readonly children: ReactNode })
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <CenteredBody>
                {back === undefined ? null : <Link href={back.href} className="flex w-fit items-center gap-2 text-[length:var(--ui-text-sm)] hover:underline"><ArrowLeft className="size-4" aria-hidden />{back.label}</Link>}
                <PageHeader title={title} {...(description === undefined ? {} : { description })} actions={actions} />
                {toolbar}
                {children}
            </CenteredBody>
        </div>
    );
}

/**
 * 화면의 값이 오기 전의 `ScreenFrame`. 같은 머리 줄과 본문에 `PageHeader` 의 `loading` 이 선다.
 *
 * ⚠ 제목을 알면(`title`) 제목이, 모르면 막대가 선다. 단추(`actions`)와 본문의 기다리는 얼굴(`children`)은 화면이 채운 모양에 맞춰 넘긴다.
 * ⚠ 주소의 번호(`params`)를 기다리는 `<Suspense>` 의 fallback 과, 화면이 첫 값을 읽는 동안의 얼굴로 함께 쓴다. 두 때가 같은 얼굴이라
 *    번호가 풀리고 값이 오는 사이에 화면이 비었다가 다시 서지 않는다(`.claude/rules/screens.md` 「정적 껍데기」).
 */
export function ScreenPending({ title, actions, children }: { readonly title?: string; readonly actions?: ReactNode; readonly children?: ReactNode })
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy>
            <CenteredBody>
                {title === undefined ? <PageHeader loading actions={actions} /> : <PageHeader title={title} actions={actions} />}
                {children}
            </CenteredBody>
        </div>
    );
}

export function FillScreenFrame({ title, actions, children }: { readonly title: ReactNode; readonly actions?: ReactNode; readonly children: ReactNode })
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex min-h-0 flex-1 flex-col">
                <h1 className="flex items-center gap-2 px-6 pt-4 pb-2 text-[length:var(--ui-text-base)] font-medium"><MobileSidebarTrigger />{title}</h1>
                {actions === undefined ? null : <div className="flex items-center gap-2 px-6 py-2">{actions}</div>}
                {children}
            </div>
        </div>
    );
}

/**
 * 이동 경로 · 큰 제목 · 양식으로 서는 화면(환경 만들기 · 에이전트 배포하기 · 템플릿 넣기)의 기다리는 얼굴. 머리 줄의 경로와 제목은 알면 그대로,
 * 모르면 막대로 서고, 양식 자리에는 칸 몇 개의 막대가 선다.
 *
 * ⚠ 경로의 마디가 `undefined` 면 그 마디가 막대다. 값으로 서는 이름(에이전트 · 템플릿)이 그렇다.
 */
/**
 * 양식 화면의 이동 경로. 위쪽 머리 줄 없이 본문 안 제목 위 한 줄로 선다(2026-11-11). 마지막 마디는 지금 화면이라 고리가 없고,
 * `href` 가 없는 앞 마디와 아직 모르는 마디(`undefined`, 막대)는 글로만 선다.
 */
export function FormCrumbs({ crumbs }: { readonly crumbs: ReadonlyArray<string | { readonly label: string; readonly href: string } | undefined> })
{
    return (
        <nav aria-label="이동 경로" className="-mb-3 flex items-center gap-2 text-[length:var(--ui-text-sm)]">
            <MobileSidebarTrigger />
            {crumbs.map((crumb, index) => (
                <span key={index} className="flex items-center gap-2">
                    {index === 0 ? null : <span className="text-muted-foreground">/</span>}
                    {crumb !== undefined && typeof crumb !== "string"
                        ? <Link href={crumb.href} className="text-muted-foreground hover:text-foreground">{crumb.label}</Link>
                        : <span className={index === crumbs.length - 1 ? "" : "text-muted-foreground"}>{crumb ?? <PendingText length={6} />}</span>}
                </span>
            ))}
        </nav>
    );
}

export function FormScreenPending({ crumbs, title, width = "max-w-4xl" }: {
    readonly crumbs: ReadonlyArray<string | undefined>;
    readonly title: string;
    readonly width?: "max-w-3xl" | "max-w-4xl";
})
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className={`mx-auto flex w-full ${width} flex-col gap-6 px-6 py-8`}>
                    <FormCrumbs crumbs={crumbs} />
                    <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">{title}</h1>
                    <PendingSection blocks={3} />
                </div>
            </div>
        </div>
    );
}
