"use client";

import { useState, useTransition } from "react";

import type { Actor } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Account, Bot, Plus, UserPlus } from "@os-playground/ui/icons";

import type { InstanceChoice } from "@/lib/agentsApi";
import { deployedAgents } from "@/lib/managedAgent";
import { addTeamMemberAction } from "@/app/(app)/_lib/channelActions";
import { removeTeamMemberAction, setTeamLeadAction } from "@/app/(app)/_lib/teamActions";
import type { Sent } from "@/lib/request";
import { actorKey, type TeamDetail } from "@/lib/teamsApi";
import { DeployAgentDialog } from "@/components/agents/DeployAgentDialog";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 팀 › 팀원 탭. 사람과 배포된 에이전트가 한 목록에 들어온 차례로 선다.
 *
 * ⚠ 에이전트 팀원은 이미 배포된 에이전트에서 선택하거나, 「새 에이전트 배포하기」로 그 자리에서 배포해 바로 더한다(2026-11-11).
 * ⚠ 팀 코디네이터는 배포된 에이전트 팀원 가운데 하나다. 팀 코디네이터를 팀에서 빼면 팀 코디네이터 자리가 빈다.
 * ⚠ 「전체」 팀의 코디네이터는 하모니이고 운영이 정한다(2026-11-10). 그 팀에는 팀 코디네이터를 바꾸는 단추를 두지 않는다.
 * ⚠ 사람은 지금 창의 사람(「나」) 하나다. 로그인이 들어오면 조직의 사람 목록에서 선택한다.
 */
type Member = TeamDetail["members"][number];

const actorOfMember = (member: Member): Actor => (member.type === "user" ? { type: "user", userId: member.userId } : { type: "instance", instanceId: member.instanceId });

export function MembersTab({ detail, deployments }: {
    readonly detail: TeamDetail;
    /** 더할 수 있는 배포된 에이전트. 팀 정보 창을 열 때 서버가 읽어 넘긴다(`(app)/_lib/loadChannelDialogs.ts`) */
    readonly deployments: ReadonlyArray<InstanceChoice>;
})
{
    const [deploying, setDeploying] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [, startChange] = useTransition();


    const teamId = detail.team.id;
    const me: Actor = { type: "user", userId: detail.me.userId };
    const joined = new Set(detail.members.map((member) => actorKey(actorOfMember(member))));
    const free = deployedAgents(deployments).filter((deployment) => !joined.has(actorKey({ type: "instance", instanceId: deployment.id })));
    /** 바꾸고 나면 액션이 서버에서 팀을 다시 그린다. 실패의 이유만 여기서 적는다 */
    const run = (action: () => Promise<Sent<unknown>>): void =>
    {
        startChange(async () =>
        {
            setError(null);

            const sent = await action();

            setError(sent.ok ? null : sent.error);
        });
    };

    const add = (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}><UserPlus data-icon="inline-start" aria-hidden />팀원 추가</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
                {joined.has(actorKey(me))
                    ? null
                    : (
                        <DropdownMenuGroup>
                            <DropdownMenuLabel>사람</DropdownMenuLabel>
                            <DropdownMenuItem onClick={() => run(() => addTeamMemberAction(teamId, me))}>나</DropdownMenuItem>
                        </DropdownMenuGroup>
                    )}
                {joined.has(actorKey(me)) ? null : <DropdownMenuSeparator />}
                <DropdownMenuGroup>
                    <DropdownMenuLabel>배포된 에이전트</DropdownMenuLabel>
                    {free.map((deployment) => (
                        <DropdownMenuItem key={deployment.id} onClick={() => run(() => addTeamMemberAction(teamId, { type: "instance", instanceId: deployment.id }))}>
                            <span className="truncate">{deployment.name}</span>
                            <span className="ml-auto truncate text-muted-foreground">{deployment.agentName}</span>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setDeploying(true)}><Plus aria-hidden />새 에이전트 배포하기</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );

    return (
        <div className="flex flex-col gap-4 py-6">
            <div className="flex items-center gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                    {detail.team.everyone
                        ? "조직의 모든 사람이 들어 있는 팀이에요. 새로 들어온 사람도 바로 팀원이 되고, 조직에서 빼야 이 팀에서도 빠져요."
                        : "팀원은 팀 공간과 팀이 함께하는 프로젝트 공간을 볼 수 있어요. 팀 공간에는 사람과 팀 코디네이터만 써요."}
                </p>
                <div className="ml-auto shrink-0">{add}</div>
            </div>
            {error === null ? null : <ErrorText>{error}</ErrorText>}
            <DeployAgentDialog
                open={deploying}
                onOpenChange={setDeploying}
                title="새 에이전트 배포하기"
                submitLabel="배포하고 팀에 추가하기"
                onDeployed={(deployment) => run(() => addTeamMemberAction(teamId, { type: "instance", instanceId: deployment.id }))}
            />
            {detail.members.length === 0
                ? <EmptyState title="아직 팀원이 없어요" description="배포된 에이전트를 팀원으로 더하고 그 가운데 하나를 팀 코디네이터로 정해 보세요." />
                : (
                    <ul aria-label="팀원" className="flex flex-col gap-2">
                        {detail.members.map((member) =>
                        {
                            const lead = member.type === "instance" && member.instanceId === detail.team.leadInstanceId;

                            return (
                                <li key={actorKey(actorOfMember(member))}>
                                    <Card className="flex-row items-center gap-3 px-4 py-3">
                                        {member.type === "user" ? <Account className="size-5 text-muted-foreground" aria-hidden /> : <Bot className="size-5 text-muted-foreground" aria-hidden />}
                                        <span className="font-medium">{member.name}</span>
                                        <Badge variant="outline">{member.type === "user" ? "사람" : "배포된 에이전트"}</Badge>
                                        {lead ? <Badge>팀 코디네이터</Badge> : null}
                                        <div className="ml-auto flex gap-1">
                                            {member.type === "instance" && !detail.team.everyone
                                                ? <Button variant="ghost" size="sm" onClick={() => run(() => setTeamLeadAction(teamId, lead ? null : member.instanceId))}>{lead ? "팀 코디네이터에서 제거" : "팀 코디네이터로 정하기"}</Button>
                                                : null}
                                            {!member.removable
                                                ? null
                                                : <Button variant="ghost" size="sm" onClick={() => run(() => removeTeamMemberAction(teamId, actorOfMember(member)))}>팀에서 제거</Button>}
                                        </div>
                                    </Card>
                                </li>
                            );
                        })}
                    </ul>
                )}
        </div>
    );
}
