"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Bell, Home, Plus } from "@os-playground/ui/icons";
import type { IconComponent } from "@os-playground/ui/icons/names";
import { cn } from "@os-playground/ui/lib/utils";

import { layerOf } from "@/lib/nav";
import { navigation, paths } from "@/lib/paths";

/**
 * 아이콘 줄. Slack 의 조직 레일 옆 줄(홈 · DM · 내 활동 · 파일 …)을 따른다(화면 사진): 아이콘 위, 이름 아래의 칸이 세로로 서고,
 * 맨 아래에 「새 대화」와 계정 얼굴이 선다.
 *
 * ⚠ 조직 목록(레일)을 숨기면 맨 위에 지금 조직의 칸이 서고, 마우스를 올리면 조직 고르기가 펼쳐진다(Slack 과 같다).
 * ⚠ 칸은 「홈」 · 「내 활동」 · 루트 메뉴(`navigation.roots`)다. 루트 메뉴를 누르면 사이드바가 그 메뉴의 2차 겹으로 바뀐다(`SideNav`).
 *    「홈」은 맨 위 겹(팀 · 채널 · DM)이다.
 * ⚠ 루트 메뉴의 목록은 「루트 메뉴」로 읽힌다. 칸의 차례와 이름은 `navigation.roots` 가 정한다.
 * ⚠ 지금 칸은 주소가 정한다(`layerOf`). 주소는 요청 시점 값이라 `<Suspense>` 안에서 읽고, 기다리는 동안에는 아무것도 켜지 않은 같은 줄이 선다.
 */
const LAYER_IN = ["layer-in"];

function Tile({ href, label, icon: Icon, active, transition = false }: {
    readonly href: string;
    readonly label: string;
    readonly icon: IconComponent;
    readonly active: boolean;
    readonly transition?: boolean;
})
{
    return (
        <li>
            <Link
                href={href}
                {...(transition ? { transitionTypes: LAYER_IN } : {})}
                aria-current={active ? "page" : undefined}
                className="group/tile flex w-16 flex-col items-center gap-1 text-center text-[length:var(--ui-text-xs)] leading-tight font-medium text-foreground/80 hover:text-foreground"
            >
                <span
                    aria-hidden
                    className={cn(
                        "flex size-9 items-center justify-center rounded-lg transition-colors group-hover/tile:bg-foreground/10 [&_svg]:size-5",
                        active && "bg-foreground/15 group-hover/tile:bg-foreground/15",
                    )}
                >
                    <Icon />
                </span>
                <span className="w-full break-keep">{label}</span>
            </Link>
        </li>
    );
}

function Tiles({ pathname }: { readonly pathname: string })
{
    const layer = pathname === "" ? undefined : layerOf(pathname);
    const inbox = pathname === paths.inbox() || pathname.startsWith(`${paths.inbox()}/`);

    return (
        <>
            <ul className="flex flex-col items-center gap-3">
                <Tile href={paths.home()} label="홈" icon={Home} active={layer === "home" && !inbox} />
                <Tile href={paths.inbox()} label="내 활동" icon={Bell} active={inbox} />
            </ul>
            <ul aria-label="루트 메뉴" className="flex flex-col items-center gap-3">
                {navigation.roots.map((item) => (
                    <Tile key={item.href} href={item.href} label={item.label} icon={item.icon} active={item.root === layer} transition />
                ))}
            </ul>
        </>
    );
}

function LiveTiles()
{
    return <Tiles pathname={usePathname()} />;
}

export function IconNav({ switcher, account }: { readonly switcher: React.ReactNode; readonly account: React.ReactNode })
{
    return (
        <nav aria-label="메뉴" className="flex w-[var(--icon-nav-width)] shrink-0 flex-col items-center gap-3 pb-3">
            {/* 조직 목록(레일)을 숨겼거나 좁은 화면이면 맨 위에 지금 조직의 칸이 선다(`OrgSwitcher`) */}
            <div className="hidden pt-1 pb-3 max-md:flex in-data-[org-rail=hidden]:flex">{switcher}</div>
            <Suspense fallback={<Tiles pathname="" />}>
                <LiveTiles />
            </Suspense>
            <div className="mt-auto flex flex-col items-center gap-3">
                <Link
                    href={paths.sessions()}
                    aria-label="새 대화"
                    className="flex size-9 items-center justify-center rounded-full bg-foreground/10 text-foreground/80 hover:bg-foreground/20 hover:text-foreground [&_svg]:size-5"
                >
                    <Plus aria-hidden />
                </Link>
                {account}
            </div>
        </nav>
    );
}
