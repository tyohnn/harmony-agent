"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { Button } from "@os-playground/ui/components/button";
import { Settings } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

import { SessionNav } from "./SessionNav";

/**
 * 이 앱의 셸. 생김새와 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖고 이 앱은 브랜드와 사이드바의 내용과 계정 자리를 넘긴다.
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ 브랜드는 실물 앱처럼 「Code」다. 계정 자리는 로그인이 없어 이 컴퓨터의 사람 하나로 선다(4단계에서 바뀐다).
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

function Account()
{
    return (
        <div className="flex items-center gap-2 px-2 py-1 text-[length:var(--ui-text-sm)]">
            <span aria-hidden className="flex size-6 items-center justify-center rounded-full bg-muted text-[length:var(--ui-text-xs)]">나</span>
            <span className="truncate">나 · <span className="text-muted-foreground">Playground</span></span>
            <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="설정" disabled><Settings aria-hidden /></Button>
        </div>
    );
}

export function AppShell({ children }: { readonly children: ReactNode })
{
    return (
        <AppShellBlock
            brand={{ mark: "C", name: "Code", render: <Link href={paths.home()} /> }}
            groups={GROUPS}
            nav={<SessionNav />}
            title={null}
            user={<Account />}
            labels={LABELS}
            layout="full"
        >
            {children}
        </AppShellBlock>
    );
}
