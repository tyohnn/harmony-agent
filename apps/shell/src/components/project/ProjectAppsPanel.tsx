"use client";

import Link from "next/link";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Badge } from "@os-playground/ui/components/badge";

import type { ProjectAppsValues } from "@/app/(app)/projects/_lib/loadProjectTab";
import { ChannelTogglePanel } from "@/components/apps/ChannelTogglePanel";
import { ConnectionList } from "@/components/apps/ConnectionList";
import { CONNECTION_LABELS } from "@/components/apps/connection";
import { PendingCardList, PendingLines } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";
import type { ProjectAgentApps, ProjectAppStatus } from "@/lib/projectApps";

/**
 * 프로젝트 화면 오른쪽 「앱」 탭(2026-11-18). 위는 이 프로젝트의 에이전트(코디네이터 + 더한 에이전트)마다 에이전트 정의에 적힌 앱과 그 연결 상태(`projectApps`)이고,
 * 아래는 걷은 「연결」 창이 보이던 이 프로젝트의 연결(「연결하기」 · 「연결 끊기」)과 커넥터 · 스킬 켜기다.
 *
 * ⚠ 에이전트가 쓰는 앱은 읽기만 한다. 고치는 곳은 에이전트 정의(에이전트 상세)이고 줄마다 그리로 가는 링크가 선다. 하모니의 에이전트 정의는 고칠 수 없어 링크가 없다.
 * ⚠ 탭은 주소(`?tab=apps`)에 있고 값은 서버가 탭을 열 때 읽어 넘긴다(`values`). 「연결하기」는 인가 서버에 다녀와 이 주소로 돌아오고 결과가 그 줄에 선다.
 */
const STATUS: Record<ProjectAppStatus, { readonly label: string; readonly tone: "success" | "neutral" | "warning" } | undefined> = {
    connected: { label: CONNECTION_LABELS.connected, tone: "success" },
    "not-connected": { label: CONNECTION_LABELS.notConnected, tone: "neutral" },
    "needs-reconnect": { label: CONNECTION_LABELS.needsReconnect, tone: "warning" },
    "not-installed": { label: "설치 안 됨", tone: "warning" },
    open: undefined,
};

function AgentApps({ agent }: { readonly agent: ProjectAgentApps })
{
    return (
        <li className="flex flex-col gap-1.5 border-b border-border py-3 last:border-b-0">
            <div className="flex items-center gap-2">
                <span className="min-w-0 truncate font-medium">{agent.name}</span>
                {agent.lead ? <Badge variant="secondary">코디네이터</Badge> : null}
                {agent.agentId === undefined || !agent.editable
                    ? null
                    : <Link href={paths.agent(agent.agentId)} className="ml-auto shrink-0 text-[length:var(--ui-text-xs)] text-muted-foreground hover:underline">에이전트 정의에서 고치기</Link>}
            </div>
            {agent.unread
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">에이전트 정의를 읽지 못했어요.</p>
                : agent.apps.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">쓰는 앱이 없어요.</p>
                    : (
                        <ul aria-label={`${agent.name}의 앱`} className="flex flex-col">
                            {agent.apps.map((app) =>
                            {
                                const status = STATUS[app.status];

                                return (
                                    <li key={app.id} data-app={app.id} className="flex min-h-8 items-center gap-2 text-[length:var(--ui-text-sm)]">
                                        <span className="min-w-0 truncate">{app.name}</span>
                                        {status === undefined ? null : <StatusBadge className="ml-auto" tone={status.tone} label={status.label} />}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
            {agent.all ? <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">설치한 앱을 모두 써요.</p> : null}
        </li>
    );
}

export function ProjectAppsPanel({ projectId, values }: { readonly projectId: string; readonly values: ProjectAppsValues | undefined })
{
    if (values === undefined)
    {
        return (
            <div className="flex flex-col gap-5 px-4 py-3">
                <PendingLines lines={4} />
                <PendingCardList label="앱 연결" tile detail={false} />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6 px-4 py-3">
            <section aria-labelledby="project-agent-apps" className="flex flex-col">
                <h3 id="project-agent-apps" className="text-[length:var(--ui-text-sm)] font-medium">에이전트가 쓰는 앱</h3>
                {values.agents.length === 0
                    ? <p className="pt-2 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 에이전트가 없어요.</p>
                    : <ul aria-label="에이전트가 쓰는 앱" className="flex flex-col">{values.agents.map((agent) => <AgentApps key={agent.instanceId} agent={agent} />)}</ul>}
            </section>
            <section aria-labelledby="project-connections" className="flex flex-col gap-2">
                <h3 id="project-connections" className="text-[length:var(--ui-text-sm)] font-medium">연결</h3>
                <ConnectionList target={`project:${projectId}`} initial={values.listed} note="이 연결로 가져온 내용은 프로젝트의 멤버 모두가 봐요." orgNote="공개 프로젝트는 조직 전체 연결을 써요." />
            </section>
            <ChannelTogglePanel kind="project" id={projectId} view={values.toggles} />
        </div>
    );
}
