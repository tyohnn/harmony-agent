"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@os-playground/ui/lib/utils";

import { paths } from "@/lib/paths";

/**
 * 사용자 지정의 위 탭(2026-11-09). 사이드바에 2차 겹을 두지 않고 한 화면의 탭으로 묶는다.
 * 스킬 · 커넥터는 「앱」 한 곳으로 옮겨(2026-11-16) 지금은 기본 앱(2026-11-17 에 「앱」에서 옮겼다)이다. 팀 템플릿은 팀과 함께 걷었다(2026-11-20).
 * 깃허브는 앱 › 깃허브로 옮겼다(2026-12-09).
 * 탭은 주소가 정한다. 탭을 바꾸면 보기(`?view=`)와 검색(`?q=`)은 새 탭의 처음으로 돌아간다.
 */
const TABS = [
    { tab: "defaults", label: "기본 앱", href: paths.linkDefaults(), base: "/customize/defaults" },
] as const;

const isIn = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`);

export function CustomizeTabs()
{
    const pathname = usePathname();

    return (
        <nav aria-label="사용자 지정" data-slot="customize-tabs" className="flex flex-wrap items-center gap-1">
            {TABS.map((tab) => (
                <Link
                    key={tab.base}
                    href={tab.href}
                    aria-current={isIn(pathname, tab.base) ? "page" : undefined}
                    className={cn(
                        "inline-flex h-[var(--control-height-sm)] items-center rounded-lg px-3 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground",
                    )}
                >
                    {tab.label}
                </Link>
            ))}
        </nav>
    );
}
