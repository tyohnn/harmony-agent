"use client";

import { startTransition, useOptimistic, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { Badge } from "@os-playground/ui/components/badge";
import { Tabs, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { ArrowLeft, CircleCheck } from "@os-playground/ui/icons";

import { LogoTile, LogoTilePending } from "@/components/apps/LogoTile";
import { SkillTile } from "@/app/(app)/skills/_components/SkillRows";
import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";
import { useViewer } from "@/lib/useViewer";

import { hostOf, rowSubtitle } from "../../_components/appMeta";
import { orgAppSubtitle, orgSource } from "../../_components/myApps";
import { tabOfPath, tabsOf, type DetailTab, type TabLink } from "../_lib/appDetail";
import type { AppDetail } from "../_lib/loadAppDetail";

import { HeaderActions } from "./HeaderActions";

/**
 * 앱 상세의 머리와 탭 줄(2026-11-17, 실물 Claude 의 플러그인 상세). 레이아웃(`apps/[id]/layout.tsx`)이 그려 탭과 파일을 옮겨도 다시 서지 않는다.
 *
 * - 「← 앱」(스킬 탐색에서 왔거나 독립 스킬이면 「← 스킬」), 로고 · 이름(스토어 · 카탈로그의 앱이면 확인 표시) · 회색 「만든 곳 · 한 줄 설명」, 오른쪽은 `HeaderActions`.
 * - 탭: 개요 · 권한 · 파일. 탭은 링크이고 주소의 아래 마디다(`/permissions` · `/files/…`). 누른 탭은 곧바로 서고(`useOptimistic`), 본문은 서버가 읽는 동안 기다리는 얼굴이다.
 *
 * ⚠ 「설치됨」 배지는 이름 옆에 세우지 않는다. 추가했는지는 오른쪽의 「✓ 추가됨」이 말한다.
 * ⚠ 탭이 개요 하나뿐이어도 탭 줄은 선다. 기다리는 얼굴과 채운 얼굴의 자리가 같게 하려는 것이다.
 */
interface HeaderView
{
    readonly name: string;
    readonly logo: ReactNode;
    readonly subtitle: string;
    readonly verified: boolean;
    readonly badges?: ReactNode;
}

const viewOf = (detail: Exclude<AppDetail, { readonly kind: "missing" }>, viewer: string | undefined): HeaderView =>
{
    switch (detail.kind)
    {
        case "store":
        {
            const { row } = detail.page;

            return { name: row.read.displayName, logo: <LogoTile name={row.read.displayName} src={logoSrc(row.logo)} />, subtitle: rowSubtitle({ publisher: row.publisherName, description: row.read.description, fallback: "" }), verified: true };
        }
        case "connector":
        {
            const { connector } = detail.page.row;
            const platform = connector.owner.kind === "platform";

            return {
                name: connector.name,
                logo: <LogoTile name={connector.name} src={connector.logo} />,
                subtitle: rowSubtitle({ publisher: platform ? "기본 제공" : "내 커넥터", description: connector.description, fallback: "" }),
                verified: platform || connector.status === "verified",
            };
        }
        case "org":
        {
            const app = detail.page.detail;
            const attached = detail.page.connectors?.find((row) => row.connector.id === app.connectorId);

            return {
                name: app.name,
                logo: <LogoTile name={app.name} src={attached?.connector.logo} />,
                subtitle: `${orgSource(app.createdBy, viewer)} · ${orgAppSubtitle(app.skills)}`,
                verified: false,
                ...(app.archived ? { badges: <Badge variant="secondary">보관됨</Badge> } : {}),
            };
        }
        case "installed":
        {
            const { app } = detail.page;
            const host = hostOf(app.server.url);

            return { name: app.name, logo: <LogoTile name={app.name} src={logoSrc(app.logo)} />, subtitle: rowSubtitle({ publisher: host, description: app.description, fallback: host }), verified: false };
        }
        default:
            return { name: detail.row.name, logo: <SkillTile />, subtitle: rowSubtitle({ publisher: detail.row.publisherName, description: detail.row.description, fallback: "" }), verified: false };
    }
};

function BackLink({ label, href }: { readonly label: string; readonly href: string })
{
    return <Link href={href} className="flex w-fit items-center gap-2 text-[length:var(--ui-text-sm)] hover:underline"><ArrowLeft className="size-4" aria-hidden />{label}</Link>;
}

function useBack(standalone: boolean): { readonly label: string; readonly href: string }
{
    const fromSkills = useSearchParams().get("from") === "skills";

    return standalone || fromSkills ? { label: "스킬", href: paths.skills("store") } : { label: "앱", href: paths.apps() };
}

const hrefOf = (id: string, tab: DetailTab): string => (tab === "overview" ? paths.app(id) : tab === "permissions" ? paths.appPermissions(id) : paths.appFiles(id));

function TabBar({ id, tabs }: { readonly id: string; readonly tabs: ReadonlyArray<TabLink> })
{
    const router = useRouter();
    const [tab, setTab] = useOptimistic<DetailTab>(tabOfPath(usePathname()));

    const choose = (next: DetailTab): void => startTransition(() =>
    {
        setTab(next);
        router.push(hrefOf(id, next));
    });

    return (
        <Tabs value={tab} className="-mb-2">
            <TabsList variant="line" aria-label="앱 탭">
                {tabs.map((each) => (
                    <TabsTrigger
                        key={each.tab}
                        value={each.tab}
                        nativeButton={false}
                        render={(
                            <Link
                                href={hrefOf(id, each.tab)}
                                onNavigate={(event) =>
                                {
                                    event.preventDefault();
                                    choose(each.tab);
                                }}
                            />
                        )}
                    >
                        {each.label}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function Frame({ back, logo, name, verified, badges, subtitle, actions, tabs }: {
    readonly back: { readonly label: string; readonly href: string };
    readonly logo: ReactNode;
    readonly name: ReactNode;
    readonly verified: boolean;
    readonly badges?: ReactNode;
    readonly subtitle: ReactNode;
    readonly actions?: ReactNode;
    readonly tabs: ReactNode;
})
{
    return (
        <>
            <BackLink label={back.label} href={back.href} />
            <header data-slot="app-detail-header" className="flex flex-wrap items-center gap-x-4 gap-y-3">
                {logo}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h1 className="flex flex-wrap items-center gap-2 text-[length:var(--heading-font-size-lg)] leading-[var(--heading-line-height-lg)]">
                        {name}
                        {verified ? <CircleCheck role="img" aria-label="확인된 앱" className="size-4 shrink-0 text-muted-foreground" /> : null}
                        {badges}
                    </h1>
                    <p className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle}</p>
                </div>
                {actions === undefined ? null : <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">{actions}</div>}
            </header>
            {tabs}
        </>
    );
}

export function AppHeader({ detail }: { readonly detail: AppDetail })
{
    const viewer = useViewer();
    const back = useBack(detail.kind === "standalone");

    if (detail.kind === "missing")
    {
        return <><BackLink label={back.label} href={back.href} /><EmptyState title="앱을 찾을 수 없어요" description="삭제했거나 이 조직에서 볼 수 없는 앱이에요." /></>;
    }

    const view = viewOf(detail, viewer);

    return (
        <Frame
            back={back}
            logo={view.logo}
            name={view.name}
            verified={view.verified}
            badges={view.badges}
            subtitle={view.subtitle}
            actions={<HeaderActions detail={detail} />}
            tabs={<TabBar id={detail.id} tabs={tabsOf(detail)} />}
        />
    );
}

/** 머리가 오기 전의 얼굴. 같은 「← 앱」 · 로고 · 이름 · 회색 글 · 탭 줄이 서고 값 자리만 막대다 */
export function AppHeaderPending()
{
    return (
        <div aria-busy className="contents">
            <BackLink label="앱" href={paths.apps()} />
            <header aria-hidden data-slot="app-detail-header" className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <LogoTilePending />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h1 className="text-[length:var(--heading-font-size-lg)] leading-[var(--heading-line-height-lg)]"><PendingText length={8} /></h1>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={18} /></p>
                </div>
            </header>
            <Tabs value="overview" className="-mb-2">
                <TabsList variant="line" aria-hidden>
                    <TabsTrigger value="overview" disabled>개요</TabsTrigger>
                </TabsList>
            </Tabs>
        </div>
    );
}
