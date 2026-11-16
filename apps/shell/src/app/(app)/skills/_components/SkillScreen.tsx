"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { MoreHorizontal, Sparkles } from "@os-playground/ui/icons";

import { PendingSection } from "@/components/screen/Pending";
import { archiveSkillAction, withdrawListingAction } from "@/app/(app)/_lib/skillActions";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../agents/_components/labels";
import { SkillContentTab } from "./SkillContentTab";
import { SkillPublishDialog } from "./SkillPublishDialog";
import { SkillOverviewTab } from "./SkillOverviewTab";
import { SkillVersionsTab } from "./SkillVersionsTab";
import type { SkillPage } from "../_lib/loadSkills";
import { ErrorText } from "@/components/screen/ErrorText";
import { MobileSidebarTrigger } from "@/components/screen/MobileSidebarTrigger";

/**
 * 스킬 하나(2026-11-08). 머리(아이콘 · 이름 · 회색 「만든 사람 · vN · 고친 때」 · 오른쪽 `···`)와 밑줄 탭 셋: 개요 · 내용 · 버전.
 *
 * ⚠ 개요는 설명과 작은 버전, 내용은 버전을 선택해 파일을 보는 곳, 버전은 새 버전 업로드와 승인 · 제안 · 거절이 서는 곳이다.
 * ⚠ 보관하면 붙인 곳에서 모두 떨어지고 새 버전도 받지 않는다. 이름은 다시 쓸 수 없다. 보관은 `···` 메뉴에 있다.
 * ⚠ 「고친 때」는 가장 새 버전을 업로드한 때다.
 * ⚠ 이동 경로의 「앱」은 스킬이 든 조직 앱의 페이지로 간다(2026-11-16). 보관한 뒤에도 그리로 돌아간다.
 * ⚠ **스킬과 스토어의 게시 상태는 서버가 함께 읽어 넘긴다**(`skills/_lib/loadSkills.ts`, 게시 줄은 서버가 이 스킬의 것만 걸러 준다). 보관 · 스토어에서 게시 취소 · 업로드 · 버전 바꾸기는
 *    Server Action 이고 끝나면 서버가 다시 그린다(2026-11-12). 어느 탭을 보는지와 열린 창은 화면의 상태로 남는다.
 */
function Frame({ name, subtitle, actions, children, pending = false, home = paths.apps() }: { readonly name: ReactNode; readonly subtitle: ReactNode; readonly actions: ReactNode; readonly children: ReactNode; readonly pending?: boolean; /** 이동 경로의 「앱」이 가는 곳. 스킬이 든 조직 앱이다 */ readonly home?: string })
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy={pending || undefined}>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col px-6 pt-8 pb-8">
                    <nav aria-label="이동 경로" className="mb-3 flex min-w-0 items-center gap-2 text-[length:var(--ui-text-sm)]">
                        <MobileSidebarTrigger />
                        <Link href={home} className="shrink-0 text-muted-foreground hover:text-foreground">앱</Link>
                        <span className="text-muted-foreground">/</span>
                        <span className="truncate">{name}</span>
                    </nav>
                    <div className="flex items-start gap-3">
                        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Sparkles className="size-5" /></span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">{name}</h1>
                            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle}</p>
                        </div>
                        {actions}
                    </div>
                    {children}
                </div>
            </div>
        </div>
    );
}

const TABS = (disabled: boolean) => (
    <TabsList variant="line">
        <TabsTrigger value="overview" disabled={disabled}>개요</TabsTrigger>
        <TabsTrigger value="content" disabled={disabled}>내용</TabsTrigger>
        <TabsTrigger value="versions" disabled={disabled}>버전</TabsTrigger>
    </TabsList>
);

export function SkillScreen({ page }: { readonly page: SkillPage })
{
    const router = useRouter();
    const now = useNowOnce();
    const [tab, setTab] = useState("overview");
    const [problem, setProblem] = useState<string | null>(null);
    const [archiving, setArchiving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [, startTransition] = useTransition();

    if (page.kind === "missing")
    {
        return <EmptyState className="h-full" title="스킬이 없어요" description="삭제됐거나 볼 수 없는 스킬이에요." action={<Button nativeButton={false} render={<Link href={paths.apps()} />}>앱 보기</Button>} />;
    }

    if (page.kind === "failed")
    {
        return <EmptyState className="h-full" title="스킬을 읽지 못했어요" description="새로고침해 주세요." />;
    }

    const { detail, listing } = page;
    const id = detail.id;
    const home = detail.appId === undefined ? paths.apps() : paths.orgApp(detail.appId);

    const latest = detail.versions.at(-1);
    const subtitle = [detail.createdBy, detail.current === undefined ? undefined : `v${detail.current}`, latest === undefined ? undefined : since(latest.authoredAt, now)].filter((part) => part !== undefined && part !== "").join(" · ");

    return (
        <Frame
            name={detail.name}
            subtitle={subtitle}
            home={home}
            actions={detail.archived
                ? <Badge variant="secondary">보관됨</Badge>
                : (
                    <>
                        {listing === undefined ? null : <Badge variant="secondary">{listing.status === "submitted" ? "스토어 심사 중" : "스토어에 게시됨"}</Badge>}
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                {listing === undefined
                                    ? <DropdownMenuItem onClick={() => setPublishing(true)}>스토어에 업로드</DropdownMenuItem>
                                    : <DropdownMenuItem onClick={() => startTransition(async () => { await withdrawListingAction(listing.id); })}>스토어에서 게시 취소</DropdownMenuItem>}
                                <DropdownMenuItem onClick={() => setArchiving(true)}>보관하기</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
        >
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            <SkillPublishDialog skillId={id} open={publishing} onOpenChange={setPublishing} />
            <Tabs value={tab} onValueChange={(next) => setTab(String(next))} className="pt-6">
                {TABS(false)}
                <TabsContent value="overview"><SkillOverviewTab detail={detail} onVersions={() => setTab("versions")} /></TabsContent>
                <TabsContent value="content"><SkillContentTab detail={detail} /></TabsContent>
                <TabsContent value="versions"><SkillVersionsTab detail={detail} /></TabsContent>
            </Tabs>
            <AlertDialog open={archiving} onOpenChange={setArchiving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>스킬을 보관할까요?</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 붙인 곳에서 모두 떨어지고 새 버전도 업로드할 수 없어요. 이름은 다시 쓸 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                setProblem(null);
                                startTransition(async () =>
                                {
                                    const sent = await archiveSkillAction(id, true);

                                    if (sent.ok)
                                    {
                                        router.push(home);
                                    }
                                    else
                                    {
                                        setProblem(sent.error);
                                    }
                                });
                            }}
                        >
                            보관하기
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Frame>
    );
}

/** 스킬을 기다리는 동안의 화면. 같은 머리와 탭이 서고, 이름 · 만든 사람 줄과 탭 본문만 막대다 */
export function SkillScreenPending()
{
    return (
        <Frame
            pending
            name={<PendingText length={8} />}
            subtitle={<PendingText length={16} />}
            actions={<Button variant="ghost" size="icon" aria-label="더 보기" disabled><MoreHorizontal aria-hidden /></Button>}
        >
            <Tabs value="overview" className="pt-6">
                {TABS(true)}
                <TabsContent value="overview"><PendingSection blocks={2} /></TabsContent>
            </Tabs>
        </Frame>
    );
}
