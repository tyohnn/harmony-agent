"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Lock, UserPlus } from "@os-playground/ui/icons";

import { listInstances, type InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { actorKey, actorOf, invite, setCoordinator, type Staffing } from "@/lib/teamsApi";

/**
 * 프로젝트 채널의 「함께하는 이」. 채널 머리의 사람 수를 누르면 선다. 함께하는 팀(연 팀이 맨 앞) · 진행 담당 · 따로 초대한 이.
 *
 * ⚠ 진행 담당은 함께하는 팀의 팀원과 초대한 이 가운데서 고른다. 그 밖의 이를 맡기려면 먼저 초대한다.
 * ⚠ 초대한 이는 이 프로젝트의 공간을 읽고 쓴다. 팀은 여기서 더하거나 빼지 않는다(그 연산이 아직 없다).
 */
export const participantCount = (staffing: Staffing): number =>
    new Set([...staffing.candidates, ...(staffing.coordinator === null ? [] : [staffing.coordinator])].map((actor) => actorKey(actorOf(actor)))).size;

export function ProjectPeopleDialog({ projectId, staffing, open, onOpenChange, onChanged }: {
    readonly projectId: string;
    readonly staffing: Staffing;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onChanged: () => void;
})
{
    const [deployments, setDeployments] = useState<ReadonlyArray<InstanceChoice>>([]);
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        if (open)
        {
            void listInstances().then(setDeployments);
        }
    }, [open]);

    const run = (action: Promise<Sent<unknown>>): void =>
    {
        setError(null);
        void action.then((sent) =>
        {
            setError(sent.ok ? null : sent.error);
            onChanged();
        });
    };

    const inside = new Set(staffing.candidates.map((actor) => actorKey(actorOf(actor))));
    const outsiders = deployments.filter((deployment) => !inside.has(actorKey({ type: "instance", instanceId: deployment.id })));
    const current = staffing.coordinator === null ? "" : actorKey(actorOf(staffing.coordinator));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>함께하는 이</DialogTitle></DialogHeader>
                <div className="flex flex-col gap-5 text-[length:var(--ui-text-sm)]">
                    <section aria-label="함께하는 팀" className="flex flex-col gap-2">
                        <h3 className="font-medium text-muted-foreground">함께하는 팀</h3>
                        {staffing.teams.length === 0
                            ? <p className="text-muted-foreground">팀 없이 연 프로젝트예요. 초대한 이와 진행 담당만 함께해요.</p>
                            : (
                                <ul className="flex flex-col gap-1">
                                    {staffing.teams.map((team) => (
                                        <li key={team.id} className="flex items-center gap-2">
                                            <Lock className="size-4 text-muted-foreground" aria-hidden />
                                            <Link href={paths.team(team.id)} className="hover:underline">{team.name}</Link>
                                            {team.origin ? <Badge variant="outline">연 팀</Badge> : null}
                                        </li>
                                    ))}
                                </ul>
                            )}
                    </section>

                    <label className="flex flex-col gap-2">
                        <span className="font-medium text-muted-foreground">진행 담당</span>
                        <NativeSelect
                            aria-label="진행 담당"
                            className="w-full"
                            value={current}
                            onChange={(event) =>
                            {
                                const picked = staffing.candidates.find((actor) => actorKey(actorOf(actor)) === event.target.value);

                                run(setCoordinator(projectId, picked === undefined ? null : actorOf(picked)));
                            }}
                        >
                            <NativeSelectOption value="">정하지 않기</NativeSelectOption>
                            {staffing.coordinator !== null && !inside.has(current)
                                ? <NativeSelectOption value={current}>{staffing.coordinator.name}</NativeSelectOption>
                                : null}
                            {staffing.candidates.map((actor) => <NativeSelectOption key={actorKey(actorOf(actor))} value={actorKey(actorOf(actor))}>{actor.name}</NativeSelectOption>)}
                        </NativeSelect>
                    </label>

                    <section aria-label="초대한 이" className="flex flex-col gap-2">
                        <div className="flex items-center">
                            <h3 className="font-medium text-muted-foreground">초대한 이</h3>
                            <DropdownMenu>
                                <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="ml-auto" disabled={outsiders.length === 0} />}>
                                    <UserPlus data-icon="inline-start" aria-hidden />초대하기
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    {outsiders.map((deployment) => (
                                        <DropdownMenuItem key={deployment.id} onClick={() => run(invite(projectId, { type: "instance", instanceId: deployment.id }))}>{deployment.name}</DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                        {staffing.invitees.length === 0
                            ? <p className="text-muted-foreground">팀 밖의 배포를 초대하면 이 프로젝트의 공간을 함께 읽고 써요.</p>
                            : <ul className="flex flex-col gap-1">{staffing.invitees.map((actor) => <li key={actorKey(actorOf(actor))}>{actor.name}</li>)}</ul>}
                    </section>
                    {error === null ? null : <p role="alert" className="text-destructive">{error}</p>}
                </div>
            </DialogContent>
        </Dialog>
    );
}
