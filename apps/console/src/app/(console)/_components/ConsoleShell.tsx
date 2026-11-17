"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { AppShell, AppShellAccount, AppShellNav, type AppShellNavItem } from "@os-playground/blocks/app-shell";
import { Toaster } from "@os-playground/ui/components/toast";
import { Contact, ExternalLink, LayoutGrid, ShieldCheck, Webhook } from "@os-playground/ui/icons";

import { fetchMe, logout, type Me } from "@/lib/meApi";
import { paths } from "@/lib/paths";

/**
 * 콘솔의 셸. Play Console · App Store Connect 처럼 사이드바 하나와 본문이다. 생김새는 `@os-playground/blocks` 의 `AppShell` 이 갖는다.
 *
 * ⚠ **조직을 선택하지 않는다.** 개발자 프로필 · 커넥터 · 패키지는 사람 하나의 것이고 조직의 경계를 건넌다(7c). 그래서 조직 선택이 없다.
 * ⚠ 「심사」는 심사자(`OS_REVIEWERS`)에게만 선다. 창구도 심사자가 아니면 403 이다.
 * ⚠ 들어온 사람은 셸이 한 번 읽는다(`/api/me`). 세션이 끝나면 로그인으로, 어느 조직의 구성원도 아니면 `/no-access` 로 보낸다.
 */
const DEVELOPER: ReadonlyArray<AppShellNavItem> = [
    { label: "내 앱", base: paths.apps(), icon: LayoutGrid, render: <Link href={paths.apps()} /> },
    { label: "커넥터", base: paths.connectors(), icon: Webhook, render: <Link href={paths.connectors()} /> },
    { label: "개발자 프로필", base: paths.profile(), icon: Contact, render: <Link href={paths.profile()} /> },
];

const REVIEWER: ReadonlyArray<AppShellNavItem> = [
    { label: "심사", base: paths.review(), icon: ShieldCheck, render: <Link href={paths.review()} /> },
];

const FOOTER: ReadonlyArray<ReadonlyArray<AppShellNavItem>> = [[
    { label: "스토어 열기", base: "/__shell", icon: ExternalLink, render: <a href={paths.shell()} target="_blank" rel="noreferrer" /> },
]];

const LABELS = { fallbackTitle: "개발자 콘솔" };

function Nav({ groups }: { readonly groups: ReadonlyArray<ReadonlyArray<AppShellNavItem>> })
{
    return <AppShellNav groups={groups} pathname={usePathname()} />;
}

export function ConsoleShell({ children }: { readonly children: ReactNode })
{
    const [me, setMe] = useState<Me | undefined>(undefined);

    useEffect(() =>
    {
        let current = true;

        void fetchMe().then((answer) =>
        {
            if (!current)
            {
                return;
            }

            switch (answer.kind)
            {
                case "ready":
                    setMe(answer.me);
                    break;
                case "no-session":
                    window.location.assign(paths.login(`${window.location.pathname}${window.location.search}`));
                    break;
                case "no-access":
                    window.location.assign(paths.noAccess());
                    break;
                case "failed":
                    break;
            }
        });

        return () =>
        {
            current = false;
        };
    }, []);

    const groups = me?.reviewer === true ? [DEVELOPER, REVIEWER] : [DEVELOPER];

    return (
        <Toaster>
            <AppShell
                brand={{ mark: "C", name: "개발자 콘솔", render: <Link href={paths.home()} /> }}
                groups={groups}
                nav={<Nav groups={groups} />}
                title={null}
                footerGroups={FOOTER}
                user={me === undefined
                    ? <AppShellAccount loading />
                    : (
                        <AppShellAccount
                            email={me.user.name}
                            {...(me.publisher === null ? {} : { org: me.publisher.displayName })}
                            onSignOut={async () =>
                            {
                                await logout();
                                window.location.assign(paths.login());
                            }}
                        />
                    )}
                labels={LABELS}
                layout="full"
            >
                {children}
            </AppShell>
        </Toaster>
    );
}
