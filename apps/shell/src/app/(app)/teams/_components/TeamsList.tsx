"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Plus, Users } from "@os-playground/ui/icons";

import { PendingTableRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { listTeams, type TeamRow } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

import { CreateTeamDialog } from "./CreateTeamDialog";

/**
 * 팀 › 모든 팀. 조직의 팀 목록과 팀 만들기. 팀은 사람과 배포가 함께 있는 상설 단위이고, 팀마다 팀 채널이 하나 선다.
 *
 * ⚠ 줄을 누르면 그 팀의 설정(팀원 · 팀 코디네이터 · 팀 공간)으로 가고, 「채널」은 그 팀의 채널로 간다.
 * ⚠ 실물 앱에는 없는 화면이라 모양은 에이전트 목록(Console)을 따랐다(`docs/findings.md`).
 */
export function TeamsList()
{
    const router = useRouter();
    const [teams, setTeams] = useState<ReadonlyArray<TeamRow> | undefined | null>(null);
    const [creating, setCreating] = useState(false);

    useEffect(() =>
    {
        void listTeams().then(setTeams);
    }, []);

    const create = <Button onClick={() => setCreating(true)}><Plus data-icon="inline-start" aria-hidden />팀 만들기</Button>;

    return (
        <ScreenFrame title="팀" {...(teams?.length === 0 ? {} : { actions: create })}>
            {teams === undefined
                    ? <ErrorText>팀 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                : teams?.length === 0
                    ? <EmptyState media={<Users className="size-6" aria-hidden />} title="아직 팀이 없어요" description="팀을 만들고 사람과 배포를 팀원으로 더해 보세요." action={create} />
                    : (
                            <Table aria-label="팀" aria-busy={teams === null || undefined}>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>이름</TableHead>
                                        <TableHead>팀 코디네이터</TableHead>
                                        <TableHead>팀원</TableHead>
                                        <TableHead><span className="sr-only">채널</span></TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody data-reveal={teams === null ? undefined : ""}>
                                    {teams === null ? <PendingTableRows columns={4} last="action" /> : teams.map((team) => (
                                        <TableRow key={team.id} className="cursor-pointer" onClick={() => router.push(paths.teamSettings(team.id))}>
                                            <TableCell><Link href={paths.teamSettings(team.id)} className="font-medium hover:underline">{team.name}</Link></TableCell>
                                            <TableCell className={team.lead === null ? "text-muted-foreground" : ""}>{team.lead ?? "없음"}</TableCell>
                                            <TableCell>{team.members}명</TableCell>
                                            <TableCell className="text-right">
                                                <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.team(team.id)} onClick={(event) => event.stopPropagation()} />}>채널 열기</Button>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
            <CreateTeamDialog open={creating} onOpenChange={setCreating} />
        </ScreenFrame>
    );
}
