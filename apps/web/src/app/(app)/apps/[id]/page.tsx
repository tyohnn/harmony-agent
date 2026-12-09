import { Suspense } from "react";
import type { Metadata } from "next";

import { OverviewPending } from "../_components/detail/AppDetail";
import { loadStoreUsage } from "../_lib/loadApps";
import { loadGithub } from "../_lib/loadGithub";

import { GithubAppSection } from "./_components/GithubApp";
import { ConnectorOverview, InstalledOverview, OrgOverview } from "./_components/OverviewApps";
import { StandaloneOverview, StoreOverview } from "./_components/OverviewStore";
import { githubAppOf } from "./_lib/appDetail";
import { loadAppDetail } from "./_lib/loadAppDetail";

export const metadata: Metadata = { title: "앱" };

type Params = Promise<{ id: string }>;
type Search = Promise<{ from?: string; result?: string }>;

/**
 * 앱 상세의 「개요」 탭. 스킬 탐색에서 왔으면(`?from=skills`) 스토어 앱의 오른쪽 칸에 이 조직의 사용 현황이 선다.
 * 깃허브 커넥터면 커넥터 줄 아래에 조직의 「깃허브 앱」(설치와 저장소)이 서고, 설치 콜백의 결과가 `?result=` 로 온다(`githubAppOf`).
 * ⚠ `params` · `searchParams` 는 `<Suspense>` 안의 서버 컴포넌트가 기다린다. 앱은 레이아웃과 같은 요청에서 한 번만 읽는다(`loadAppDetail` 의 `cache`).
 */
export default function Page({ params, searchParams }: { readonly params: Params; readonly searchParams: Search })
{
    return <Suspense fallback={<OverviewPending />}><Overview params={params} searchParams={searchParams} /></Suspense>;
}

async function Overview({ params, searchParams }: { readonly params: Params; readonly searchParams: Search })
{
    const [{ id }, { from, result }] = await Promise.all([params, searchParams]);
    const detail = await loadAppDetail(id);
    const fromSkills = from === "skills";

    switch (detail.kind)
    {
        case "store":
            return <div className="flex flex-col gap-8"><StoreOverview detail={detail} fromSkills={fromSkills} usage={fromSkills ? await loadStoreUsage(detail.page.row.listing.slug) : undefined} /></div>;
        case "connector":
            return <div className="flex flex-col gap-8"><ConnectorOverview detail={detail} extra={githubAppOf(detail.page.row.connector) ? <GithubAppSection view={await loadGithub()} result={result} /> : undefined} /></div>;
        case "org":
            return <div className="flex flex-col gap-8"><OrgOverview detail={detail} /></div>;
        case "installed":
            return <div className="flex flex-col gap-8"><InstalledOverview detail={detail} /></div>;
        case "standalone":
            return <div className="flex flex-col gap-8"><StandaloneOverview detail={detail} /></div>;
        default:
            return null;
    }
}
