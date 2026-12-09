"use client";

import { Suspense, use, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";

import { AppShell as AppShellBlock } from "@os-playground/blocks/app-shell";
import { PendingText } from "@os-playground/blocks/pending";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Toaster } from "@os-playground/ui/components/toast";
import { Globe, LogOut, ShieldCheck, Users } from "@os-playground/ui/icons";

import { setDebugMode, useDebugMode } from "@/components/screen/useDebugMode";
import { initialOf, logout, type Me } from "@/lib/meApi";
import { paths } from "@/lib/paths";
import type { ShellSnapshot } from "@/lib/shellView";
import { ViewerContext } from "@/lib/useViewer";

import { IconNav } from "./IconNav";
import { OrgMenu } from "./OrgMenu";
import { ShellLive } from "./ShellLive";
import { SideNav } from "./SideNav";

/**
 * 이 앱의 셸. Slack 의 배치를 따른다(2026-11-08 화면 사진): 맨 위 띠 없이 위까지 꽉 채워, 왼쪽부터
 * 아이콘 줄(홈 · 내 활동 · 루트 메뉴, 맨 아래 계정) · 버전 하나. 버전 안에 겹으로 바뀌는
 * 사이드바(맨 위는 조직의 사이드바, 루트 메뉴로 들어가면 그 메뉴의 사이드바)와 본문이 테두리 한 줄을 사이에 두고 선다. 사이드바의 생김새와
 * 규격은 `@os-playground/blocks` 의 `AppShell` 이 갖는다(`frame="framed"`).
 *
 * ⚠ **`layout="full"` 이다.** 화면마다 제 머리를 갖고, 사이드바 여닫기 단추도 그 머리에 둔다.
 * ⚠ 사이드바 머리의 브랜드는 지금 조직의 이름이고, 누르면 조직 선택가 펼쳐진다(`OrgMenu`). 처음 화면은 아이콘 줄의 「홈」으로 간다.
 * ⚠ 계정 자리는 아이콘 줄 맨 아래의 얼굴이다. 펼치면 이름 · 조직과 「멤버」(12c) · 「로그아웃」이 선다.
 * ⚠ **들어온 사람과 배지의 수 · 사이드바 목록은 레이아웃이 서버에서 읽어 약속으로 넘긴다(`loadShell`).** 브랜드 · 계정 자리 · 사이드바가 저마다
 *    `<Suspense>` 안에서 `use()` 로 읽고, 기다리는 동안에는 같은 자리 · 같은 크기의 얼굴(막대)이 선다. 셸의 프레임은 값을 기다리지 않는다.
 *    세션이 없거나 소속이 없으면 서버의 관문(`Gate`)과 프록시가 로그인 · 온보딩으로 보낸다.
 *    셸의 값이 바뀌면 신호(`ShellLive`)가 서버가 다시 읽게 한다. 브라우저가 시계로 창구를 다시 호출하지 않는다.
 * ⚠ 토스트는 셸이 한 번 깔아 둔다(`Toaster`). 화면은 `@os-playground/ui/components/toast` 의 `toast.add()` 로 띄운다.
 */
const GROUPS = [] as const;

const LABELS = { fallbackTitle: "harmonybot" };

const WIDTHS = { "--icon-nav-width": "4.5rem" } as CSSProperties;

/**
 * 계정 자리. 아이콘 줄 맨 아래의 얼굴이고, 펼치면 이름 · 조직과 「멤버」 · 「브라우저 연결」 · 「항상 허용한 것」 · 「디버그 모드」 · 「로그아웃」이 선다. 조직을 바꾸는 것은
 * 사이드바 머리의 `OrgMenu` 가 한다. 들어온 사람이 오기 전(`me` 가 없을 때)에는 얼굴 자리만 막대로 선다.
 * 「디버그 모드」(2026-11-17)는 이 브라우저에만 남는 스위치이고, 켜면 세션 화면에 세션 정보 레일이 선다(`lib/debugMode.ts`)
 */
function AccountRow({ me }: { readonly me?: Me })
{
    const name = me?.user.name ?? "";
    const debug = useDebugMode();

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
                <DropdownMenuItem render={<Link href={paths.browserLink()} />}><Globe aria-hidden />브라우저 연결</DropdownMenuItem>
                <DropdownMenuItem render={<Link href={paths.permissions()} />}><ShieldCheck aria-hidden />항상 허용한 것</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem checked={debug} onCheckedChange={setDebugMode}>디버그 모드</DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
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

export function AppShell({ me, shell, children }: { readonly me: Promise<Me | undefined>; readonly shell: Promise<ShellSnapshot>; readonly children: ReactNode })
{
    return (
        <Toaster>
            <ViewerContext value={me}>
                <Suspense fallback={null}><ShellLive shell={shell} /></Suspense>
                <div className="flex h-svh flex-col bg-background" style={WIDTHS}>
                    <div className="flex min-h-0 flex-1">
                        <IconNav
                            shell={shell}
                            account={<Suspense fallback={<AccountRow />}><Account me={me} /></Suspense>} />
                        <div className="relative my-2 mr-2 min-w-0 flex-1 overflow-hidden rounded-[var(--surface-radius-lg)] border border-sidebar-border">
                            <AppShellBlock
                                brand={{
                                    mark: <Suspense fallback={<PendingText length={1} />}><OrgMark me={me} /></Suspense>,
                                    name: <Suspense fallback={<PendingText length={8} />}><OrgName me={me} /></Suspense>,
                                    render: <OrgMenu me={me} />,
                                }}
                                groups={GROUPS}
                                nav={<SideNav shell={shell} />}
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
            </ViewerContext>
        </Toaster>
    );
}
