"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { CustomizeTabs, tabOf, type Tab } from "./CustomizeTabs";
import { ExploreAddMenu } from "./ExploreAddMenu";
import { SkillTools } from "./SkillTools";
import { ViewSwitch } from "./ViewSwitch";
import { viewOfPath, viewParamsOf, type ViewParams } from "./view";

/**
 * 사용자 지정의 공통 프레임(2026-11-11). 제목 「사용자 지정」과 탭(스킬 · 커넥터 · 팀 템플릿)이 라우트 그룹 `(tabs)` 의 레이아웃에 서서, 탭을 오가도 프레임이 다시
 * 서지 않고 본문만 바뀐다.
 *
 * 탭 줄의 도구(「내 항목 / 탐색」 · 검색 · 단추)도 프레임이 그린다(2026-11-15). 도구는 주소(탭 · `/explore` · `?q=`)만 보고 서버의 값을 기다리지 않으므로,
 * 본문이 아직 읽는 동안에도 같은 자리에 서 있다. 예전에는 본문이 다 읽힌 뒤 제 도구를 탭 줄에 끼워서, 탭을 바꿀 때마다 도구가 사라졌다 다시 섰다.
 *
 * ⚠ 주소에 `?section=` 이 있으면(스킬 탐색의 「모두 보기」) 이 프레임을 쓰지 않고 본문이 제 프레임(「← 스킬」 · 묶음 이름)을 그린다.
 * ⚠ 서버가 굽는 프레임(`<Suspense>` 의 fallback)은 질의를 모르므로 검색칸이 비어 선다. 보기는 경로라 틀에서도 맞다(2026-11-15).
 */
/** 탭마다 검색칸이 찾는 것과 오른쪽 끝의 단추 */
function TabTools({ tab, params }: { readonly tab: Tab; readonly params: ViewParams })
{
    if (tab === "skills")
    {
        return <ViewSwitch inBar params={params} label="스킬" storeLabel="탐색"><SkillTools params={params} /></ViewSwitch>;
    }

    const what = tab === "connectors" ? "커넥터" : "템플릿";

    return <ViewSwitch inBar params={params} label={what} storeLabel="탐색"><ExploreAddMenu params={params} what={what} /></ViewSwitch>;
}

/** 검색 · 정렬 · 카테고리는 주소의 질의에서, 보기는 경로(`/explore`)에서 읽는다. 경로는 미리 굽는 틀에도 보여 처음부터 맞는 보기가 선다 */
type Search = { readonly q?: string | undefined; readonly sort?: string | undefined; readonly category?: string | undefined };

function TabsRow({ search }: { readonly search: Search })
{
    const pathname = usePathname();
    const tab = tabOf(pathname);
    const params = viewParamsOf({ ...search, view: viewOfPath(pathname) });

    // 검색칸의 글은 탭마다 처음으로 돌아가야 하므로 탭이 바뀌면 도구를 새로 세운다
    return (
        <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-3">
            <CustomizeTabs />
            {tab === undefined ? null : <div data-slot="customize-bar" className="flex min-w-0 flex-1 flex-wrap items-center gap-2"><TabTools key={tab} tab={tab} params={params} /></div>}
        </div>
    );
}

function Inner({ children }: { readonly children: ReactNode })
{
    const search = useSearchParams();
    const known = { q: search.get("q") ?? undefined, sort: search.get("sort") ?? undefined, category: search.get("category") ?? undefined };

    return search.get("section") === null ? <ScreenFrame title="사용자 지정" toolbar={<TabsRow search={known} />}>{children}</ScreenFrame> : <>{children}</>;
}

export function CustomizeFrame({ children }: { readonly children: ReactNode })
{
    return (
        <Suspense fallback={<ScreenFrame title="사용자 지정" toolbar={<TabsRow search={{}} />}>{children}</ScreenFrame>}>
            <Inner>{children}</Inner>
        </Suspense>
    );
}
