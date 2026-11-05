"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import type { SpaceScope } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Hash } from "@os-playground/ui/icons";

import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { teamDetail, type TeamDetail } from "@/lib/teamsApi";

import { MembersTab } from "./MembersTab";
import { OpenProjectDialog } from "./OpenProjectDialog";

/**
 * 팀 › 팀 설정. 팀원(사람과 배포)과 팀장, 팀 공간, 팀이 함께하는 프로젝트. 팀의 대화는 팀 채널에 있다.
 *
 * ⚠ 팀장은 배포 팀원 가운데 하나이고, 팀 채널에서 아무도 부르지 않은 말을 받는다.
 * ⚠ 팀 공간은 그 팀의 팀원만 읽고, 팀의 사람과 팀장만 쓴다.
 */
export function TeamSettings({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [detail, setDetail] = useState<TeamDetail | undefined | null>(null);
    const [opening, setOpening] = useState(false);
    const space = useMemo((): SpaceScope => ({ kind: "team", teamId: id }), [id]);

    const load = useCallback((): void =>
    {
        void teamDetail(id).then((sent) => setDetail(sent.ok ? sent.value : sent.status === 404 ? undefined : null));
    }, [id]);

    useEffect(load, [load]);

    if (detail === null)
    {
        return null;
    }

    if (detail === undefined)
    {
        return <ScreenFrame title="팀 설정"><EmptyState title="팀이 없어요" description="지워졌거나 다른 조직의 팀이에요." action={<Button render={<Link href={paths.teams()} />}>모든 팀 보기</Button>} /></ScreenFrame>;
    }

    return (
        <ScreenFrame
            title={detail.team.name}
            actions={
                <>
                    <Button variant="outline" onClick={() => setOpening(true)}>프로젝트 열기</Button>
                    <Button render={<Link href={paths.team(id)} />}>채널 열기</Button>
                </>
            }
        >
            <Tabs defaultValue="members" className="gap-4">
                <TabsList variant="line">
                    <TabsTrigger value="members">팀원</TabsTrigger>
                    <TabsTrigger value="space">팀 공간</TabsTrigger>
                    <TabsTrigger value="projects">프로젝트</TabsTrigger>
                </TabsList>
                <TabsContent value="members"><MembersTab detail={detail} onChanged={load} /></TabsContent>
                <TabsContent value="space"><DriveBrowser space={space} className="h-[32rem]" /></TabsContent>
                <TabsContent value="projects">
                    {detail.projects.length === 0
                        ? <EmptyState title="아직 함께하는 프로젝트가 없어요" action={<Button onClick={() => setOpening(true)}>프로젝트 열기</Button>} />
                        : (
                            <ul aria-label="프로젝트" className="flex flex-col gap-1">
                                {detail.projects.map((project) => (
                                    <li key={project.id} className="flex items-center gap-2 py-1">
                                        <Hash className="size-4 text-muted-foreground" aria-hidden />
                                        <Link href={paths.project(project.id)} className="hover:underline">{project.name}</Link>
                                        {project.origin ? <Badge variant="outline">연 팀</Badge> : null}
                                    </li>
                                ))}
                            </ul>
                        )}
                </TabsContent>
            </Tabs>
            <OpenProjectDialog team={detail} open={opening} onOpenChange={setOpening} />
        </ScreenFrame>
    );
}
