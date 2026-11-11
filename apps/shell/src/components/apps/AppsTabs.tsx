"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Code } from "@os-playground/ui/icons";

import { appsTabOf } from "@/lib/nav";
import { paths } from "@/lib/paths";

/**
 * 앱 화면의 위 탭: 앱 · 기본 앱, 그리고 끝의 「개발자 콘솔」(2026-11-11). 앱은 사이드바에 2차 겹을 두지 않고 맨 위 겹에 머문다.
 * 탭은 주소가 정한다(`appsTabOf`). 「개발자 콘솔」은 다른 앱(`apps/console`)이라 탭이 아니라 그리로 가는 링크다.
 */
const TABS = [
    { tab: "apps", label: "앱", href: paths.apps() },
    { tab: "defaults", label: "기본 앱", href: paths.linkDefaults() },
] as const;

const ITEM = "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground";

export function AppsTabs()
{
    const current = appsTabOf(usePathname());

    return (
        <nav aria-label="앱" data-slot="apps-tabs" className="flex flex-wrap items-center gap-1">
            {TABS.map((item) => (
                <Link key={item.tab} href={item.href} aria-current={item.tab === current ? "page" : undefined} className={ITEM}>
                    {item.label}
                </Link>
            ))}
            <a href={paths.console()} className={ITEM}>
                <Code className="size-4" aria-hidden />
                개발자 콘솔
            </a>
        </nav>
    );
}
