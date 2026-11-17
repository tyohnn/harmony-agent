"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ArrowLeft } from "@os-playground/ui/icons";

import { SkillTools } from "@/components/customize/SkillTools";
import type { ViewParams } from "@/components/customize/view";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { StoreBody } from "@/app/(app)/apps/store/_components/StoreScreen";
import { SkillExplore, sectionTitle } from "@/app/(app)/skills/_components/SkillExplore";
import { paths } from "@/lib/paths";

import type { AppsData, StoreView } from "../_lib/loadAppsPage";

import { AppsIndex } from "./AppsIndex";
import { AppsMenu, AppsToolbar } from "./AppsToolbar";

/**
 * 「앱」 화면(2026-11-16, 2026-11-17). 설치하는 단위가 앱 하나라 앱 · 커넥터 · 스킬이 이 한 화면에 모인다. 첫 화면은 「내 앱」과 「많이 쓰는 앱」(`AppsIndex`)이고,
 * 스토어(`?view=store`)는 갈래 칩(전체 · 커넥터 · 스킬)마다 옛 스토어의 몸(앱 · 커넥터 카드, 스킬의 탐색)을 그대로 쓴다.
 *
 * ⚠ `data` 는 서버가 읽은 값이고 보는 쪽 · 갈래의 것만 온다(`apps/_lib/loadAppsPage.ts`). 위 줄은 주소만 보고 그린다(`AppsToolbar`).
 * ⚠ 첫 화면과 스토어는 같은 머리 · 위 줄이다. 기다리는 얼굴(페이지의 fallback)이 어느 쪽인지 모르고 서도 검색칸이 움직이지 않는다.
 */
function StoreSkillsBody({ data, params }: { readonly data: Extract<StoreView, { readonly kind: "skills" }>["data"]; readonly params: ViewParams })
{
    const pathname = usePathname();

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
                {params.section === undefined
                    ? null
                    : (
                        <>
                            <Link href={paths.store("skills")} aria-label="스킬 스토어로" className="text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /></Link>
                            <h2 className="text-[length:var(--ui-text-base)] font-medium">{sectionTitle(params.section)}</h2>
                        </>
                    )}
                <div className="ml-auto"><SkillTools params={params} /></div>
            </div>
            <SkillExplore params={params} pathname={pathname} data={data} />
        </div>
    );
}

function StoreViewBody({ store, params }: { readonly store: StoreView; readonly params: ViewParams })
{
    switch (store.kind)
    {
        case "skills":
            return <StoreSkillsBody data={store.data} params={params} />;
        case "connectors":
            return <StoreBody data={{ kind: "connectors", rows: store.rows }} query={params.query} />;
        default:
            return <StoreBody data={{ kind: "apps", rows: store.rows }} query={params.query} />;
    }
}

export function AppsView({ data, params }: { readonly data: AppsData; readonly params: ViewParams })
{
    return data.kind === "index"
        ? <AppsIndex data={data} params={params} />
        : <ScreenFrame title="앱" actions={<AppsMenu />} toolbar={<AppsToolbar />} width="content" sticky><StoreViewBody store={data.store} params={params} /></ScreenFrame>;
}
