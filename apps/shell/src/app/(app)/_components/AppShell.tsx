"use client";

import { Suspense, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Toaster } from "@os-playground/ui/components/toast";
import { Check, ChevronsUpDown, LogOut, Users } from "@os-playground/ui/icons";

import { fetchMe, initialOf, logout, switchOrg, type Me } from "@/lib/meApi";
import { paths } from "@/lib/paths";

import { OrgRail, OrgRailFrame } from "./OrgRail";
import { SideNav } from "./SideNav";

/**
 * 이 앱의 셸. 맨 왼쪽에 조직 레일(Slack), 그 옆에 겹으로 바뀌는 사이드바(맨 위는 조직의 사이드바, 루트 메뉴로 들어가면 Console 의
 * 사이드바), 그리고 본문이다. 사이드바의 생김새와 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖는다.
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ **레일은 블록 밖에 서고, 블록의 사이드바 판을 레일의 폭만큼 오른쪽으로 민다.** 블록의 사이드바는 화면 왼쪽에 붙박인(`fixed`)
 *    판이라 그냥 두면 레일을 덮는다. 블록을 고치지 않고 판의 자리(`data-slot="sidebar-container"`)만 이 셸이 옮긴다.
 *    블록이나 ui 의 사이드바가 그 이름을 바꾸면 레일이 다시 덮이므로 함께 맞춘다.
 * ⚠ 사이드바 머리의 브랜드는 지금 조직의 이름이다(Slack 의 작업 공간 이름). 계정 자리는 Console 처럼 얼굴 · 이름 · 조직 · ▾ 이고,
 *    펼치면 속한 조직들과 「구성원」(12c) · 「로그아웃」이 선다.
 * ⚠ **들어온 사람과 조직은 셸이 한 번 읽는다(`/api/me`).** 세션이 없으면 로그인으로, 어느 조직의 구성원도 아니면 온보딩(`/welcome`)으로 보낸다.
 *    서버의 관문(`Gate`)과 프록시가 먼저 보내지만, 화면을 연 채로 세션이 끝나면 여기서 잡는다.
 * ⚠ 레일은 지금 주소로 배지를 다시 세므로 `<Suspense>` 안에 둔다. 기다리는 동안에는 배지 없는 같은 레일이 선다.
 * ⚠ 토스트는 셸이 한 번 깔아 둔다(`Toaster`). 화면은 `@os-playground/ui/components/toast` 의 `toast.add()` 로 띄운다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

const RAIL = { "--org-rail-width": "3.75rem" } as CSSProperties;

function Account({ me }: { readonly me?: Me })
{
    const name = me?.user.name ?? "";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-sidebar-accent" aria-label="계정과 조직">
                <Avatar size="sm"><AvatarFallback>{initialOf(name)}</AvatarFallback></Avatar>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-[length:var(--ui-text-sm)] font-medium">{name}</span>
                    <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{me?.current.name ?? ""}</span>
                </span>
                <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="min-w-56">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>조직</DropdownMenuLabel>
                    {(me?.organizations ?? []).map((organization) => (
                        <DropdownMenuItem
                            key={organization.id}
                            onClick={() =>
                            {
                                if (organization.id !== me?.current.id)
                                {
                                    void switchOrg(organization.id).then((sent) => sent.ok && window.location.assign(paths.home()));
                                }
                            }}
                        >
                            {organization.id === me?.current.id ? <Check aria-hidden /> : <span aria-hidden className="size-4" />}
                            {organization.name}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href={paths.members()} />}><Users aria-hidden />구성원</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void logout().then(() => window.location.assign(paths.login()))}><LogOut aria-hidden />로그아웃</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function AppShell({ children }: { readonly children: ReactNode })
{
    const [me, setMe] = useState<Me | undefined>(undefined);

    useEffect(() =>
    {
        let current = true;

        void fetchMe().then((answer) =>
        {
            if (!current)
            {
                return;
            }

            switch (answer.kind)
            {
                case "ready":
                    setMe(answer.me);
                    break;
                case "no-session":
                    window.location.assign(paths.login(`${window.location.pathname}${window.location.search}`));
                    break;
                case "no-access":
                    window.location.assign(paths.welcome());
                    break;
                case "failed":
                    break;
            }
        });

        return () =>
        {
            current = false;
        };
    }, []);

    const org = me?.current.name ?? "";

    return (
        <Toaster>
            <div className="flex h-svh bg-background" style={RAIL}>
                <Suspense fallback={<OrgRailFrame me={me} />}>
                    <OrgRail me={me} />
                </Suspense>
                <div className="relative min-w-0 flex-1 md:[&_[data-slot=sidebar-container]]:left-[var(--org-rail-width)]!">
                    <AppShellBlock
                        brand={{ mark: initialOf(org), name: org, render: <Link href={paths.home()} /> }}
                        groups={GROUPS}
                        nav={<SideNav />}
                        title={null}
                        user={<Account me={me} />}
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
