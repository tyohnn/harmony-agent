"use client";

import { Suspense, use, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { PendingText } from "@os-playground/blocks/pending";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Toaster } from "@os-playground/ui/components/toast";
import { Check, ChevronsUpDown, LogOut, Users } from "@os-playground/ui/icons";

import { initialOf, logout, switchOrg, type Me } from "@/lib/meApi";
import type { NavLists } from "@/lib/navLists";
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
 * ⚠ **들어온 사람과 사이드바 목록은 레이아웃이 서버에서 읽어 약속으로 넘긴다(`loadShell`).** 레일 · 브랜드 · 계정 자리 · 사이드바가 저마다
 *    `<Suspense>` 안에서 `use()` 로 읽고, 기다리는 동안에는 같은 자리 · 같은 크기의 얼굴(막대)이 선다. 셸의 틀은 값을 기다리지 않는다.
 *    세션이 없거나 소속이 없으면 서버의 관문(`Gate`)과 프록시가 로그인 · 온보딩으로 보낸다.
 * ⚠ 레일은 지금 주소로 배지를 다시 세므로 `<Suspense>` 안에 둔다. 기다리는 동안에는 조직 자리에 막대 하나가 선 같은 레일이 선다.
 * ⚠ 토스트는 셸이 한 번 깔아 둔다(`Toaster`). 화면은 `@os-playground/ui/components/toast` 의 `toast.add()` 로 띄운다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

const RAIL = { "--org-rail-width": "3.75rem" } as CSSProperties;

/** 계정 자리. 들어온 사람이 오기 전(`me` 가 없을 때)에는 같은 줄에 얼굴과 이름 · 조직 자리만 막대로 선다 */
function AccountRow({ me }: { readonly me?: Me })
{
    const name = me?.user.name ?? "";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger disabled={me === undefined} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-sidebar-accent" aria-label="계정과 조직">
                <Avatar size="sm"><AvatarFallback>{me === undefined ? <PendingText length={1} /> : initialOf(name)}</AvatarFallback></Avatar>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-[length:var(--ui-text-sm)] font-medium">{me === undefined ? <PendingText length={4} /> : name}</span>
                    <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{me === undefined ? <PendingText length={8} /> : me.current.name}</span>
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
                <DropdownMenuItem render={<Link href={paths.members()} />}><Users aria-hidden />멤버</DropdownMenuItem>
                <DropdownMenuItem onClick={() => void logout().then(() => window.location.assign(paths.login()))}><LogOut aria-hidden />로그아웃</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Account({ me }: { readonly me: Promise<Me | undefined> })
{
    return <AccountRow me={use(me)} />;
}

/** 브랜드의 네모 글자와 이름. 지금 조직의 것이다 */
function OrgMark({ me }: { readonly me: Promise<Me | undefined> })
{
    return initialOf(use(me)?.current.name ?? "");
}

function OrgName({ me }: { readonly me: Promise<Me | undefined> })
{
    return use(me)?.current.name ?? "";
}

export function AppShell({ me, lists, children }: { readonly me: Promise<Me | undefined>; readonly lists: Promise<NavLists>; readonly children: ReactNode })
{
    return (
        <Toaster>
            <div className="flex h-svh bg-background" style={RAIL}>
                <Suspense fallback={<OrgRailFrame pending />}>
                    <OrgRail me={me} />
                </Suspense>
                <div className="relative min-w-0 flex-1 md:[&_[data-slot=sidebar-container]]:left-[var(--org-rail-width)]!">
                    <AppShellBlock
                        brand={{
                            mark: <Suspense fallback={<PendingText length={1} />}><OrgMark me={me} /></Suspense>,
                            name: <Suspense fallback={<PendingText length={8} />}><OrgName me={me} /></Suspense>,
                            render: <Link href={paths.home()} />,
                        }}
                        groups={GROUPS}
                        nav={<SideNav lists={lists} />}
                        title={null}
                        user={<Suspense fallback={<AccountRow />}><Account me={me} /></Suspense>}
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
