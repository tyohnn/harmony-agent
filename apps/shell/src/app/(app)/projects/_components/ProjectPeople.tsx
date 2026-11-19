"use client";

import { useState, useTransition } from "react";
import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Lock, Plus, UserPlus } from "@os-playground/ui/icons";

import { inviteToProjectAction, setProjectCoordinatorAction } from "@/app/(app)/_lib/projectActions";
import type { InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { actorKey, actorOf, type Staffing } from "@/lib/teamsApi";
import { DeployAgentDialog } from "@/components/agents/DeployAgentDialog";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 프로젝트 채널의 「함께하는 이」. 채널 머리의 사람 수를 누르면 선다. 함께하는 팀(연 팀이 맨 앞) · 코디네이터 · 따로 초대한 이.
 *
 * ⚠ 코디네이터는 함께하는 팀의 에이전트와 초대한 에이전트 가운데서 선택한다(`candidates`). 사람은 선택하지 못하고, 비우지도 못한다.
 *    팀 밖의 에이전트를 맡기려면 먼저 초대한다. 바꾸는 사람은 프로젝트를 만든 사람이고, 다른 조직원에게는 선택 칸이 잠긴다(`editable`, 2026-11-18).
 * ⚠ 「초대하기」는 이미 배포된 에이전트를 선택하거나 「새 에이전트 배포하기」로 그 자리에서 배포해 바로 초대한다(2026-11-11).
 * ⚠ 초대한 이는 이 프로젝트의 공간을 읽고 쓴다. 팀은 여기서 더하거나 빼지 않는다(그 연산이 아직 없다).
 */
export const participantCount = (staffing: Staffing): number =>
    new Set([...staffing.members, staffing.coordinator].map((actor) => actorKey(actorOf(actor)))).size;

export function ProjectPeopleDialog({ projectId, staffing, deployments, open, onOpenChange }: {
    readonly projectId: string;
    readonly staffing: Staffing;
    /** 초대할 수 있는 배포된 에이전트. 창을 열 때(`?people=1`) 서버가 읽어 넘기고, 읽는 동안은 비어 있다 */
    readonly deployments: ReadonlyArray<InstanceChoice>;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    const [error, setError] = useState<string | null>(null);
    const [deploying, setDeploying] = useState(false);
    const [, startChange] = useTransition();

    /** 바꾸고 나면 액션이 서버에서 프로젝트를 다시 그린다. 실패의 이유만 여기서 적는다 */
    const run = (action: () => Promise<Sent<unknown>>): void =>
    {
        startChange(async () =>
        {
            setError(null);

            const sent = await action();

            setError(sent.ok ? null : sent.error);
        });
    };

    const inside = new Set(staffing.members.map((actor) => actorKey(actorOf(actor))));
    const outsiders = deployments.filter((deployment) => !inside.has(actorKey({ type: "instance", instanceId: deployment.id })));
    const current = actorKey(actorOf(staffing.coordinator));
    const pickable = new Set(staffing.candidates.map((actor) => actorKey(actorOf(actor))));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>참여자</DialogTitle></DialogHeader>
                <div className="flex flex-col gap-5 text-[length:var(--ui-text-sm)]">
                    <section aria-label="함께하는 팀" className="flex flex-col gap-2">
                        <h3 className="font-medium text-muted-foreground">함께하는 팀</h3>
                        <ul className="flex flex-col gap-1">
                            {staffing.teams.map((team) => (
                                <li key={team.id} className="flex items-center gap-2">
                                    <Lock className="size-4 text-muted-foreground" aria-hidden />
                                    <Link href={paths.team(team.id)} className="hover:underline">{team.name}</Link>
                                    {team.origin ? <Badge variant="outline">연 팀</Badge> : null}
                                </li>
                            ))}
                        </ul>
                    </section>

                    <label className="flex flex-col gap-2">
                        <span className="font-medium text-muted-foreground">코디네이터</span>
                        <NativeSelect
                            aria-label="코디네이터"
                            className="w-full"
                            disabled={!staffing.editable}
                            value={current}
                            onChange={(event) =>
                            {
                                const picked = staffing.candidates.find((actor) => actorKey(actorOf(actor)) === event.target.value);

                                if (picked !== undefined)
                                {
                                    run(() => setProjectCoordinatorAction(projectId, actorOf(picked)));
                                }
                            }}
                        >
                            {pickable.has(current) ? null : <NativeSelectOption value={current}>{staffing.coordinator.name}</NativeSelectOption>}
                            {staffing.candidates.map((actor) => <NativeSelectOption key={actorKey(actorOf(actor))} value={actorKey(actorOf(actor))}>{actor.name}</NativeSelectOption>)}
                        </NativeSelect>
                    </label>

                    <section aria-label="초대한 이" className="flex flex-col gap-2">
                        <div className="flex items-center">
                            <h3 className="font-medium text-muted-foreground">초대한 이</h3>
                            <DropdownMenu>
                                <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="ml-auto" />}>
                                    <UserPlus data-icon="inline-start" aria-hidden />초대하기
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-56">
                                    {outsiders.length === 0
                                        ? null
                                        : (
                                            <>
                                                <DropdownMenuGroup>
                                                    <DropdownMenuLabel>배포된 에이전트</DropdownMenuLabel>
                                                    {outsiders.map((deployment) => (
                                                        <DropdownMenuItem key={deployment.id} onClick={() => run(() => inviteToProjectAction(projectId, { type: "instance", instanceId: deployment.id }))}>{deployment.name}</DropdownMenuItem>
                                                    ))}
                                                </DropdownMenuGroup>
                                                <DropdownMenuSeparator />
                                            </>
                                        )}
                                    <DropdownMenuItem onClick={() => setDeploying(true)}><Plus aria-hidden />새 에이전트 배포하기</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                        {staffing.invitees.length === 0
                            ? <p className="text-muted-foreground">팀 밖의 배포된 에이전트를 초대하면 이 프로젝트의 공간을 함께 읽고 써요.</p>
                            : <ul className="flex flex-col gap-1">{staffing.invitees.map((actor) => <li key={actorKey(actorOf(actor))}>{actor.name}</li>)}</ul>}
                    </section>
                    {error === null ? null : <ErrorText>{error}</ErrorText>}
                </div>
                <DeployAgentDialog
                    open={deploying}
                    onOpenChange={setDeploying}
                    title="새 에이전트 배포하기"
                    description="배포하면 이 프로젝트에 초대돼요."
                    submitLabel="배포하고 초대하기"
                    onDeployed={(deployment) => run(() => inviteToProjectAction(projectId, { type: "instance", instanceId: deployment.id }))}
                />
            </DialogContent>
        </Dialog>
    );
}
