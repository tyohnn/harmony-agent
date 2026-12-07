import { Suspense } from "react";
import type { Metadata } from "next";

import { PendingSection } from "@/components/screen/Pending";

import { PermissionsTab } from "../_components/Permissions";
import { permissionsOf } from "../_lib/appDetail";
import { loadAppDetail } from "../_lib/loadAppDetail";

export const metadata: Metadata = { title: "앱 권한" };

type Params = Promise<{ id: string }>;

/**
 * 앱 상세의 「권한」 탭(`/apps/<번호>/permissions`): 커넥터의 도구 권한 · 허용한 권한과 「권한 관리」 · 에이전트 계정.
 * ⚠ 다룰 권한이 없는 앱(추가하기 전 · 독립 스킬)으로 들어오면 한 줄로 알린다. 탭 줄에는 서지 않는다.
 */
export default function Page({ params }: { readonly params: Params })
{
    return <Suspense fallback={<PendingSection blocks={2} />}><Permissions params={params} /></Suspense>;
}

async function Permissions({ params }: { readonly params: Params })
{
    const { id } = await params;
    const detail = await loadAppDetail(id);

    if (detail.kind === "missing")
    {
        return null;
    }

    return (
        <div className="flex flex-col gap-8">
            {permissionsOf(detail) ? <PermissionsTab detail={detail} /> : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱에는 정할 권한이 없어요.</p>}
        </div>
    );
}
