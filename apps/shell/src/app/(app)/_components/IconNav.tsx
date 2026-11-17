"use client";

import { Suspense, use } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Bell, Home } from "@os-playground/ui/icons";
import type { IconComponent } from "@os-playground/ui/icons/names";
import { cn } from "@os-playground/ui/lib/utils";

import { activityBadge, layerOf } from "@/lib/nav";
import { navigation, paths } from "@/lib/paths";
import type { ShellSnapshot } from "@/lib/shellView";

/**
 * 아이콘 줄. Slack 의 맨 왼쪽 줄(홈 · DM · 내 활동 · 파일 …)을 따른다(화면 사진): 아이콘 위, 이름 아래의 칸이 세로로 서고,
 * 맨 아래에 계정 얼굴이 선다. 새 대화는 사이드바의 「새로 만들기」가 연다.
 *
 * ⚠ 조직은 여기서 선택하지 않는다. 사이드바 헤더의 조직 이름이 조직 선택을 펼친다(`OrgMenu`).
 * ⚠ 「내 활동」의 배지는 지금 조직에서 승인을 기다리는 세션의 수와 읽지 않은 알림의 수를 더한 것이다(채널의 스레드도 센다). 두 수는 서버가 읽어 오고(`loadShell`),
 *    바뀌었다는 신호(`ShellLive`)가 오면 서버가 다시 읽어 맞춘다. 브라우저가 시계로 세지 않는다.
 * ⚠ 칸은 「홈」 · 「내 활동」 · 루트 메뉴(`navigation.roots`)다. 에이전트 · 드라이브를 누르면 사이드바가 그 메뉴의 2차 겹으로 바뀌고, 앱 · 사용자 지정은 맨 위 겹에 머문다(`SideNav`, `drills`).
 *    「홈」은 맨 위 겹(팀 · 채널 · DM)이다.
 * ⚠ 루트 메뉴의 목록은 「루트 메뉴」로 읽힌다. 칸의 차례와 이름은 `navigation.roots` 가 정한다.
 * ⚠ 지금 칸은 주소가 정한다(`layerOf`). 주소는 요청 시점 값이라 `<Suspense>` 안에서 읽고, 기다리는 동안에는 아무것도 켜지 않은 같은 줄이 선다.
 */
const LAYER_IN = ["layer-in"];

function Tile({ href, label, icon: Icon, active, transition = false, badge }: {
    readonly href: string;
    readonly label: string;
    readonly icon: IconComponent;
    readonly active: boolean;
    readonly transition?: boolean;
    /** 배지의 수와 읽어 주는 이름. 수가 0 이면 배지가 서지 않는다 */
    readonly badge?: { readonly count: number; readonly label: string };
})
{
    return (
        <li>
            <Link
                href={href}
                {...(transition ? { transitionTypes: LAYER_IN } : {})}
                aria-current={active ? "page" : undefined}
                {...(badge === undefined || badge.count === 0 ? {} : { "aria-label": badge.label })}
                className="group/tile flex w-16 flex-col items-center gap-1 text-center text-[length:var(--ui-text-xs)] leading-tight font-medium text-foreground/80 hover:text-foreground"
            >
                <span
                    aria-hidden
                    className={cn(
                        "relative flex size-9 items-center justify-center rounded-lg transition-colors group-hover/tile:bg-foreground/10 [&_svg]:size-5",
                        active && "bg-foreground/15 group-hover/tile:bg-foreground/15",
                    )}
                >
                    <Icon />
                    {badge === undefined || badge.count === 0
                        ? null
                        : (
                            <span className="absolute -top-1 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive-soft px-1 text-[length:var(--ui-text-xs)] font-semibold text-destructive ring-2 ring-background">
                                {badge.count}
                            </span>
                        )}
                </span>
                <span className="w-full break-keep">{label}</span>
            </Link>
        </li>
    );
}

function Tiles({ pathname, waiting = 0, unread = 0 }: { readonly pathname: string; readonly waiting?: number; readonly unread?: number })
{
    const layer = pathname === "" ? undefined : layerOf(pathname);
    const inbox = pathname === paths.inbox() || pathname.startsWith(`${paths.inbox()}/`);

    return (
        <>
            <ul className="flex flex-col items-center gap-3">
                <Tile href={paths.home()} label="홈" icon={Home} active={layer === "home" && !inbox} />
                <Tile href={paths.inbox()} label="내 활동" icon={Bell} active={inbox} badge={activityBadge("내 활동", waiting, unread)} />
            </ul>
            <ul aria-label="루트 메뉴" className="flex flex-col items-center gap-3">
                {navigation.roots.map((item) => (
                    <Tile key={item.href} href={item.href} label={item.label} icon={item.icon} active={item.root === layer} transition />
                ))}
            </ul>
        </>
    );
}

function LiveTiles({ shell }: { readonly shell: Promise<ShellSnapshot> })
{
    const { waiting, unread } = use(shell);

    return <Tiles pathname={usePathname()} waiting={waiting} unread={unread} />;
}

export function IconNav({ shell, account }: { readonly shell: Promise<ShellSnapshot>; readonly account: React.ReactNode })
{
    return (
        <nav aria-label="메뉴" className="flex w-[var(--icon-nav-width)] shrink-0 flex-col items-center gap-3 py-3">
            <Suspense fallback={<Tiles pathname="" />}>
                <LiveTiles shell={shell} />
            </Suspense>
            <div className="mt-auto flex flex-col items-center gap-3">
                {account}
            </div>
        </nav>
    );
}
