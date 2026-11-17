"use client";

import { AgentAccounts } from "@/components/apps/AgentAccounts";
import { AppConnection } from "@/components/apps/AppConnection";
import type { ConnectionRow } from "@/components/apps/connectionRows";

import { DetailSection } from "./AppDetail";

/**
 * 커넥터 줄을 펼친 자리의 「내 연결」(2026-11-17): 나와 에이전트의 대화에서만 쓰는 연결의 상태와 단추. 조직 전체 연결은 줄의 오른쪽이 갖는다.
 * 옛 「내 연결」 화면을 걷고 앱마다의 상세로 옮겼다.
 *
 * ⚠ 단추 이름은 「{앱} 내 연결 …」이다. 지켜지지 않는 앱이면 `mine` 이 없어 이 자리가 서지 않는다.
 */
export function MyConnection({ appId, appName, mine }: { readonly appId: string; readonly appName: string; readonly mine: ConnectionRow })
{
    return (
        <div className="flex flex-col gap-1">
            <div data-holder="me" data-app={appId}><AppConnection appId={appId} appName={`${appName} 내 연결`} holder="me" initial={mine} /></div>
            <p>내 연결은 나와 에이전트의 대화에서만 써요. 채널에서는 쓰지 않아요.</p>
        </div>
    );
}

/** 권한 탭의 「에이전트 계정」. 에이전트를 받는 앱을 조직 소유자가 볼 때만 선다 */
export function AgentSection({ appId, appName, mine }: { readonly appId: string; readonly appName: string; readonly mine: ConnectionRow | undefined })
{
    if (mine?.agents === undefined)
    {
        return null;
    }

    return (
        <DetailSection title="에이전트 계정">
            <div data-app={appId}><AgentAccounts appId={appId} appName={appName} accounts={mine.agents} /></div>
        </DetailSection>
    );
}
