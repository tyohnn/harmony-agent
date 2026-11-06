"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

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
import { Card } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ArrowRight, History, MoreHorizontal, Webhook, Zap } from "@os-playground/ui/icons";

import { AttachedPanel } from "@/components/apps/AttachedPanel";
import { instanceMemory, runDeployment, setDeploymentStatus, type DeploymentRow, type MemoryView } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNow } from "@/components/panels/useNow";

import { AppEventsPanel } from "./AppEventsPanel";
import { DeploymentComputer } from "./DeploymentComputer";
import { nextRunAt, wallTime } from "./labels";
import { RunHistory } from "./RunHistory";
import { WebhookPanel } from "./WebhookPanel";

/**
 * 배포 탭의 배포 하나. Console 의 배포처럼 이름 · 상태 · 고정 버전 · 트리거 · 예산과 다음 실행, 환경과 컴퓨터(`DeploymentComputer`)를 보이고, 「메모리」 · 「웹훅」 ·
 * 「앱 이벤트」 · 「실행 기록」 · 「앱 · 스킬」(이 배포에 붙인 앱과 독립 스킬, 조직 소유자가 붙인다)을 펼치며, 「새 세션」 · 「일시 중지」(다시 시작) · 「지금 실행」 · 「보관」을 둔다.
 *
 * ⚠ 「지금 실행」은 초기 메시지로 세션을 열고 그 세션으로 간다. 초기 메시지가 없는 배포는 「새 세션」으로 말을 직접 적는다.
 * ⚠ 일시 중지는 일정과 웹훅만 막고 「지금 실행」은 그대로 둔다(Managed Agents 와 같다). 보관은 되돌릴 수 없어 확인 창을 띄운다.
 * ⚠ 다음 실행은 그린 뒤에 셈한다. 렌더 중에 시각을 읽지 않는다.
 */
type Panel = "memory" | "attached" | "webhook" | "events" | "runs";

function Memory({ deploymentId }: { readonly deploymentId: string })
{
    const [view, setView] = useState<MemoryView | undefined | null>(null);

    useEffect(() =>
    {
        void instanceMemory(deploymentId).then(setView);
    }, [deploymentId]);

    if (view === null || view === undefined)
    {
        return <p className="text-muted-foreground">{view === null ? "메모리를 읽는 중이에요." : "메모리를 읽지 못했어요."}</p>;
    }

    return (
        <div data-slot="memory" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
            <p className="text-muted-foreground">메모리 저장소 「{view.store.name}」 · 홈의 <code className="font-mono">.memory/{view.store.name}/</code></p>
            <Link href={paths.driveSpace({ kind: "agent", instanceId: deploymentId })} className="self-start text-primary underline-offset-4 hover:underline">드라이브에서 보기</Link>
            {view.memories.length === 0
                ? <p className="text-muted-foreground">아직 적은 기억이 없어요. 세션에서 그 폴더에 적은 파일이 여기에 쌓여요.</p>
                : view.memories.map((memory) => (
                    <div key={memory.path} className="flex flex-col gap-1">
                        <span className="font-mono">{memory.path}</span>
                        <pre className="whitespace-pre-wrap rounded bg-background px-2 py-1 font-mono text-[length:var(--ui-text-xs)]">{memory.content}</pre>
                    </div>
                ))}
        </div>
    );
}

