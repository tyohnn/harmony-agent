"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { CustomizeTabs, tabOf, type Tab } from "./CustomizeTabs";
import { ConnectorFilterMenu } from "./ConnectorFilterMenu";
import { ExploreAddMenu } from "./ExploreAddMenu";
import { SkillTools } from "./SkillTools";
import { ViewSwitch } from "./ViewSwitch";
import { CUSTOMIZE_VIEW, viewParamsOf, type ViewParams } from "./view";

/**
 * 사용자 지정의 공통 프레임(2026-11-11). 제목 「사용자 지정」과 탭(스킬 · 커넥터 · 팀 템플릿)이 라우트 그룹 `(tabs)` 의 레이아웃에 서서, 탭을 오가도 프레임이 다시
 * 서지 않고 본문만 바뀐다.
 *
 * 탭 줄의 도구(「내 항목 / 탐색」 · 검색 · 버튼)도 프레임이 그린다(2026-11-15). 도구는 주소(탭 · `?view=` · `?q=`)만 보고 서버의 값을 기다리지 않으므로,
 * 본문이 아직 읽는 동안에도 같은 위치에 서 있다. 예전에는 본문이 다 읽힌 뒤 제 도구를 탭 줄에 끼워서, 탭을 바꿀 때마다 도구가 사라졌다 다시 섰다.
 *
 * ⚠ 주소에 `?section=` 이 있으면(스킬 탐색의 「모두 보기」) 이 프레임을 쓰지 않고 본문이 제 프레임(「← 스킬」 · 그룹 이름)을 그린다.
 * ⚠ 서버가 굽는 프레임(`<Suspense>` 의 fallback)에는 주소의 질의를 모르므로 「탐색」 · 빈 검색의 도구가 선다. 같은 모양이라 질의가 풀려도 줄이 밀리지 않는다.
 */
/** 탭마다 검색칸이 찾는 것과 오른쪽 끝의 버튼 */
function TabTools({ tab, params }: { readonly tab: Tab; readonly params: ViewParams })
{
    if (tab === "skills")
    {
        return <ViewSwitch inBar params={params} fallback={CUSTOMIZE_VIEW} label="스킬" storeLabel="탐색"><SkillTools params={params} /></ViewSwitch>;
    }

    const what = tab === "connectors" ? "커넥터" : "템플릿";

    return (
        <ViewSwitch inBar params={params} fallback={CUSTOMIZE_VIEW} label={what} storeLabel="탐색">
            {tab === "connectors" && params.view === "store" ? <ConnectorFilterMenu params={params} /> : null}
            <ExploreAddMenu params={params} what={what} />
        </ViewSwitch>
    );
}

function TabsRow({ params }: { readonly params: ViewParams })
{
    const tab = tabOf(usePathname());

    // 검색칸의 텍스트는 탭마다 처음으로 돌아가야 하므로 탭이 바뀌면 도구를 새로 세운다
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
    const params = viewParamsOf({ view: search.get("view") ?? undefined, q: search.get("q") ?? undefined, sort: search.get("sort") ?? undefined, category: search.get("category") ?? undefined, cgroup: search.get("cgroup") ?? undefined, ctag: search.get("ctag") ?? undefined, ctype: search.get("ctype") ?? undefined }, CUSTOMIZE_VIEW);

    return search.get("section") === null ? <ScreenFrame title="사용자 지정" toolbar={<TabsRow params={params} />}>{children}</ScreenFrame> : <>{children}</>;
}

export function CustomizeFrame({ children }: { readonly children: ReactNode })
{
    return (
        <Suspense fallback={<ScreenFrame title="사용자 지정" toolbar={<TabsRow params={viewParamsOf({}, CUSTOMIZE_VIEW)} />}>{children}</ScreenFrame>}>
            <Inner>{children}</Inner>
        </Suspense>
    );
}
