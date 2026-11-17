"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Hash, Layers, Lock } from "@os-playground/ui/icons";

import { templateFromTeamAction } from "@/app/(app)/_lib/templateActions";
import { MembersTab } from "@/app/(app)/teams/_components/MembersTab";
import { OpenFromTemplateDialog } from "@/app/(app)/teams/_components/OpenFromTemplateDialog";
import { ChannelTogglePanel } from "@/components/apps/ChannelTogglePanel";
import { ConnectionList } from "@/components/apps/ConnectionList";
import { PurposeField } from "@/components/channel/PurposeField";
import { visibilityHint } from "@/components/channel/VisibilityChoice";
import type { TeamDetailsTab, TeamDialogValues } from "@/app/(app)/_lib/loadChannelDialogs";
import { ErrorText } from "@/components/screen/ErrorText";
import { PendingCardList, PendingLines } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";
import type { TeamDetail } from "@/lib/teamsApi";
import type { TeamTemplateView } from "@/lib/templatesApi";

/**
 * 팀 정보 다이얼로그. Slack 의 채널 정보 다이얼로그처럼 팀 채널 헤더의 이름(⌄)을 누르면 열린다. 옛 팀 설정 화면을 이 다이얼로그로 옮겼다.
 *
 * - 정보: 목적(설명) · 공개 범위 · 만든 날 · 팀 코디네이터 · 함께하는 프로젝트 · 템플릿 출처. 있는 것만 선다.
 * - 멤버: 팀원 목록, 팀원 더하기와 제거, 팀 코디네이터 정하기(`MembersTab`).
 * - 설정: 이 팀으로 템플릿 만들기 · 프로젝트 만들기, 이 채널의 커넥터 · 스킬 켜기(`ChannelTogglePanel`), 연결.
 *
 * ⚠ 다이얼로그와 처음 선택할 탭은 주소(`?details=`)에 있고, 목적 · 켜기 · 템플릿 출처 · 배포 · 연결은 서버가 다이얼로그를 열 때 함께 읽어 넘긴다(`values`).
 *    주소가 바뀌어 서버가 읽는 동안은 `values` 가 없어 기다리는 얼굴로 선다. 다이얼로그 안의 탭은 다시 읽지 않아 주소에 두지 않는다.
 * ⚠ 팀의 이름 · 공개 범위 · 보관을 바꾸는 창구는 아직 없다. 공개 범위는 읽기만 하고 이름 고치기와 보관은 서지 않는다.
 * ⚠ 만든 사람은 팀에 남지 않아 서지 않는다(`TeamDetail` 에 없다).
 * ⚠ 팀의 파일은 팀 채널의 「파일 및 링크」 탭에 있어 이 다이얼로그에 두지 않는다.
 * ⚠ 「프로젝트 만들기」와 「템플릿으로 프로젝트 만들기」는 이 다이얼로그를 닫고 연다. 후자의 다이얼로그는 이 다이얼로그가 닫혀도 남도록 이 다이얼로그 밖에 둔다.
 */
export type { TeamDetailsTab };

const day = (iso: string): string => new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric" }).format(new Date(iso));

function Row({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-1">
            <dt className="text-[length:var(--ui-text-xs)] font-medium text-muted-foreground">{label}</dt>
            <dd className="text-[length:var(--ui-text-sm)]">{children}</dd>
        </div>
    );
}

