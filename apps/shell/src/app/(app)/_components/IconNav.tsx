"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Bell, Home } from "@os-playground/ui/icons";
import type { IconComponent } from "@os-playground/ui/icons/names";
import { cn } from "@os-playground/ui/lib/utils";

import { activityBadge, layerOf, waitingCount } from "@/lib/nav";
import { navigation, paths } from "@/lib/paths";

/**
 * 아이콘 줄. Slack 의 맨 왼쪽 줄(홈 · DM · 내 활동 · 파일 …)을 따른다(화면 사진): 아이콘 위, 이름 아래의 칸이 세로로 서고,
 * 맨 아래에 계정 얼굴이 선다. 새 대화는 사이드바의 「새로 만들기」가 연다.
 *
 * ⚠ 조직은 여기서 고르지 않는다. 사이드바 머리의 조직 이름이 조직 고르기를 펼친다(`OrgMenu`).
 * ⚠ 「내 활동」의 배지는 지금 조직에서 승인을 기다리는 세션의 수다(채널의 스레드도 센다). 주소가 바뀔 때마다 다시 센다.
 * ⚠ 칸은 「홈」 · 「내 활동」 · 루트 메뉴(`navigation.roots`)다. 에이전트 · 드라이브를 누르면 사이드바가 그 메뉴의 2차 겹으로 바뀌고, 앱 · 사용자 지정은 맨 위 겹에 머문다(`SideNav`, `drills`).
 *    「홈」은 맨 위 겹(팀 · 채널 · DM)이다.
 * ⚠ 루트 메뉴의 목록은 「루트 메뉴」로 읽힌다. 칸의 차례와 이름은 `navigation.roots` 가 정한다.
 * ⚠ 지금 칸은 주소가 정한다(`layerOf`). 주소는 요청 시점 값이라 `<Suspense>` 안에서 읽고, 기다리는 동안에는 아무것도 켜지 않은 같은 줄이 선다.
 */
const LAYER_IN = ["layer-in"];

const isStatusRow = (value: unknown): value is { readonly status?: string } =>
    typeof value === "object" && value !== null && (!("status" in value) || typeof value.status === "string");

/** 지금 조직에서 승인을 기다리는 세션의 수. 주소가 바뀔 때마다 다시 센다 */
function useWaiting(pathname: string): number
{
    const [badge, setBadge] = useState(0);

    useEffect(() =>
    {
        let current = true;

        void fetch(paths.sessionsApi())
            .then(async (response): Promise<unknown> => (response.ok ? response.json() : []))
            .then((body) =>
            {
                if (current)
                {
                    setBadge(Array.isArray(body) ? waitingCount(body.filter(isStatusRow)) : 0);
                }
            })
            .catch(() => undefined);

        return () =>
        {
            current = false;
        };
    }, [pathname]);

    return badge;
}

/** 읽지 않은 알림을 다시 세는 주기 */
const UNREAD_MS = 30_000;

/** 지금 조직에서 부른 사람이 읽지 않은 알림의 수. 주소가 바뀔 때와 30초마다 다시 센다(알림은 이 화면이 모르는 사이에 온다) */
function useUnread(pathname: string): number
{
    const [unread, setUnread] = useState(0);

    useEffect(() =>
    {
        let current = true;
        const count = (): void =>
        {
            void fetch(`${paths.inboxApi()}?unread=1`)
                .then(async (response): Promise<unknown> => (response.ok ? response.json() : []))
                .then((body) =>
                {
                    if (current)
                    {
                        setUnread(Array.isArray(body) ? body.length : 0);
                    }
                })
                .catch(() => undefined);
        };
        const timer = setInterval(count, UNREAD_MS);

        count();

        return () =>
        {
            current = false;
            clearInterval(timer);
        };
    }, [pathname]);

    return unread;
}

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

function LiveTiles()
{
    const pathname = usePathname();

    return <Tiles pathname={pathname} waiting={useWaiting(pathname)} unread={useUnread(pathname)} />;
}

export function IconNav({ account }: { readonly account: React.ReactNode })
{
    return (
        <nav aria-label="메뉴" className="flex w-[var(--icon-nav-width)] shrink-0 flex-col items-center gap-3 py-3">
            <Suspense fallback={<Tiles pathname="" />}>
                <LiveTiles />
            </Suspense>
            <div className="mt-auto flex flex-col items-center gap-3">
                {account}
            </div>
        </nav>
    );
}
