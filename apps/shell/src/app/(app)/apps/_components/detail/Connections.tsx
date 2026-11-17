"use client";

import { AgentAccounts } from "@/components/apps/AgentAccounts";
import { AppConnection } from "@/components/apps/AppConnection";
import { connectionCopy, type ConnectionInfo } from "@/components/apps/connection";
import type { ConnectionRow } from "@/components/apps/connectionRows";

import { DetailSection } from "./AppDetail";

/**
 * 상세의 커넥터 줄을 펼치면 서는 연결 두 줄(2026-11-17): 「조직 연결」(조직 전체 연결, 단추는 줄의 오른쪽이 갖는다)과 「내 연결」(나와 에이전트의 대화에서만 쓰는 연결).
 * 옛 「내 연결」 화면을 걷고 앱마다의 상세로 옮겼다. 조직 연결을 여기서 다시 단추로 세우지 않아 같은 이름의 단추가 두 번 서지 않는다.
 *
 * ⚠ 내 연결의 단추 이름은 「{앱} 내 연결 …」이다. 지켜지지 않는 앱이면 내 연결 줄이 서지 않는다(`mine` 이 없다).
 */
export function ConnectionStates({ appId, appName, org, mine }: { readonly appId: string; readonly appName: string; readonly org: ConnectionInfo | undefined; readonly mine: ConnectionRow | undefined })
{
    const orgBadge = org === undefined ? undefined : connectionCopy(org)?.badge;

    return (
        <ul aria-label={`${appName} 연결`} className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]">
            {orgBadge === undefined
                ? null
                : (
                    <li data-holder="org" className="flex flex-wrap items-center gap-2">
                        <span className="w-16 shrink-0 text-muted-foreground">조직 연결</span>
                        <span className="text-foreground">{orgBadge}</span>
                    </li>
                )}
            {mine === undefined
                ? null
                : (
                    <li data-holder="me" data-app={appId} className="flex flex-wrap items-center gap-2">
                        <span className="w-16 shrink-0 text-muted-foreground">내 연결</span>
                        <AppConnection appId={appId} appName={`${appName} 내 연결`} holder="me" initial={mine} />
                    </li>
                )}
            {mine === undefined ? null : <li className="text-muted-foreground">내 연결은 나와 에이전트의 대화에서만 써요. 채널에서는 쓰지 않아요.</li>}
        </ul>
    );
}

/** 권한 탭의 「에이전트 계정」. 에이전트를 받는 앱을 조직 소유자가 볼 때만 선다(옛 「내 연결」 목록의 줄 아래에 서던 것) */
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