export function TeamDetailsDialog({ detail, values, open, onOpenChange, initialTab = "info", onOpenProject }: {
    readonly detail: TeamDetail;
    /** 서버가 읽은 다이얼로그의 값. 다이얼로그를 막 열어 서버가 읽는 동안은 없다 */
    readonly values: TeamDialogValues | undefined;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly initialTab?: TeamDetailsTab;
    /** 「프로젝트 만들기」. 호출하는 쪽이 그 다이얼로그를 연다 */
    readonly onOpenProject: () => void;
})
{
    const router = useRouter();
    const id = detail.team.id;
    const [tab, setTab] = useState<TeamDetailsTab>(initialTab);
    const [fromTemplate, setFromTemplate] = useState(false);
    // ⚠ 「템플릿으로 프로젝트 만들기」는 이 다이얼로그를 닫고 연다. 닫으면 주소의 `?details=` 가 빠져 서버가 템플릿을 더 읽지 않으므로, 누를 때의 템플릿을 든다
    const [heldTemplate, setHeldTemplate] = useState<NonNullable<TeamTemplateView> | null>(null);
    const [exporting, startExport] = useTransition();
    const [failed, setFailed] = useState(false);

    // ⚠ 다이얼로그를 열 때마다 호출한 쪽이 선택한 탭으로 연다(헤더의 사람 수는 멤버, ⋮ 의 「팀 설정」은 설정). 효과 대신 그리는 동안 (열림, 선택한 탭)이 바뀐 것을 보고 맞춘다
    const opening = open ? initialTab : undefined;
    const [seen, setSeen] = useState(opening);

    if (opening !== seen)
    {
        setSeen(opening);

        if (opening !== undefined)
        {
            setTab(opening);
        }
    }

    const exportTeam = (): void =>
    {
        setFailed(false);
        startExport(async () =>
        {
            const sent = await templateFromTeamAction(id);

            if (sent.ok)
            {
                onOpenChange(false);
                router.push(paths.template(sent.value.id));

                return;
            }

            setFailed(true);
        });
    };

    const closed = detail.team.visibility === "private";
    const Mark = closed ? Lock : Hash;
    const template = values?.template ?? null;

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="flex h-[min(40rem,85vh)] flex-col gap-3 sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Mark className="size-4 shrink-0 text-muted-foreground" {...(closed ? { "aria-label": "비공개" } : { "aria-hidden": true })} />
                            {detail.team.name}
                        </DialogTitle>
                    </DialogHeader>
                    <Tabs value={tab} onValueChange={(next) => setTab(next as TeamDetailsTab)} className="min-h-0 flex-1 gap-3">
                        <TabsList variant="line">
                            <TabsTrigger value="info">정보</TabsTrigger>
                            <TabsTrigger value="members">멤버 {detail.members.length}</TabsTrigger>
                            <TabsTrigger value="settings">설정</TabsTrigger>
                        </TabsList>
                        <TabsContent value="info" className="min-h-0 overflow-y-auto">
                            <div className="flex flex-col gap-5 pb-2">
                                {values === undefined ? <PendingLines /> : <PurposeField key={values.purpose?.purpose ?? ""} kind="team" id={id} purpose={values.purpose} />}
                                <dl className="flex flex-col gap-4">
                                    <Row label="공개 범위"><span className="font-medium">{closed ? "비공개 채널" : "공개 채널"}</span> <span className="text-muted-foreground">{visibilityHint(detail.team.visibility)}</span></Row>
                                    <Row label="만든 날">{day(detail.team.createdAt)}</Row>
                                    <Row label="팀 코디네이터">{detail.team.lead ?? <span className="text-muted-foreground">아직 없어요</span>}</Row>
                                    {detail.projects.length === 0
                                        ? null
                                        : (
                                            <Row label="함께하는 프로젝트">
                                                <ul aria-label="함께하는 프로젝트" className="flex flex-col gap-1">
                                                    {detail.projects.map((project) => (
                                                        <li key={project.id} className="flex items-center gap-2">
                                                            <Hash className="size-4 text-muted-foreground" aria-hidden />
                                                            <Link href={paths.project(project.id)} onClick={() => onOpenChange(false)} className="hover:underline">{project.name}</Link>
                                                            {project.origin ? <Badge variant="outline">연 팀</Badge> : null}
                                                        </li>
                                                    ))}
                                                </ul>
                                            </Row>
                                        )}
                                    {template === null
                                        ? null
                                        : (
                                            <Row label="템플릿">
                                                <span data-slot="team-template" className="flex items-center gap-2">
                                                    <Layers className="size-4 text-muted-foreground" aria-hidden />
                                                    <span>
                                                        {template.source.local
                                                            ? <Link href={paths.template(template.source.templateId)} onClick={() => onOpenChange(false)} className="font-medium hover:underline">{template.source.name ?? template.name}</Link>
                                                            : <span className="font-medium">{template.name}</span>}
                                                        <span className="text-muted-foreground"> v{template.source.version} 템플릿에서 넣은 팀이에요.</span>
                                                    </span>
                                                </span>
                                            </Row>
                                        )}
                                </dl>
                            </div>
                        </TabsContent>
                        <TabsContent value="members" className="min-h-0 overflow-y-auto"><MembersTab detail={detail} deployments={values?.deployments ?? []} /></TabsContent>
                        <TabsContent value="settings" className="min-h-0 overflow-y-auto">
                            <div className="flex flex-col gap-6 pb-2">
                                <div className="flex flex-col gap-2">
                                    <div className="flex flex-wrap gap-2">
                                        <Button variant="outline" size="sm" disabled={exporting} onClick={exportTeam}>이 팀으로 템플릿 만들기</Button>
                                        <Button variant="outline" size="sm" onClick={() => { onOpenChange(false); onOpenProject(); }}>프로젝트 만들기</Button>
                                        {template === null ? null : <Button variant="outline" size="sm" onClick={() => { setHeldTemplate(template); onOpenChange(false); setFromTemplate(true); }}>템플릿으로 프로젝트 만들기</Button>}
                                    </div>
                                    {failed ? <ErrorText size="sm">템플릿을 만들지 못했어요. 다시 해 주세요.</ErrorText> : null}
                                </div>
                                {values === undefined ? <PendingLines lines={3} /> : <ChannelTogglePanel kind="team" id={id} view={values.toggles} />}
                                <section aria-label="연결" className="flex flex-col gap-2">
                                    <h3 className="text-[length:var(--ui-text-sm)] font-medium">연결</h3>
                                    {values === undefined
                                        ? <PendingCardList label="앱 연결" tile detail={false} />
                                        : <ConnectionList target={`team:${id}`} initial={values.connections} note="이 연결로 가져온 내용은 채널의 멤버 모두가 봐요." orgNote="공개 채널은 조직 전체 연결을 써요." />}
                                </section>
                            </div>
                        </TabsContent>
                    </Tabs>
                </DialogContent>
            </Dialog>
            {heldTemplate === null ? null : <OpenFromTemplateDialog teamId={id} template={heldTemplate} open={fromTemplate} onOpenChange={setFromTemplate} />}
        </>
    );
}
