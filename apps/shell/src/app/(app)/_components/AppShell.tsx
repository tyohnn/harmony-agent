"use client";

import { Suspense, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Toaster } from "@os-playground/ui/components/toast";
import { Check, ChevronsUpDown } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

import { ORG_NAME, OrgRail, OrgRailFrame } from "./OrgRail";
import { SideNav } from "./SideNav";

/**
 * 이 앱의 셸. 맨 왼쪽에 조직 레일(Slack), 그 옆에 겹으로 바뀌는 사이드바(맨 위는 조직의 사이드바, 루트 메뉴로 들어가면 Console 의
 * 사이드바), 그리고 본문이다. 사이드바의 생김새와 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖는다.
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ **레일은 블록 밖에 서고, 블록의 사이드바 판을 레일의 폭만큼 오른쪽으로 민다.** 블록의 사이드바는 화면 왼쪽에 붙박인(`fixed`)
 *    판이라 그냥 두면 레일을 덮는다. 블록을 고치지 않고 판의 자리(`data-slot="sidebar-container"`)만 이 셸이 옮긴다.
 *    블록이나 ui 의 사이드바가 그 이름을 바꾸면 레일이 다시 덮이므로 함께 맞춘다.
 * ⚠ 사이드바 머리의 브랜드는 조직 이름이다(Slack 의 작업 공간 이름). 계정 자리는 Console 처럼 얼굴 · 이름 · 조직 · ▾ 이고, 로그인이
 *    없어 이 컴퓨터의 사람 하나로 선다.
 * ⚠ 레일은 지금 주소로 배지를 다시 세므로 `<Suspense>` 안에 둔다. 기다리는 동안에는 배지 없는 같은 레일이 선다.
 * ⚠ 토스트는 셸이 한 번 깔아 둔다(`Toaster`). 화면은 `@os-playground/ui/components/toast` 의 `toast.add()` 로 띄운다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

const RAIL = { "--org-rail-width": "3.75rem" } as CSSProperties;

function Account()
{
    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-sidebar-accent" aria-label="계정과 조직">
                <Avatar size="sm"><AvatarFallback>나</AvatarFallback></Avatar>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-[length:var(--ui-text-sm)] font-medium">나</span>
                    <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{ORG_NAME}</span>
                </span>
                <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="min-w-56">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>조직</DropdownMenuLabel>
                    <DropdownMenuItem><Check aria-hidden />{ORG_NAME}</DropdownMenuItem>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function AppShell({ children }: { readonly children: ReactNode })
{
    return (
        <Toaster>
            <div className="flex h-svh bg-background" style={RAIL}>
                <Suspense fallback={<OrgRailFrame />}>
                    <OrgRail />
                </Suspense>
                <div className="relative min-w-0 flex-1 md:[&_[data-slot=sidebar-container]]:left-[var(--org-rail-width)]!">
                    <AppShellBlock
                        brand={{ mark: ORG_NAME.slice(0, 1), name: ORG_NAME, render: <Link href={paths.home()} /> }}
                        groups={GROUPS}
                        nav={<SideNav />}
                        title={null}
                        user={<Account />}
                        labels={LABELS}
                        layout="full"
                    >
                        {children}
                    </AppShellBlock>
                </div>
            </div>
        </Toaster>
    );
}
