"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Schema } from "effect";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { DevBundleView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 앱 하나의 프레임(7d). 헤더는 앱의 이름이고, 그 아래 화면들(대시보드 · 메시지 · 평가 · 플레이그라운드)을 탭 줄로 오간다. Play Console 의 앱 안쪽 메뉴다.
 *
 * ⚠ 탭은 주소다. 지금 주소와 같은 탭이 `aria-current="page"` 로 선다.
 * ⚠ 내 패키지에 없는 앱 번호면 찾지 못했다고 적는다. 창구도 남의 앱은 404 다.
 */
export const APP_TABS = (appId: string): ReadonlyArray<{ readonly label: string; readonly href: string }> => [
    { label: "대시보드", href: paths.app(appId) },
    { label: "메시지", href: paths.appMessages(appId) },
    { label: "평가", href: paths.appEvals(appId) },
    { label: "플레이그라운드", href: paths.appPlayground(appId) },
];

export function AppFrame({ appId, children }: { readonly appId: string; readonly children: ReactNode })
{
    const pathname = usePathname();
    const [bundle, setBundle] = useState<DevBundleView | null | undefined>(undefined);

    useEffect(() =>
    {
        void read(Schema.Array(DevBundleView), paths.devAppsApi()).then((rows) => setBundle(rows?.find((row) => row.bundle.appId === appId) ?? null));
    }, [appId]);

    const name = bundle?.versions[0]?.read.displayName ?? appId;

    return (
        <ScreenFrame title={name}>
            <nav aria-label="앱 메뉴" className="-mt-3 flex gap-1 border-b border-border">
                {APP_TABS(appId).map((tab) => (
                    <Link
                        key={tab.href}
                        href={tab.href}
                        aria-current={pathname === tab.href ? "page" : undefined}
                        className="-mb-px border-b-2 border-transparent px-3 py-2 text-[length:var(--ui-text-sm)] text-muted-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
                    >
                        {tab.label}
                    </Link>
                ))}
            </nav>
            {bundle === null ? <ErrorText>내 앱에서 찾지 못했어요.</ErrorText> : children}
        </ScreenFrame>
    );
}
