"use client";

import { startTransition, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { toast } from "@os-playground/ui/components/toast";
import { Bot, MoreHorizontal, Send } from "@os-playground/ui/icons";

import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { useRefresh } from "@/components/channel/useRefresh";
import { createAgentAction, saveAgentAction } from "@/app/(app)/_lib/agentActions";
import { shareAgentAction, withdrawShareAction } from "@/app/(app)/_lib/agentListingActions";
import { withdrawFromMarketAction } from "@/app/(app)/_lib/agentMarketActions";
import { marketBadge, marketMenu, rejectionNote, withdrawToast, type MarketAction } from "@/lib/agentMarket";
import { shareMenu, shareToast, type ShareAction } from "@/lib/agentShare";
import type { AgentDetail, AgentRow } from "@/lib/agentsApi";
import type { AppCatalogRow } from "@/lib/appCatalog";
import { paths } from "@/lib/paths";
import { PendingSection } from "@/components/screen/Pending";
import { useUrlParams } from "@/components/screen/useUrlParams";
import { useNowOnce } from "@/lib/useNow";

import { archiveAgents, archiveCopy } from "./agentArchive";
import { ConfigTab } from "./ConfigTab";
import { AgentObservability } from "./AgentObservability";
import { AgentSessionsTab } from "./AgentSessionsTab";
import { DeploymentsTab } from "./DeploymentsTab";
import { MarketPublishDialog } from "./MarketPublishDialog";
import { since } from "./labels";

import type { AgentTabView } from "../_lib/loadTabs";

/**
 * 에이전트 상세. Console 을 따른다: 이동 줄(에이전트 / 이름), 머리(이름 · 설명 · 번호 · 마지막 업데이트 · 만든 사람),
 * 「세션 시작」과 「…」, 그리고 탭(구성 · 세션 · 고용한 에이전트 · 관찰 가능성).
 *
 * ⚠ 「세션 시작」은 고용한 에이전트를 선택해 그 고용한 에이전트의 새 세션을 연다. 고용한 에이전트가 없으면 고용한 에이전트 탭으로 보낸다(세션은 고용한 에이전트의 홈과 메모리에서 실행된다).
 * ⚠ 「…」의 「보관」은 확인을 거쳐 에이전트를 보관한다. 보관한 에이전트는 제목 옆에 「보관됨」이 붙고, 칸이 꺼지며, 「세션 시작」이 사라진다.
 * ⚠ 「…」의 「조직에 공유하기」 · 「새 버전 공유하기」 · 「공유 끝내기」(2026-11-23, `lib/agentShare.ts` 의 `shareMenu`)는 지금 버전을 같은 조직에 공유하고 거둔다. 공유 중이면 제목 옆에
 *    「조직에 공유 중 · v{버전}」이 선다. 원본을 고쳐도 공유한 버전은 바뀌지 않고, 「새 버전 공유」를 눌러야 새 버전이 선다.
 * ⚠ 「…」의 「마켓플레이스에 게시하기」 · 「새 버전을 …」 · 「마켓플레이스에서 내리기」(2026-11-23, `lib/agentMarket.ts` 의 `marketMenu`)는 분류를 고르는 창을 거쳐
 *    지금 버전을 마켓에 올리고 내린다. 심사 상태는 제목 옆의 배지 하나(`marketBadge`)로 보이고, 거절됐으면 「거절 사유: …」가 머리 밑에 따로 선다(설명은 그대로).
 * ⚠ 저장 · 복제 · 보관 · 공유의 결과는 토스트로 알린다.
 * ⚠ 세션 탭은 기간 · 버전 · 고용한 에이전트 · 상태로 거르고(`AgentSessionsTab`), 관찰 가능성 탭은 세션 DB 에서 접은 수치를 보인다(`AgentObservability`).
 */
/** 에이전트가 오기 전의 상세. 같은 프레임에 탭은 그대로, 제목 · 번호와 구성의 자리만 막대로 선다 */
export function AgentDetailPending()
{
    return (
        <DetailFramePending
            crumbs={[{ label: "에이전트", href: paths.agents() }]}
            icon={<Bot className="size-6 text-muted-foreground" aria-hidden />}
            actions={<Button variant="outline" disabled><Send data-icon="inline-start" aria-hidden />세션 시작</Button>}
        >
            <Tabs value="config" className="pt-6">
                <TabsList variant="line">
                    <TabsTrigger value="config" disabled>구성</TabsTrigger>
                    <TabsTrigger value="sessions" disabled>세션</TabsTrigger>
                    <TabsTrigger value="deployments" disabled>고용한 에이전트</TabsTrigger>
                    <TabsTrigger value="observability" disabled>관찰 가능성</TabsTrigger>
                </TabsList>
                <TabsContent value="config"><PendingSection /></TabsContent>
            </Tabs>
        </DetailFramePending>
    );
}

/**
 * ⚠ 에이전트의 상세와 구성 탭이 쓰는 목록(`agents` · `apps`)은 서버가 읽어 넘긴다(`_lib/loadAgents.ts`). 세션 · 관찰 가능성은 그 탭을 연 주소에서 읽는다(`_lib/loadTabs.ts`). 고치기 · 보관은 Server Action 이고
 *    액션이 끝나면 서버가 다시 그린다(`(app)/_lib/agentActions.ts`).
 */
export function AgentDetailScreen({ id, detail, agents, apps, tabView }: {
    readonly id: string;
    readonly detail: AgentDetail | undefined;
    /** 멀티에이전트 칸이 선택하는 조직의 에이전트 */
    readonly agents: ReadonlyArray<AgentRow>;
    /** 도구 칸의 MCP 서버 줄이 보이는 조직의 한계 */
    readonly apps: ReadonlyArray<AppCatalogRow>;
    /** 주소의 탭(`?tab=`)과 그 탭의 값(`_lib/loadTabs.ts`) */
    readonly tabView: AgentTabView;
})
{
    const router = useRouter();
    // ⚠ 탭은 주소에 둔다. 누른 탭은 곧바로 서고(`useOptimistic`), 그 탭의 값은 서버가 읽어 오는 동안 기다리는 얼굴로 선다
    const [tab, setTab] = useOptimistic<string>(tabView.tab);
    const setParams = useUrlParams();
    const chooseTab = (next: string): void => startTransition(() =>
    {
        setTab(next);
        setParams({ tab: next === "config" ? undefined : next, days: undefined });
    });
    const [confirmArchive, setConfirmArchive] = useState(false);
    const [, startArchive] = useTransition();
    const [sharePending, startShare] = useTransition();
    const [publishing, setPublishing] = useState<Exclude<MarketAction, "withdraw"> | null>(null);
    const now = useNowOnce();
    const load = useRefresh();

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="에이전트가 없어요" description="삭제됐거나 볼 수 없는 에이전트예요." action={<Button nativeButton={false} render={<Link href={paths.agents()} />}>에이전트 목록</Button>} />;
    }

    const { agent, listing, market } = detail;
    const archived = agent.archived === true;
    const shares = shareMenu(agent, listing);
    const sharing = listing?.status === "published";
    const markets = marketMenu(agent, market);
    const badge = marketBadge(market);
    const rejected = rejectionNote(market);

    const share = (action: ShareAction): void =>
        startShare(async () =>
        {
            const done = action === "withdraw" && listing !== undefined ? await withdrawShareAction(listing.id) : await shareAgentAction(agent.id);

            toast.add(done.ok ? { title: shareToast(action).done, type: "success" } : { title: shareToast(action).failed, description: done.error, type: "error" });
        });

    const onMarket = (action: MarketAction): void =>
    {
        if (action !== "withdraw")
        {
            setPublishing(action);

            return;
        }

        startShare(async () =>
        {
            const done = market === undefined ? undefined : await withdrawFromMarketAction(market.id);

            toast.add(done?.ok === true ? { title: withdrawToast.done, type: "success" } : { title: withdrawToast.failed, ...(done === undefined || done.ok ? {} : { description: done.error }), type: "error" });
        });
    };

    return (
        <DetailFrame
            crumbs={[{ label: "에이전트", href: paths.agents() }, { label: agent.config.name }]}
            icon={<Bot className="size-6 text-muted-foreground" aria-hidden />}
            title={<>{agent.config.name}{archived ? <Badge variant="outline">보관됨</Badge> : null}{sharing ? <Badge variant="secondary">조직에 공유 중 · v{listing.version}</Badge> : null}{badge === undefined ? null : <Badge variant={badge.tone}>{badge.label}</Badge>}</>}
            {...(agent.config.description === undefined ? {} : { description: agent.config.description })}
            id={`agent_${agent.id.replace(/-/g, "").slice(0, 24)}`}
            updated={since(agent.updatedAt, now)}
            actions={
                <>
                    {archived ? null : <Button variant="outline" nativeButton={false} render={<Link href={paths.deploy(agent.id)} />}><Send data-icon="inline-start" aria-hidden />고용하기</Button>}
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(JSON.stringify(agent.config, null, 2)).catch(() => undefined)}>원본 복사</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void createAgentAction({ ...agent.config, name: `${agent.config.name} 사본` }).then((created) => (created.ok ? router.push(paths.agent(created.value.id)) : toast.add({ title: "복제하지 못했어요", description: created.error, type: "error" })))}>복제</DropdownMenuItem>
                            {shares.length === 0 ? null : <DropdownMenuSeparator />}
                            {shares.map((item) => <DropdownMenuItem key={item.action} disabled={sharePending} onClick={() => share(item.action)}>{item.label}</DropdownMenuItem>)}
                            {markets.length === 0 ? null : <DropdownMenuSeparator />}
                            {markets.map((item) => <DropdownMenuItem key={item.action} disabled={sharePending} onClick={() => onMarket(item.action)}>{item.label}</DropdownMenuItem>)}
                            {archived ? null : <DropdownMenuSeparator />}
                            {archived ? null : <DropdownMenuItem variant="destructive" onClick={() => setConfirmArchive(true)}>보관</DropdownMenuItem>}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            }
        >
            {rejected === undefined ? null : <p role="note" className="pt-2 text-[length:var(--ui-text-sm)] text-destructive">{rejected}</p>}
            <Tabs value={tab} onValueChange={(next) => chooseTab(String(next))} className="pt-6">
                <TabsList variant="line">
                    <TabsTrigger value="config">구성</TabsTrigger>
                    <TabsTrigger value="sessions">세션</TabsTrigger>
                    <TabsTrigger value="deployments">고용한 에이전트</TabsTrigger>
                    <TabsTrigger value="observability">관찰 가능성</TabsTrigger>
                </TabsList>
                <TabsContent value="config">
                    <ConfigTab
                        key={agent.version}
                        detail={detail}
                        agents={agents}
                        apps={apps}
                        onSave={async (config) =>
                        {
                            const result = await saveAgentAction(id, config, agent.version);

                            if (result.kind === "saved")
                            {
                                toast.add({ title: result.version === agent.version ? "바뀐 것이 없어 버전을 그대로 뒀어요" : `새 버전으로 저장했어요 · v${result.version}`, type: result.version === agent.version ? "info" : "success" });
                            }
                            else if (result.kind === "conflict")
                            {
                                toast.add({ title: "그사이 다른 곳에서 고쳤어요", description: "새로 읽었으니 다시 고쳐 주세요.", type: "error" });
                            }
                            else
                            {
                                toast.add({ title: result.kind === "archived" ? "보관한 에이전트는 고칠 수 없어요" : "저장하지 못했어요", type: "error" });
                            }
                        }}
                    />
                </TabsContent>
                <TabsContent value="sessions"><AgentSessionsTab sessions={tabView.tab === "sessions" ? tabView.sessions : null} /></TabsContent>
                <TabsContent value="deployments"><DeploymentsTab detail={detail} onChange={load} /></TabsContent>
                <TabsContent value="observability">{tabView.tab === "observability" ? <AgentObservability detail={detail} days={tabView.days} all={tabView.stats} /> : <PendingSection />}</TabsContent>
            </Tabs>

            {publishing === null ? null : <MarketPublishDialog agentId={agent.id} action={publishing} initial={market?.categories ?? []} open onOpenChange={(open) => (open ? undefined : setPublishing(null))} />}

            <AlertDialog open={confirmArchive} onOpenChange={setConfirmArchive}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{archiveCopy([agent.config.name]).title}</AlertDialogTitle>
                        <AlertDialogDescription>{archiveCopy([agent.config.name]).description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        {/* ⚠ 오른쪽 단추는 닫는 단추가 아니라서 실행하면서 스스로 닫는다 */}
                        <AlertDialogAction variant="destructive" onClick={() => { setConfirmArchive(false); startArchive(async () => { await archiveAgents([agent.id]); }); }}>{archiveCopy([agent.config.name]).action}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </DetailFrame>
    );
}