export function DeploymentCard({ deployment, onChange, onError }: { readonly deployment: DeploymentRow; readonly onChange: () => void; readonly onError: (message: string) => void })
{
    const router = useRouter();
    const [panel, setPanel] = useState<Panel | null>(null);
    const [archiving, setArchiving] = useState(false);
    const now = useNow(60_000, false) ?? 0;
    const archived = deployment.status === "archived";
    const paused = deployment.status === "paused";
    const next = deployment.schedule === undefined || deployment.status !== "active" ? undefined : nextRunAt(deployment.schedule, now);

    useEffect(() =>
    {
    }, [deployment.status]);

    const toggle = (chosen: Panel): void => setPanel((current) => (current === chosen ? null : chosen));
    const change = (action: "pause" | "unpause" | "archive"): void =>
        void setDeploymentStatus(deployment.id, action).then((changed) => (changed.ok ? onChange() : onError(changed.error)));

    return (
        <Card data-status={deployment.status} className="gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{deployment.name}</span>
                {paused ? <Badge variant="secondary">일시 중지됨</Badge> : null}
                {archived ? <Badge variant="secondary">보관됨</Badge> : null}
                <Badge variant="outline">{deployment.agentVersion === undefined ? "최신" : `v${deployment.agentVersion}`}</Badge>
                <Badge variant="outline">{deployment.schedule === undefined ? "수동" : `일정 · ${deployment.schedule.expression} · ${deployment.schedule.timezone}`}</Badge>
                {deployment.budgetUsd === undefined ? null : <Badge variant="outline">{`예산 US$${deployment.budgetUsd}`}</Badge>}
                <div className="ml-auto flex flex-wrap gap-1">
                    <Button variant="ghost" size="sm" aria-pressed={panel === "memory"} onClick={() => toggle("memory")}>메모리</Button>
                    <Button variant="ghost" size="sm" aria-pressed={panel === "attached"} onClick={() => toggle("attached")}>앱 · 스킬</Button>
                    <Button variant="ghost" size="sm" aria-pressed={panel === "webhook"} onClick={() => toggle("webhook")}><Webhook data-icon="inline-start" aria-hidden />웹훅</Button>
                    <Button variant="ghost" size="sm" aria-pressed={panel === "events"} onClick={() => toggle("events")}><Zap data-icon="inline-start" aria-hidden />앱 이벤트</Button>
                    <Button variant="ghost" size="sm" aria-pressed={panel === "runs"} onClick={() => toggle("runs")}><History data-icon="inline-start" aria-hidden />실행 기록</Button>
                    <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.sessionsAs(deployment.id)} />}>새 세션</Button>
                    {archived ? null : <Button variant="outline" size="sm" onClick={() => change(paused ? "unpause" : "pause")}>{paused ? "다시 시작" : "일시 중지"}</Button>}
                    <Button
                        size="sm"
                        disabled={deployment.initialMessage === undefined || archived}
                        title={deployment.initialMessage === undefined ? "초기 메시지가 있어야 지금 실행할 수 있어요" : undefined}
                        onClick={() => void runDeployment(deployment.id).then((started) => (started === undefined ? onError("실행하지 못했어요.") : router.push(paths.session(started.id))))}
                    >
                        <ArrowRight data-icon="inline-start" aria-hidden />지금 실행
                    </Button>
                    {archived
                        ? null
                        : (
                            <DropdownMenu>
                                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="배포 더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => setArchiving(true)}>보관</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                </div>
            </div>
            {next === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">다음 실행 · {wallTime(next, deployment.schedule?.timezone)}</p>}
            {deployment.pausedReason?.type === "error" ? <p className="text-[length:var(--ui-text-sm)] text-destructive">{deployment.pausedReason.error.message}</p> : null}
            {deployment.initialMessage === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">초기 메시지 · {deployment.initialMessage}</p>}
            <p className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{deployment.home}</p>
            <DeploymentComputer deployment={deployment} onChange={onChange} />
            {panel === "memory" ? <Memory deploymentId={deployment.id} /> : null}
            {panel === "attached" ? <AttachedPanel target={{ kind: "agent", instanceId: deployment.id }} subject="이 배포" /> : null}
            {panel === "webhook" ? <WebhookPanel deployment={deployment} onChange={onChange} /> : null}
            {panel === "events" ? <AppEventsPanel deployment={deployment} /> : null}
            {panel === "runs" ? <RunHistory deploymentId={deployment.id} /> : null}
            <AlertDialog open={archiving} onOpenChange={setArchiving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>배포를 보관할까요?</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 다시 시작할 수 없어요. 일정 · 웹훅 · 지금 실행 어느 것으로도 깨우지 않아요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => change("archive")}>보관하기</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
