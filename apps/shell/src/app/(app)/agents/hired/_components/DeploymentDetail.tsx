"use client";

import { startTransition, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { StatusBadge } from "@os-playground/blocks/status-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { toast } from "@os-playground/ui/components/toast";
import { MoreHorizontal, ArrowRight, Rocket } from "@os-playground/ui/icons";

import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { displayId } from "@/components/list/filters";
import { PendingSection } from "@/components/screen/Pending";
import { useUrlParams } from "@/components/screen/useUrlParams";
import type { MemoryView } from "@/lib/agentsApi";
import { useRefresh } from "@/components/channel/useRefresh";
import type { DeploymentDetail as Detail } from "@/lib/deploymentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { updateHiredAction } from "../../../_lib/agentListingActions";
import { runDeploymentAction, setDeploymentStatusAction } from "../../../_lib/deploymentActions";
import { STATUS } from "../../_components/deploymentStatus";
import { since } from "../../_components/labels";

import type { ComputerView, EnvironmentRow } from "@/lib/environmentsApi";

import { DeploymentConfigTab } from "./DeploymentConfigTab";
import { DeploymentToolsTab } from "./DeploymentToolsTab";

import type { DeploymentTabView } from "../../_lib/loadTabs";

/**
 * 고용한 에이전트 상세(`/agents/hired/[id]`). Console 의 배포 상세를 따른다: 이동 줄(고용한 에이전트 / 이름), 머리(이름 · 상태 · 번호 · 만든 날), 「지금 실행」과 「…」,
 * 탭(구성 · 도구 권한). 「도구 권한」(2026-11-18)은 기본 제공 도구와 에이전트 정의의 앱 도구마다 이 고용한 에이전트의 기본값을 정한다(`DeploymentToolsTab`).
 *
 * ⚠ 「지금 실행」은 초기 메시지로 세션을 열고 그 세션으로 옮겨 간다. 실행 기록 탭은 걷었다(2026-11-19). 실행은 세션으로 보인다.
 *    초기 메시지가 없으면 막혀 있다.
 * ⚠ 공유받아 고용한 에이전트(2026-11-23)는 공유한 사람이 새 버전을 공유하면 머리에 「새 버전」 배지와 「업데이트」가 선다. 누르기 전까지는 고용한 버전으로 돈다.
 * ⚠ 일시 중지는 스케줄러와 웹훅만 막고 「지금 실행」은 그대로 둔다. 보관은 되돌릴 수 없어 확인 창을 거친다. 보관하면 「보관됨」 배지가 붙고 단추가 사라지며
 *    구성은 읽기 요약으로 선다.
 */
const ICON = <Rocket className="size-6 text-muted-foreground" aria-hidden />;

export function DeploymentDetailPending()
{
    return (
        <DetailFramePending crumbs={[{ label: "에이전트", href: paths.agents() }]} icon={ICON} actions={<Button disabled><ArrowRight data-icon="inline-start" aria-hidden />지금 실행</Button>}>
            <Tabs value="config" className="pt-6">
                <TabsList variant="line">
                    <TabsTrigger value="config" disabled>구성</TabsTrigger>
                    <TabsTrigger value="tools" disabled>도구 권한</TabsTrigger>
                </TabsList>
                <TabsContent value="config"><PendingSection /></TabsContent>
            </Tabs>
        </DetailFramePending>
    );
}

const createdOn = (iso: string): string => `${new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric" }).format(new Date(iso))}에 만들었어요`;

/**
 * ⚠ 고용한 에이전트의 상세는 서버가 읽어 넘긴다(`detail` · `computer` · `environments` · `memory`, `agents/_lib/loadAgents.ts`). 일시 중지 · 보관은
 *    Server Action 이고 끝나면 서버가 다시 그린다. 탭은 주소(`?tab=`)에 두고 도구 권한은 그 탭을 연 주소에서 서버가 읽는다(`_lib/loadTabs.ts`).
 */
export function DeploymentDetail({ id, detail, computer, environments, memory, tabView }: {
    readonly id: string;
    readonly detail: Detail | undefined;
    readonly computer: ComputerView | undefined;
    readonly environments: ReadonlyArray<EnvironmentRow>;
    readonly memory: MemoryView | undefined;
    readonly tabView: DeploymentTabView;
})
{
    // ⚠ 탭은 주소에 둔다. 누른 탭은 곧바로 서고(`useOptimistic`), 도구 권한은 서버가 읽어 오는 동안 기다리는 얼굴로 선다
    const [tab, setTab] = useOptimistic<string>(tabView.tab);
    const setParams = useUrlParams();
    const chooseTab = (next: string): void => startTransition(() =>
    {
        setTab(next);
        setParams({ tab: next === "config" ? undefined : next });
    });
    const [archiving, setArchiving] = useState(false);
    const [running, startRun] = useTransition();
    const [changing, startChange] = useTransition();
    const now = useNowOnce();
    const load = useRefresh();
    const router = useRouter();

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="고용한 에이전트가 없어요" description="삭제됐거나 볼 수 없는 고용한 에이전트예요." action={<Button nativeButton={false} render={<Link href={paths.agents()} />}>에이전트 보기</Button>} />;
    }

    const { deployment } = detail;
    const archived = deployment.status === "archived";
    const paused = deployment.status === "paused";
    const runnable = deployment.initialMessage !== undefined;

    const run = (): void =>
        startRun(async () =>
        {
            const started = await runDeploymentAction(id);

            if (!started.ok)
            {
                toast.add({ title: "실행하지 못했어요", description: started.error, type: "error" });

                return;
            }

            toast.add({ title: "실행을 시작했어요", type: "success" });
            router.push(paths.session(started.value.id));
        });

    const update = (): void =>
        startChange(async () =>
        {
            const updated = await updateHiredAction(id);

            if (updated.ok)
            {
                toast.add({ title: "새 버전으로 업데이트했어요", type: "success" });
            }
            else
            {
                toast.add({ title: "업데이트하지 못했어요", description: updated.error, type: "error" });
            }
        });

    const change = (action: "pause" | "unpause" | "archive", done: string): void =>
        startChange(async () =>
        {
            const changed = await setDeploymentStatusAction(id, action);

            if (changed.ok)
            {
                toast.add({ title: done, type: "success" });
            }
            else
            {
                toast.add({ title: "바꾸지 못했어요", description: changed.error, type: "error" });
            }
        });

    return (
        <DetailFrame
            crumbs={[{ label: "에이전트", href: paths.agents() }, { label: deployment.name }]}
            icon={ICON}
            title={<>{deployment.name}<StatusBadge tone={STATUS[deployment.status].tone} label={STATUS[deployment.status].label} />{detail.listing?.newer === undefined ? null : <Badge>새 버전</Badge>}</>}
            description={createdOn(deployment.hiredAt)}
            id={displayId("depl", deployment.id)}
            updated={since(deployment.statusChangedAt ?? deployment.hiredAt, now)}
            actions={
                archived
                    ? null
                    : (
                        <>
                            {detail.listing?.newer === undefined ? null : <Button variant="secondary" disabled={changing} onClick={update}>업데이트</Button>}
                            <Button disabled={!runnable || running} title={runnable ? undefined : "초기 메시지가 있어야 지금 실행할 수 있어요"} onClick={run}><ArrowRight data-icon="inline-start" aria-hidden />지금 실행</Button>
                            <DropdownMenu>
                                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="고용한 에이전트 더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem disabled={changing} onClick={() => change(paused ? "unpause" : "pause", paused ? "고용한 에이전트를 다시 시작했어요" : "고용한 에이전트를 일시 중지했어요")}>{paused ? "다시 시작" : "일시 중지"}</DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem variant="destructive" onClick={() => setArchiving(true)}>보관</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </>
                    )
            }
        >
            <Tabs value={tab} onValueChange={(next) => chooseTab(String(next))} className="pt-6">
                <TabsList variant="line">
                    <TabsTrigger value="config">구성</TabsTrigger>
                    <TabsTrigger value="tools">도구 권한</TabsTrigger>
                </TabsList>
                <TabsContent value="config"><DeploymentConfigTab detail={detail} computer={computer} environments={environments} memory={memory} onChange={load} /></TabsContent>
                <TabsContent value="tools">{tabView.tab === "tools" ? <DeploymentToolsTab deploymentId={id} view={tabView.tools} /> : <PendingSection blocks={3} />}</TabsContent>
            </Tabs>

            <AlertDialog open={archiving} onOpenChange={setArchiving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>고용한 에이전트를 보관할까요?</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 다시 시작할 수 없고 트리거로도 실행하지 않아요. 연 세션은 남아요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => change("archive", "고용한 에이전트를 보관했어요")}>보관</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </DetailFrame>
    );
}
