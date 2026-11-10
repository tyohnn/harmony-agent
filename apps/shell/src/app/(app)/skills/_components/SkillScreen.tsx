"use client";

import { use, useCallback, useEffect, useState, type ReactNode } from "react";
import { Schema } from "effect";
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
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { MoreHorizontal, Sparkles } from "@os-playground/ui/icons";

import { PendingSection } from "@/components/screen/Pending";
import { archiveSkill, skillDetail, type SkillDetail } from "@/lib/attachApi";
import { paths } from "@/lib/paths";
import { read, send } from "@/lib/request";
import { SkillListingRow } from "@/lib/store";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../agents/_components/labels";
import { SkillContentTab } from "./SkillContentTab";
import { SkillPublishDialog } from "./SkillPublishDialog";
import { SkillOverviewTab } from "./SkillOverviewTab";
import { SkillVersionsTab } from "./SkillVersionsTab";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 스킬 하나(2026-11-08). 머리(아이콘 · 이름 · 회색 「만든 사람 · vN · 고친 때」 · 오른쪽 `···`)와 밑줄 탭 셋: 개요 · 내용 · 버전.
 *
 * ⚠ 개요는 설명과 작은 판, 내용은 버전을 골라 파일을 보는 곳, 버전은 새 버전 올리기와 승인 · 제안 · 거절이 서는 곳이다.
 * ⚠ 보관하면 붙인 곳에서 모두 떨어지고 새 판도 받지 않는다. 이름은 다시 쓸 수 없다. 보관은 `···` 메뉴에 있다.
 * ⚠ 「고친 때」는 가장 새 버전을 올린 때다.
 */
function Frame({ name, subtitle, actions, children, pending = false }: { readonly name: ReactNode; readonly subtitle: ReactNode; readonly actions: ReactNode; readonly children: ReactNode; readonly pending?: boolean })
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy={pending || undefined}>
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <nav aria-label="이동 경로" className="flex min-w-0 items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Link href={paths.skills()} className="shrink-0 text-muted-foreground hover:text-foreground">스킬</Link>
                    <span className="text-muted-foreground">/</span>
                    <span className="truncate">{name}</span>
                </nav>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col px-6 pt-4 pb-8">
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

export function SkillScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const now = useNowOnce();
    const [detail, setDetail] = useState<SkillDetail | undefined | null>(null);
    const [tab, setTab] = useState("overview");
    const [problem, setProblem] = useState<string | null>(null);
    const [archiving, setArchiving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [listing, setListing] = useState<SkillListingRow | undefined>(undefined);

    const load = useCallback((): void =>
    {
        void skillDetail(id).then((sent) => setDetail(sent.ok ? sent.value : sent.status === 404 ? undefined : null));
    }, [id]);

    const loadListing = useCallback((): void =>
    {
        void read(Schema.Array(SkillListingRow), paths.skillListingsApi()).then((rows) => setListing(rows?.find((each) => each.sourceSkillId === id && (each.status === "submitted" || each.status === "published"))));
    }, [id]);

    useEffect(load, [load]);
    useEffect(loadListing, [loadListing]);

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="스킬이 없어요" description="지워졌거나 볼 수 없는 스킬이에요." action={<Button nativeButton={false} render={<Link href={paths.skills()} />}>조직 스킬 보기</Button>} />;
    }

    if (detail === null)
    {
        return <SkillScreenPending />;
    }

    const latest = detail.versions.at(-1);
    const subtitle = [detail.createdBy, detail.current === undefined ? undefined : `v${detail.current}`, latest === undefined ? undefined : since(latest.authoredAt, now)].filter((part) => part !== undefined && part !== "").join(" · ");

    return (
        <Frame
            name={detail.name}
            subtitle={subtitle}
            actions={detail.archived
                ? <Badge variant="secondary">보관됨</Badge>
                : (
                    <>
                        {listing === undefined ? null : <Badge variant="secondary">{listing.status === "submitted" ? "스토어 심사 중" : "스토어에 게시됨"}</Badge>}
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                {listing === undefined
                                    ? <DropdownMenuItem onClick={() => setPublishing(true)}>스토어에 올리기</DropdownMenuItem>
                                    : <DropdownMenuItem onClick={() => void send(Schema.Unknown, paths.skillListingApi(listing.id), { method: "DELETE" }).then(loadListing)}>스토어에서 거두기</DropdownMenuItem>}
                                <DropdownMenuItem onClick={() => setArchiving(true)}>보관하기</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
        >
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            <SkillPublishDialog skillId={id} open={publishing} onOpenChange={setPublishing} onSent={loadListing} />
            <Tabs value={tab} onValueChange={(next) => setTab(String(next))} className="pt-6">
                {TABS(false)}
                <TabsContent value="overview"><SkillOverviewTab detail={detail} onVersions={() => setTab("versions")} /></TabsContent>
                <TabsContent value="content"><SkillContentTab detail={detail} /></TabsContent>
                <TabsContent value="versions"><SkillVersionsTab detail={detail} onChanged={load} /></TabsContent>
            </Tabs>
            <AlertDialog open={archiving} onOpenChange={setArchiving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>스킬을 보관할까요?</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 붙인 곳에서 모두 떨어지고 새 버전도 올릴 수 없어요. 이름은 다시 쓸 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                setProblem(null);
                                void archiveSkill(id).then((sent) =>
                                {
                                    if (sent.ok)
                                    {
                                        router.push(paths.skills());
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
