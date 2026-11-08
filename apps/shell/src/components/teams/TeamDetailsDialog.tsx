"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Hash, Layers, Lock } from "@os-playground/ui/icons";

import { MembersTab } from "@/app/(app)/teams/_components/MembersTab";
import { OpenFromTemplateDialog } from "@/app/(app)/teams/_components/OpenFromTemplateDialog";
import { AttachedPanel } from "@/components/apps/AttachedPanel";
import { ConnectionList } from "@/components/apps/ConnectionList";
import { PurposeField } from "@/components/channel/PurposeField";
import { visibilityHint } from "@/components/channel/VisibilityChoice";
import { ErrorText } from "@/components/screen/ErrorText";
import { attachedTo, type AttachedView } from "@/lib/attachApi";
import { paths } from "@/lib/paths";
import type { TeamDetail } from "@/lib/teamsApi";
import { issueView } from "@/lib/templates";
import { teamTemplateOf, templateFromTeam, type TeamTemplateView } from "@/lib/templatesApi";

/**
 * 팀 정보 창. Slack 의 채널 정보 창처럼 팀 채널 머리의 이름(⌄)을 누르면 열린다. 옛 팀 설정 화면을 이 창으로 옮겼다.
 *
 * - 정보: 목적(설명) · 공개 범위 · 만든 날 · 팀 코디네이터 · 함께하는 프로젝트 · 붙은 앱과 스킬 · 템플릿 출처. 있는 것만 선다.
 * - 멤버: 팀원 목록, 팀원 더하기와 빼기, 팀 코디네이터 정하기(`MembersTab`).
 * - 설정: 이 팀으로 템플릿 만들기 · 프로젝트 만들기, 앱 · 스킬 붙이기, 연결.
 *
 * ⚠ 팀의 이름 · 공개 범위 · 보관을 바꾸는 창구는 아직 없다. 공개 범위는 읽기만 하고 이름 고치기와 보관은 서지 않는다.
 * ⚠ 만든 사람은 팀에 남지 않아 서지 않는다(`TeamDetail` 에 없다).
 * ⚠ 팀의 파일은 팀 채널의 「파일 및 링크」 탭에 있어 이 창에 두지 않는다.
 * ⚠ 「프로젝트 만들기」와 「템플릿으로 프로젝트 만들기」는 이 창을 닫고 연다. 후자의 창은 이 창이 닫혀도 남도록 이 창 밖에 둔다.
 */
export type TeamDetailsTab = "info" | "members" | "settings";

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

export function TeamDetailsDialog({ detail, open, onOpenChange, initialTab = "info", onChanged, onOpenProject }: {
    readonly detail: TeamDetail;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly initialTab?: TeamDetailsTab;
    /** 팀원이 바뀌었다. 부르는 쪽이 팀을 다시 읽는다 */
    readonly onChanged: () => void;
    /** 「프로젝트 만들기」. 부르는 쪽이 그 창을 연다 */
    readonly onOpenProject: () => void;
})
{
    const router = useRouter();
    const id = detail.team.id;
    const [tab, setTab] = useState<TeamDetailsTab>(initialTab);
    const [attached, setAttached] = useState<AttachedView | undefined>(undefined);
    const [link, setLink] = useState<TeamTemplateView | undefined>(undefined);
    const [fromTemplate, setFromTemplate] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() =>
    {
        if (open)
        {
            setTab(initialTab);
        }
    }, [open, initialTab]);

    const load = useCallback((): void =>
    {
        void attachedTo({ kind: "team", teamId: id }).then(setAttached);
        void teamTemplateOf(id).then(setLink);
    }, [id]);

    useEffect(() =>
    {
        if (open)
        {
            load();
        }
    }, [open, load]);

    const exportTeam = (): void =>
    {
        setExporting(true);
        setProblem(null);
        void templateFromTeam(id).then((sent) =>
        {
            setExporting(false);

            if (sent.ok)
            {
                onOpenChange(false);
                router.push(paths.template(sent.value.id));

                return;
            }

            const first = sent.issues[0];

            setProblem(first === undefined ? sent.error : issueView(first).message);
        });
    };

    const closed = detail.team.visibility === "private";
    const Mark = closed ? Lock : Hash;
    const apps = attached?.attached.filter((row) => row.item.kind === "app") ?? [];
    const skills = attached?.attached.filter((row) => row.item.kind === "skill") ?? [];
    const template = link === undefined || link === null ? null : link;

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
                                <PurposeField kind="team" id={id} />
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
                                    {apps.length + skills.length === 0
                                        ? null
                                        : (
                                            <Row label={`붙은 앱 ${apps.length} · 스킬 ${skills.length}`}>
                                                <ul aria-label="붙은 것 요약" className="flex flex-wrap gap-1.5">
                                                    {[...apps, ...skills].map((row) => <li key={row.key}><Badge variant="outline">{row.name}</Badge></li>)}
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
                        <TabsContent value="members" className="min-h-0 overflow-y-auto"><MembersTab detail={detail} onChanged={onChanged} /></TabsContent>
                        <TabsContent value="settings" className="min-h-0 overflow-y-auto">
                            <div className="flex flex-col gap-6 pb-2">
                                <section aria-label="팀 일" className="flex flex-col gap-2">
                                    <div className="flex flex-wrap gap-2">
                                        <Button variant="outline" size="sm" disabled={exporting} onClick={exportTeam}>이 팀으로 템플릿 만들기</Button>
                                        <Button variant="outline" size="sm" onClick={() => { onOpenChange(false); onOpenProject(); }}>프로젝트 만들기</Button>
                                        {template === null ? null : <Button variant="outline" size="sm" onClick={() => { onOpenChange(false); setFromTemplate(true); }}>템플릿으로 프로젝트 만들기</Button>}
                                    </div>
                                    {problem === null ? null : <ErrorText size="sm">템플릿을 만들지 못했어요. {problem}</ErrorText>}
                                </section>
                                <AttachedPanel target={{ kind: "team", teamId: id }} subject="이 팀" />
                                <section aria-label="연결" className="flex flex-col gap-2">
                                    <h3 className="text-[length:var(--ui-text-sm)] font-medium">연결</h3>
                                    <ConnectionList target={`team:${id}`} note="이 연결로 가져온 내용은 채널의 멤버 모두가 봐요." orgNote="공개 채널은 조직 전체 연결을 써요." />
                                </section>
                            </div>
                        </TabsContent>
                    </Tabs>
                </DialogContent>
            </Dialog>
            {template === null ? null : <OpenFromTemplateDialog teamId={id} template={template} open={fromTemplate} onOpenChange={setFromTemplate} />}
        </>
    );
}
