"use client";

import { useState, useTransition } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Plus, X } from "@os-playground/ui/icons";

import { inviteToProjectAction, removeFromProjectAction } from "@/app/(app)/_lib/projectActions";
import { ErrorText } from "@/components/screen/ErrorText";
import type { AgentRow, ProjectAgents } from "@/lib/projectAgents";

/**
 * 프로젝트 화면 오른쪽 「에이전트」 탭(2026-11-17). 맨 위가 코디네이터 하모니이고, 그 아래가 이 프로젝트에 더한 에이전트다(`projectAgents`).
 * 「에이전트 추가」로 조직의 배포된 에이전트를 이 프로젝트에 더하면, 하모니가 그 에이전트에게 일을 맡겨 각자 세션을 연다.
 *
 * ⚠ 더하기 · 빼기는 프로젝트 초대 창구를 그대로 부르는 Server Action 이다(`inviteToProjectAction` · `removeFromProjectAction`, 끝나면 서버가 다시 그린다).
 *    더하면 그 에이전트의 에이전트 정의의 스케줄러 · 웹훅이 프로젝트의 트리거로 복사되고, 빼면 그 트리거도 빠진다(2026-11-18).
 * ⚠ 더하고 빼는 사람은 프로젝트를 만든 사람 하나다(2026-11-19). 보기만 하는 다른 조직원(`viewOnly`)에게는 「에이전트 추가」와 빼기 단추를 세우지 않는다.
 */
function Row({ agent, lead, onRemove }: { readonly agent: AgentRow; readonly lead?: boolean; readonly onRemove?: () => void })
{
    return (
        <li className="flex h-14 items-center gap-3 border-b border-border">
            <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-popover text-[length:var(--ui-text-sm)] text-muted-foreground">{agent.name.slice(0, 1)}</span>
            <span className="min-w-0 flex-1 truncate text-[length:var(--ui-text-sm)] text-card-foreground">{agent.name}</span>
            {lead === true ? <Badge variant="secondary">코디네이터</Badge> : null}
            {onRemove === undefined ? null : <Button variant="ghost" size="icon-sm" aria-label={`${agent.name} 빼기`} title="프로젝트에서 빼기" onClick={onRemove}><X aria-hidden /></Button>}
        </li>
    );
}

export function ProjectAgentsPanel({ projectId, agents, viewOnly }: { readonly projectId: string; readonly agents: ProjectAgents; readonly viewOnly: boolean })
{
    const [error, setError] = useState<string | null>(null);
    const [adding, startAdding] = useTransition();

    const add = (agent: AgentRow): void =>
    {
        startAdding(async () =>
        {
            const sent = await inviteToProjectAction(projectId, { type: "instance", instanceId: agent.id });

            setError(sent.ok ? null : sent.error);
        });
    };

    const remove = (agent: AgentRow): void =>
    {
        startAdding(async () =>
        {
            const sent = await removeFromProjectAction(projectId, agent.id);

            setError(sent.ok ? null : sent.error);
        });
    };

    return (
        <div className="flex flex-col gap-3 px-4 py-3">
            <div className="flex items-center gap-2">
                <p className="flex-1 text-[length:var(--ui-text-sm)] text-muted-foreground">하모니가 이 에이전트들에게 일을 맡겨요.</p>
                {viewOnly
                    ? null
                    : (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button size="sm" disabled={adding || agents.addable.length === 0} />}>
                                <Plus data-icon="inline-start" aria-hidden />에이전트 추가
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-56">
                                {agents.addable.map((agent) => <DropdownMenuItem key={agent.id} onClick={() => add(agent)}>{agent.name}</DropdownMenuItem>)}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
            </div>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <ul aria-label="이 프로젝트의 에이전트" className="flex flex-col">
                {agents.coordinator === undefined ? null : <Row agent={agents.coordinator} lead />}
                {agents.members.map((agent) => <Row key={agent.id} agent={agent} onRemove={adding || viewOnly ? undefined : () => remove(agent)} />)}
            </ul>
            {agents.members.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{viewOnly ? "아직 더한 에이전트가 없어요." : "아직 더한 에이전트가 없어요. 「에이전트 추가」로 일을 맡길 에이전트를 더해 주세요."}</p>
                : null}
        </div>
    );
}
