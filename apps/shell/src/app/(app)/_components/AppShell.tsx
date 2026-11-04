"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";

import { paths } from "@/lib/paths";

import { SessionNav } from "./SessionNav";

/**
 * 이 앱의 셸. 생김새와 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖고 이 앱은 브랜드와 사이드바의 내용만 넘긴다.
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 대화 기둥(`ChatPane`)이 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ 사이드바는 클로드 코드처럼 새 세션 한 줄과 지난 세션의 목록이다(`SessionNav`). 메뉴 묶음은 아직 없다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

export function AppShell({ children }: { readonly children: ReactNode })
{
    return (
        <AppShellBlock
            brand={{ mark: "O", name: "OS Playground", render: <Link href={paths.home()} /> }}
            groups={GROUPS}
            nav={<SessionNav />}
            title={null}
            user={null}
            labels={LABELS}
            layout="full"
        >
            {children}
        </AppShellBlock>
    );
}
