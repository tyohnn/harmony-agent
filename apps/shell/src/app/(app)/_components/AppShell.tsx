"use client";

import { Suspense, use, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { PendingText } from "@os-playground/blocks/pending";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Toaster } from "@os-playground/ui/components/toast";
import { Check, ChevronDown, LogOut, Plus, Users } from "@os-playground/ui/icons";

import { initialOf, logout, switchOrg, type Me } from "@/lib/meApi";
import type { NavLists } from "@/lib/navLists";
import { paths } from "@/lib/paths";

import { CreateOrgDialog } from "./CreateOrgDialog";
import { IconNav } from "./IconNav";
import { OrgRail, OrgRailFrame } from "./OrgRail";
import { SideNav } from "./SideNav";
import { TopBar } from "./TopBar";

/**
 * 이 앱의 셸. Slack 의 배치를 따른다(2026-11-08 화면 사진): 맨 위 띠(조직 스위처 여닫기 · 뒤로 · 앞으로 · 검색), 그 아래 왼쪽부터
 * 조직 레일(Slack 의 워크스페이스 스위처) · 아이콘 줄(홈 · 내 활동 · 루트 메뉴, 맨 아래 만들기와 계정) · 판 하나. 판 안에 겹으로 바뀌는
 * 사이드바(맨 위는 조직의 사이드바, 루트 메뉴로 들어가면 그 메뉴의 사이드바)와 본문이 테두리 한 줄을 사이에 두고 선다. 사이드바의 생김새와
 * 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖는다(`frame="framed"`).
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ **조직 레일은 여닫는다**(맨 위 띠의 단추 · ⌘⇧S). 숨긴 상태는 문서의 `data-org-rail` 이 갖고 CSS 로 숨는다(`orgRailToggle`).
 *    좁은 화면(md 아래)에서는 늘 숨는다.
 * ⚠ 사이드바 머리의 브랜드는 지금 조직의 이름이고, 누르면 조직 고르기가 펼쳐진다(Slack 의 작업 공간 이름 ▾). 레일을 숨겨도 조직을 바꿀 수 있다.
 * ⚠ 계정 자리는 아이콘 줄 맨 아래의 얼굴이다. 펼치면 속한 조직들과 「멤버」(12c) · 「로그아웃」이 선다.
 * ⚠ **들어온 사람과 사이드바 목록은 레이아웃이 서버에서 읽어 약속으로 넘긴다(`loadShell`).** 레일 · 브랜드 · 계정 자리 · 사이드바가 저마다
 *    `<Suspense>` 안에서 `use()` 로 읽고, 기다리는 동안에는 같은 자리 · 같은 크기의 얼굴(막대)이 선다. 셸의 틀은 값을 기다리지 않는다.
 *    세션이 없거나 소속이 없으면 서버의 관문(`Gate`)과 프록시가 로그인 · 온보딩으로 보낸다.
 * ⚠ 레일은 지금 주소로 배지를 다시 세므로 `<Suspense>` 안에 둔다. 기다리는 동안에는 조직 자리에 막대 하나가 선 같은 레일이 선다.
 * ⚠ 토스트는 셸이 한 번 깔아 둔다(`Toaster`). 화면은 `@os-playground/ui/components/toast` 의 `toast.add()` 로 띄운다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "OS Playground" };

const RAIL = { "--org-rail-width": "3.75rem", "--icon-nav-width": "4.5rem" } as CSSProperties;

/** 계정 자리. 들어온 사람이 오기 전(`me` 가 없을 때)에는 같은 줄에 얼굴과 이름 · 조직 자리만 막대로 선다 */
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
                    <DropdownMenuLabel>{me === undefined ? "조직" : `${name} · ${me.current.name}`}</DropdownMenuLabel>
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

/** 조직 고르기의 목록. 펼친 뒤에야 그리므로 들어온 사람을 여기서 읽는다 */
function OrgChoices({ me: loading, onAdd }: { readonly me: Promise<Me | undefined>; readonly onAdd: () => void })
{
    const me = use(loading);

    return (
        <>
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
                        <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-[length:var(--ui-text-xs)] font-bold">{initialOf(organization.name)}</span>
                        <span className="min-w-0 flex-1 truncate">{organization.name}</span>
                        {organization.id === me?.current.id ? <Check aria-label="지금 조직" /> : null}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onAdd}><Plus aria-hidden />조직 만들기</DropdownMenuItem>
        </>
    );
}

/**
 * 사이드바 머리의 조직 이름. Slack 처럼 이름 ▾ 를 누르면 조직 고르기가 펼쳐진다. 블록이 이름과 네모 글자를 `children` 으로, 모양을 `className` 으로 넘긴다.
 */
function OrgMenu({ me, className, children }: { readonly me: Promise<Me | undefined>; readonly className?: string; readonly children?: ReactNode })
{
    const [adding, setAdding] = useState(false);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger className={`${className ?? ""} rounded-md px-1 py-0.5 text-left hover:bg-sidebar-accent`} aria-label="조직 고르기">
                    {children}
                    <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-64">
                    <Suspense fallback={null}><OrgChoices me={me} onAdd={() => setAdding(true)} /></Suspense>
                </DropdownMenuContent>
            </DropdownMenu>
            <CreateOrgDialog open={adding} onOpenChange={setAdding} />
        </>
    );
}

export function AppShell({ me, lists, children }: { readonly me: Promise<Me | undefined>; readonly lists: Promise<NavLists>; readonly children: ReactNode })
{
    return (
        <Toaster>
            <div className="flex h-svh flex-col bg-background" style={RAIL}>
                <TopBar me={me} />
                <div className="flex min-h-0 flex-1">
                    {/* 숨긴 레일은 문서의 `data-org-rail` 이 정한다. 좁은 화면에서는 늘 숨는다 */}
                    <div className="in-data-[org-rail=hidden]:hidden">
                        <div className="hidden h-full md:flex">
                            <Suspense fallback={<OrgRailFrame pending />}>
                                <OrgRail me={me} />
                            </Suspense>
                        </div>
                    </div>
                    <IconNav account={<Suspense fallback={<AccountRow />}><Account me={me} /></Suspense>} />
                    <div className="relative mr-2 mb-2 min-w-0 flex-1 overflow-hidden rounded-[var(--surface-radius-lg)] border border-sidebar-border">
                        <AppShellBlock
                            brand={{
                                mark: <Suspense fallback={<PendingText length={1} />}><OrgMark me={me} /></Suspense>,
                                name: <Suspense fallback={<PendingText length={8} />}><OrgName me={me} /></Suspense>,
                                render: <OrgMenu me={me} />,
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
