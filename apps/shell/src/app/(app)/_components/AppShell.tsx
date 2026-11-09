"use client";

import { Suspense, use, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { PendingText } from "@os-playground/blocks/pending";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Toaster } from "@os-playground/ui/components/toast";
import { LogOut, Users } from "@os-playground/ui/icons";

import { initialOf, logout, type Me } from "@/lib/meApi";
import type { NavLists } from "@/lib/navLists";
import { paths } from "@/lib/paths";

import { IconNav } from "./IconNav";
import { OrgSwitcher, OrgSwitcherFrame } from "./OrgSwitcher";
import { SideNav } from "./SideNav";
import { TopBar } from "./TopBar";

/**
 * 이 앱의 셸. Slack 의 배치를 따른다(2026-11-08 화면 사진): 맨 위 띠(조직 스위처 여닫기 · 뒤로 · 앞으로 · 검색), 그 아래 왼쪽부터
 * 아이콘 줄(맨 위 지금 조직의 칸, 홈 · 내 활동 · 루트 메뉴, 맨 아래 새 대화와 계정) · 판 하나. 판 안에 겹으로 바뀌는
 * 사이드바(맨 위는 조직의 사이드바, 루트 메뉴로 들어가면 그 메뉴의 사이드바)와 본문이 테두리 한 줄을 사이에 두고 선다. 사이드바의 생김새와
 * 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖는다(`frame="framed"`).
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ **조직 레일(Slack 의 워크스페이스 스위처)은 두지 않는다**(2026-11-09). Slack 에서 스위처를 숨긴 모양을 늘 쓴다.
 * ⚠ 사이드바 머리의 브랜드는 지금 조직의 이름이고 누르면 처음 화면으로 간다. 조직은 아이콘 줄 맨 위의 지금 조직 칸(`OrgSwitcher`)에서 바꾼다.
 * ⚠ 계정 자리는 아이콘 줄 맨 아래의 얼굴이다. 펼치면 이름 · 조직과 「멤버」(12c) · 「로그아웃」이 선다.
 * ⚠ **들어온 사람과 사이드바 목록은 레이아웃이 서버에서 읽어 약속으로 넘긴다(`loadShell`).** 조직 칸 · 브랜드 · 계정 자리 · 사이드바가 저마다
 *    `<Suspense>` 안에서 `use()` 로 읽고, 기다리는 동안에는 같은 자리 · 같은 크기의 얼굴(막대)이 선다. 셸의 틀은 값을 기다리지 않는다.
 *    세션이 없거나 소속이 없으면 서버의 관문(`Gate`)과 프록시가 로그인 · 온보딩으로 보낸다.
 * ⚠ 토스트는 셸이 한 번 깔아 둔다(`Toaster`). 화면은 `@os-playground/ui/components/toast` 의 `toast.add()` 로 띄운다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

const WIDTHS = { "--icon-nav-width": "4.5rem" } as CSSProperties;

/**
 * 계정 자리. 아이콘 줄 맨 아래의 얼굴이고, 펼치면 이름 · 조직과 「멤버」 · 「로그아웃」이 선다. 조직을 바꾸는 것은
 * `OrgSwitcher` 가 한다. 들어온 사람이 오기 전(`me` 가 없을 때)에는 얼굴 자리만 막대로 선다
 */
function AccountRow({ me }: { readonly me?: Me })
{
    const name = me?.user.name ?? "";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger disabled={me === undefined} className="rounded-lg outline-offset-2 hover:opacity-90" aria-label="계정과 조직">
                <Avatar className="size-9 rounded-lg after:rounded-lg"><AvatarFallback className="rounded-lg">{me === undefined ? <PendingText length={1} /> : initialOf(name)}</AvatarFallback></Avatar>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="right" className="min-w-56">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>{me === undefined ? "계정" : `${name} · ${me.current.name}`}</DropdownMenuLabel>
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
            <div className="flex h-svh flex-col bg-background" style={WIDTHS}>
                <TopBar me={me} />
                <div className="flex min-h-0 flex-1">
                    <IconNav
                        switcher={<Suspense fallback={<OrgSwitcherFrame />}><OrgSwitcher me={me} /></Suspense>}
                        account={<Suspense fallback={<AccountRow />}><Account me={me} /></Suspense>} />
                    <div className="relative mr-2 mb-2 min-w-0 flex-1 overflow-hidden rounded-[var(--surface-radius-lg)] border border-sidebar-border">
                        <AppShellBlock
                            brand={{
                                mark: <Suspense fallback={<PendingText length={1} />}><OrgMark me={me} /></Suspense>,
                                name: <Suspense fallback={<PendingText length={8} />}><OrgName me={me} /></Suspense>,
                                render: <Link href={paths.home()} />,
                            }}
                            groups={GROUPS}
                            nav={<SideNav lists={lists} />}
                            title={null}
                            labels={LABELS}
                            layout="full"
                            frame="framed"
                        >
                            {children}
                        </AppShellBlock>
                    </div>
                </div>
            </div>
        </Toaster>
    );
}
