"use client";

import { use, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { AppsTabs } from "@/components/apps/AppsTabs";
import { MyConnectors } from "@/components/apps/MyConnectors";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { AppsScreen } from "@/app/(app)/apps/_components/AppsScreen";
import { StoreScreen } from "@/app/(app)/apps/store/_components/StoreScreen";
import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { SkillExplore, sectionTitle } from "@/app/(app)/skills/_components/SkillExplore";
import { SkillFilterMenu } from "@/app/(app)/skills/_components/SkillFilterMenu";
import { SkillSortMenu } from "@/app/(app)/skills/_components/SkillSortMenu";
import { SkillsScreen } from "@/app/(app)/skills/_components/SkillsScreen";
import { paths } from "@/lib/paths";

import { CustomizeTabs } from "./CustomizeTabs";
import { ViewSwitch } from "./ViewSwitch";
import { viewParamsOf } from "./view";

/**
 * 스킬 · 커넥터 · 앱 세 화면의 「내 항목 / 스토어」. 페이지가 `searchParams` 의 약속을 기다리지 않고 넘기면 여기서 `use()` 로 읽는다.
 * 위 줄은 `ViewSwitch` 이고 화면 머리(`ScreenFrame`)의 `toolbar` 자리에 선다.
 */
/** 사용자 지정의 위 줄: 탭(스킬 · 커넥터 · 팀 템플릿) 밑에 각 탭의 「내 항목 / 스토어」 줄이 선다 */
function CustomizeToolbar({ children }: { readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-4">
            <CustomizeTabs />
            {children}
        </div>
    );
}

type Search = Promise<{ view?: string; q?: string; sort?: string; section?: string; category?: string }>;

export function ConnectorsView({ searchParams }: { readonly searchParams: Search })
{
    const params = viewParamsOf(use(searchParams));
    const toolbar = <CustomizeToolbar><ViewSwitch params={params} label="커넥터" /></CustomizeToolbar>;

    return params.view === "mine"
        ? (
            <ScreenFrame title="사용자 지정" toolbar={toolbar}>
                <MyConnectors />
            </ScreenFrame>
        )
        : <StoreScreen kind="connectors" query={params.query} toolbar={toolbar} />;
}

export function AppsView({ searchParams }: { readonly searchParams: Search })
{
    const params = viewParamsOf(use(searchParams));
    const toolbar = <ViewSwitch params={params} label="앱" lead={<AppsTabs />} />;

    return params.view === "mine" ? <AppsScreen toolbar={toolbar} /> : <StoreScreen kind="apps" query={params.query} toolbar={toolbar} />;
}

export function SkillsView({ searchParams }: { readonly searchParams: Search })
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
                <SkillExplore params={params} pathname={pathname} />
            </ScreenFrame>
        );
    }

    return (
        <ScreenFrame title="사용자 지정" toolbar={<ViewSwitch params={params} label="스킬" storeLabel="탐색" lead={<CustomizeTabs />}>{controls}</ViewSwitch>}>
            {store ? <SkillExplore params={params} pathname={pathname} /> : <SkillsScreen />}
        </ScreenFrame>
    );
}
