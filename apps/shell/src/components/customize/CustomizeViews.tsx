"use client";

import { use } from "react";
import { usePathname } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Layers } from "@os-playground/ui/icons";

import { AppsBar } from "@/components/apps/AppsTabs";
import { MyConnectors } from "@/components/apps/MyConnectors";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { AppsScreen } from "@/app/(app)/apps/_components/AppsScreen";
import type { AppsData } from "@/app/(app)/apps/_lib/loadApps";
import type { ConnectorsData } from "@/app/(app)/apps/_lib/loadConnectors";
import { StoreBody, StoreScreen } from "@/app/(app)/apps/store/_components/StoreScreen";
import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { SkillExplore, sectionTitle } from "@/app/(app)/skills/_components/SkillExplore";
import { SkillFilterMenu } from "@/app/(app)/skills/_components/SkillFilterMenu";
import { SkillSortMenu } from "@/app/(app)/skills/_components/SkillSortMenu";
import { SkillsScreen } from "@/app/(app)/skills/_components/SkillsScreen";
import type { SkillsData } from "@/app/(app)/skills/_lib/loadSkills";
import { TemplatesList } from "@/app/(app)/teams/templates/_components/TemplatesList";
import { paths } from "@/lib/paths";
import type { TemplateRow } from "@/lib/templatesApi";

import { CustomizeBar } from "./CustomizeFrame";
import { ExploreAddMenu } from "./ExploreAddMenu";
import { ViewSwitch } from "./ViewSwitch";
import { viewParamsOf } from "./view";

/**
 * 스킬 · 커넥터 · 앱 세 화면의 「내 항목 / 스토어」. 페이지가 `searchParams` 의 약속을 기다리지 않고 넘기면 여기서 `use()` 로 읽는다.
 * 스킬 · 커넥터의 위 줄(`ViewSwitch`)은 사용자 지정의 공통 프레임(`CustomizeFrame`)의 탭 줄 오른쪽 자리에 끼우고(`CustomizeBar`), 앱은 화면 머리의 `toolbar` 자리에 선다.
 */
type Search = Promise<{ view?: string; q?: string; sort?: string; section?: string; category?: string }>;

/** `data` 는 서버가 읽은 값이다(`apps/_lib/loadConnectors.ts`). 보는 쪽(내 항목 · 스토어)의 것만 온다 */
export function ConnectorsView({ searchParams, data }: { readonly searchParams: Search; readonly data: ConnectorsData })
{
    const params = viewParamsOf(use(searchParams));

    return (
        <>
            <CustomizeBar><ViewSwitch inBar params={params} label="커넥터" storeLabel="탐색"><ExploreAddMenu params={params} what="커넥터" /></ViewSwitch></CustomizeBar>
            {data.kind === "mine" ? <MyConnectors view={data.view} query={params.query} /> : <StoreBody data={{ kind: "connectors", rows: data.rows }} query={params.query} />}
        </>
    );
}

/** `templates` 는 서버가 읽은 목록이다(「내 항목」일 때만 읽는다). 읽지 못했으면 `undefined` 다 */
export function TemplatesView({ searchParams, templates }: { readonly searchParams: Search; readonly templates?: ReadonlyArray<TemplateRow> | undefined })
{
    const params = viewParamsOf(use(searchParams));

    return (
        <>
            <CustomizeBar><ViewSwitch inBar params={params} label="템플릿" storeLabel="탐색"><ExploreAddMenu params={params} what="템플릿" /></ViewSwitch></CustomizeBar>
            {params.view === "mine"
                ? <TemplatesList templates={templates} query={params.query} />
                : <EmptyState media={<Layers className="size-6" aria-hidden />} title="게시된 템플릿이 아직 없어요" description="팀 설정에서 만든 템플릿은 내 항목에서 볼 수 있어요." />}
        </>
    );
}

/** `data` 는 서버가 읽은 값이다(`apps/_lib/loadApps.ts`). 보는 쪽(내 항목 · 스토어)의 것만 온다 */
export function AppsView({ searchParams, data }: { readonly searchParams: Search; readonly data: AppsData })
{
    const params = viewParamsOf(use(searchParams));
    const toolbar = <AppsBar><ViewSwitch inBar params={params} label="앱" /></AppsBar>;

    return data.kind === "mine" ? <AppsScreen toolbar={toolbar} apps={data.apps} /> : <StoreScreen data={{ kind: "apps", rows: data.rows }} query={params.query} toolbar={toolbar} />;
}

/** `data` 는 서버가 읽은 값이다(`skills/_lib/loadSkills.ts`). 보는 쪽(내 항목 · 탐색)의 것만 온다 */
export function SkillsView({ searchParams, data }: { readonly searchParams: Search; readonly data: SkillsData })
{
    const params = viewParamsOf(use(searchParams));
    const pathname = usePathname();
    const store = params.view === "store";
    const section = store ? params.section : undefined;
    const controls = (
        <>
            {store ? <SkillFilterMenu params={params} /> : null}
            {store ? <SkillSortMenu params={params} /> : null}
            <SkillAddMenu />
        </>
    );

    if (section !== undefined)
    {
        return (
            <ScreenFrame
                title={sectionTitle(section)}
                back={{ label: "스킬", href: paths.skills("store") }}
                toolbar={<ViewSwitch params={params} label="스킬" storeLabel="탐색" hideView>{controls}</ViewSwitch>}
            >
                {data.kind === "store" ? <SkillExplore params={params} pathname={pathname} data={data} /> : null}
            </ScreenFrame>
        );
    }

    return (
        <>
            <CustomizeBar><ViewSwitch inBar params={params} label="스킬" storeLabel="탐색">{controls}</ViewSwitch></CustomizeBar>
            {data.kind === "store" ? <SkillExplore params={params} pathname={pathname} data={data} /> : <SkillsScreen skills={data.skills} apps={data.apps} queue={data.queue} />}
        </>
    );
}
