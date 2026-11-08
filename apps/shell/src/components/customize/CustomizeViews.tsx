"use client";

import { use } from "react";

import { ConnectionList } from "@/components/apps/ConnectionList";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { AppsScreen } from "@/app/(app)/apps/_components/AppsScreen";
import { StoreScreen } from "@/app/(app)/apps/store/_components/StoreScreen";

import { ViewSwitch } from "./ViewSwitch";
import { viewParamsOf } from "./view";

/**
 * 커넥터 · 앱 두 화면의 「내 것 / 스토어」. 페이지가 `searchParams` 의 약속을 기다리지 않고 넘기면 여기서 `use()` 로 읽는다.
 * 위 줄은 `ViewSwitch` 이고 화면 머리(`ScreenFrame`)의 `toolbar` 자리에 선다.
 */
type Search = Promise<{ view?: string; q?: string }>;

export function ConnectorsView({ searchParams }: { readonly searchParams: Search })
{
    const params = viewParamsOf(use(searchParams));
    const toolbar = <ViewSwitch params={params} label="커넥터" />;

    return params.view === "mine"
        ? (
            <ScreenFrame title="커넥터" toolbar={toolbar}>
                <ConnectionList target="me" note="내 연결은 나와 에이전트의 대화에서만 써요. 채널에서는 쓰지 않아요." />
            </ScreenFrame>
        )
        : <StoreScreen kind="connectors" query={params.query} toolbar={toolbar} />;
}

export function AppsView({ searchParams }: { readonly searchParams: Search })
{
    const params = viewParamsOf(use(searchParams));
    const toolbar = <ViewSwitch params={params} label="앱" />;

    return params.view === "mine" ? <AppsScreen toolbar={toolbar} /> : <StoreScreen kind="apps" query={params.query} toolbar={toolbar} />;
}
