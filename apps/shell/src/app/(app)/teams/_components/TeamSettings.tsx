"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PendingText } from "@os-playground/blocks/pending";
import type { SpaceScope } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Hash, Layers, Lock } from "@os-playground/ui/icons";

import { AttachedPanel } from "@/components/apps/AttachedPanel";
import { ConnectionList } from "@/components/apps/ConnectionList";
import { PurposeField } from "@/components/channel/PurposeField";
import { visibilityHint } from "@/components/channel/VisibilityChoice";
import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { PendingSection } from "@/components/screen/Pending";
import { ScreenFrame, ScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { teamDetail, type TeamDetail } from "@/lib/teamsApi";
import { issueView } from "@/lib/templates";
import { teamTemplateOf, templateFromTeam, type TeamTemplateView } from "@/lib/templatesApi";
import { ErrorText } from "@/components/screen/ErrorText";

import { MembersTab } from "./MembersTab";
import { OpenFromTemplateDialog } from "./OpenFromTemplateDialog";
import { OpenProjectDialog } from "./OpenProjectDialog";

/**
 * 팀 › 팀 설정. 팀 채널의 목적, 팀원(사람과 배포)과 팀 코디네이터, 팀 공간, 팀이 함께하는 프로젝트. 팀의 대화는 팀 채널에 있다.
 *
 * ⚠ 팀 코디네이터는 배포 팀원 가운데 하나이고, 팀 채널에서 아무도 부르지 않은 말을 받는다.
 * ⚠ 팀 공간은 그 팀의 팀원만 읽고, 팀의 사람과 팀 코디네이터만 쓴다.
 * ⚠ 「이 팀으로 템플릿 만들기」는 팀을 뽑아 버전 1 로 저장하고 그 템플릿의 상세로 간다. 기억 · 프로젝트 파일 · 대화는 담지 않는다.
 * ⚠ 템플릿을 넣어 만든 팀이면 출처 템플릿과 판을 알리고, 그 프로젝트 템플릿으로 프로젝트를 여는 단추를 세운다.
 * ⚠ 「앱 · 스킬」은 이 팀에 붙인 앱과 독립 스킬이다(`AttachedPanel`). 팀원이 붙이고 뗀다. 「연결」과 달리 계정을 맺는 일이 아니다.
 * ⚠ 「연결」은 이 팀 채널의 에이전트가 앱을 쓸 때의 연결이다. 비공개 채널은 채널의 연결을 구성원이 맺고, 공개 채널은 조직 전체 연결을 쓴다.
 */
/** 팀이 오기 전의 팀 설정. 같은 단추와 탭이 서고, 이름 · 공개 범위 · 탭 본문의 자리만 막대로 선다 */
export function TeamSettingsPending()
{
    return (
        <ScreenPending
            actions={
                <>
                    <Button variant="outline" disabled>이 팀으로 템플릿 만들기</Button>
                    <Button variant="outline" disabled>프로젝트 만들기</Button>
                    <Button disabled>채널 열기</Button>
                </>
            }
        >
            <p aria-hidden className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                <Hash className="size-4 text-muted-foreground" aria-hidden />
                <PendingText length={20} />
            </p>
            <Tabs value="members" className="gap-4">
                <TabsList variant="line">
                    <TabsTrigger value="members" disabled>팀원</TabsTrigger>
                    <TabsTrigger value="space" disabled>팀 공간</TabsTrigger>
                    <TabsTrigger value="projects" disabled>프로젝트</TabsTrigger>
                    <TabsTrigger value="attached" disabled>앱 · 스킬</TabsTrigger>
                    <TabsTrigger value="connections" disabled>연결</TabsTrigger>
                </TabsList>
                <TabsContent value="members"><PendingSection blocks={1} /></TabsContent>
            </Tabs>
        </ScreenPending>
    );
}

export function TeamSettings({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [detail, setDetail] = useState<TeamDetail | undefined | null>(null);
    const [opening, setOpening] = useState(false);
    const [fromTemplate, setFromTemplate] = useState(false);
    const [link, setLink] = useState<TeamTemplateView | undefined>(undefined);
    const [exporting, setExporting] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const router = useRouter();
    const space = useMemo((): SpaceScope => ({ kind: "team", teamId: id }), [id]);

    const load = useCallback((): void =>
    {
        void teamDetail(id).then((sent) => setDetail(sent.ok ? sent.value : sent.status === 404 ? undefined : null));
        void teamTemplateOf(id).then(setLink);
    }, [id]);

    const exportTeam = (): void =>
    {
        setExporting(true);
        setProblem(null);
        void templateFromTeam(id).then((sent) =>
        {
            setExporting(false);

            if (sent.ok)
            {
                router.push(paths.template(sent.value.id));

                return;
            }

            const first = sent.issues[0];

            setProblem(first === undefined ? sent.error : issueView(first).message);
        });
    };

    useEffect(load, [load]);

    if (detail === null)
    {
        return <TeamSettingsPending />;
    }

    if (detail === undefined)
    {
        return <ScreenFrame title="팀 설정"><EmptyState title="팀이 없어요" description="지워졌거나 볼 수 없는 팀이에요." action={<Button nativeButton={false} render={<Link href={paths.teams()} />}>모든 팀 보기</Button>} /></ScreenFrame>;
    }

    return (
        <ScreenFrame
            title={detail.team.name}
            actions={
                <>
                    <Button variant="outline" disabled={exporting} onClick={exportTeam}>이 팀으로 템플릿 만들기</Button>
                    <Button variant="outline" onClick={() => setOpening(true)}>프로젝트 만들기</Button>
                    <Button nativeButton={false} render={<Link href={paths.team(id)} />}>채널 열기</Button>
                </>
            }
        >
            {problem === null ? null : <ErrorText size="sm">템플릿을 만들지 못했어요. {problem}</ErrorText>}
            {link === undefined || link === null
                ? null
                : (
                    <div data-slot="team-template" className="flex flex-wrap items-center gap-3 rounded-md border border-border px-4 py-3">
                        <Layers className="size-5 text-muted-foreground" aria-hidden />
                        <span className="text-[length:var(--ui-text-sm)]">
                            {link.source.local
                                ? <Link href={paths.template(link.source.templateId)} className="font-medium hover:underline">{link.source.name ?? link.name}</Link>
                                : <span className="font-medium">{link.name}</span>}
                            <span className="text-muted-foreground"> v{link.source.version} 템플릿에서 넣은 팀이에요.</span>
                        </span>
                        <Button variant="outline" size="sm" className="ml-auto" onClick={() => setFromTemplate(true)}>템플릿으로 프로젝트 만들기</Button>
                    </div>
                )}
            <p data-slot="team-visibility" className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                {detail.team.visibility === "private" ? <Lock className="size-4 text-muted-foreground" aria-hidden /> : <Hash className="size-4 text-muted-foreground" aria-hidden />}
                <span className="font-medium">{detail.team.visibility === "private" ? "비공개 채널" : "공개 채널"}</span>
                <span className="text-muted-foreground">{visibilityHint(detail.team.visibility)}</span>
            </p>
            <PurposeField kind="team" id={id} />
            <Tabs defaultValue="members" className="gap-4">
                <TabsList variant="line">
                    <TabsTrigger value="members">팀원</TabsTrigger>
                    <TabsTrigger value="space">팀 공간</TabsTrigger>
                    <TabsTrigger value="projects">프로젝트</TabsTrigger>
                    <TabsTrigger value="attached">앱 · 스킬</TabsTrigger>
                    <TabsTrigger value="connections">연결</TabsTrigger>
                </TabsList>
                <TabsContent value="members"><MembersTab detail={detail} onChanged={load} /></TabsContent>
                <TabsContent value="space"><DriveBrowser space={space} className="h-[32rem]" /></TabsContent>
                <TabsContent value="projects">
                    {detail.projects.length === 0
                        ? <EmptyState title="아직 함께하는 프로젝트가 없어요" action={<Button onClick={() => setOpening(true)}>프로젝트 만들기</Button>} />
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
                <TabsContent value="attached"><AttachedPanel target={{ kind: "team", teamId: id }} subject="이 팀" /></TabsContent>
                <TabsContent value="connections">
                    <ConnectionList target={`team:${id}`} note="이 연결로 가져온 내용은 채널의 멤버 모두가 봐요." orgNote="공개 채널은 조직 전체 연결을 써요." />
                </TabsContent>
            </Tabs>
            <OpenProjectDialog team={detail} open={opening} onOpenChange={setOpening} />
            {link === undefined || link === null ? null : <OpenFromTemplateDialog teamId={id} template={link} open={fromTemplate} onOpenChange={setFromTemplate} />}
        </ScreenFrame>
    );
}
