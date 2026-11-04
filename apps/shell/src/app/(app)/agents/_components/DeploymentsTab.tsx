"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ArrowRight, Plus } from "@os-playground/ui/icons";

import { agentSessions, instanceMemory, runDeployment, type AgentDetail, type AgentSession, type MemoryView } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { since } from "./labels";

/**
 * 상세 › 배포 · 세션 탭.
 *
 * ⚠ **배포는 코드 안의 인스턴스(고용)다.** Console 의 배포처럼 에이전트와 고정 버전 · 초기 메시지 · 예산 · 트리거를 갖고, 우리 것인
 *    홈 폴더와 메모리 저장소를 더 갖는다(사람의 요청으로 화면의 말은 「배포」).
 * ⚠ 「지금 실행」은 초기 메시지로 세션을 열고 그 세션으로 간다. 초기 메시지가 없는 배포는 「새 세션」으로 말을 직접 적는다.
 */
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

export function DeploymentsTab({ detail }: { readonly detail: AgentDetail })
{
    const router = useRouter();
    const [memoryOf, setMemoryOf] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    return (
        <div className="flex flex-col gap-4 py-6">
            <div className="flex items-center gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">배포마다 자기 홈 폴더와 메모리를 가져요. 같은 에이전트를 둘 배포하면 기억이 따로 쌓여요.</p>
                <Button className="ml-auto" render={<Link href={paths.deploy(detail.agent.id)} />}><Plus data-icon="inline-start" aria-hidden />배포 만들기</Button>
            </div>
            {error === null ? null : <p role="alert" className="text-destructive">{error}</p>}
            {detail.instances.length === 0
                ? <EmptyState title="아직 배포가 없어요" description="배포를 만들면 이 에이전트를 정해 둔 버전 · 초기 메시지 · 예산으로 실행할 수 있어요." />
                : (
                    <ul aria-label="배포" className="flex flex-col gap-3">
                        {detail.instances.map((deployment) => (
                            <li key={deployment.id}>
                                <Card className="gap-3 px-4 py-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-medium">{deployment.name}</span>
                                        <Badge variant="outline">{deployment.agentVersion === undefined ? "최신" : `v${deployment.agentVersion}`}</Badge>
                                        <Badge variant="outline">{deployment.schedule === undefined ? "수동" : `일정 · ${deployment.schedule.expression}`}</Badge>
                                        {deployment.budgetUsd === undefined ? null : <Badge variant="outline">{`예산 US$${deployment.budgetUsd}`}</Badge>}
                                        <div className="ml-auto flex gap-1">
                                            <Button variant="ghost" size="sm" onClick={() => setMemoryOf((current) => (current === deployment.id ? null : deployment.id))}>메모리</Button>
                                            <Button variant="ghost" size="sm" render={<Link href={paths.sessionsAs(deployment.id)} />}>새 세션</Button>
                                            <Button
                                                size="sm"
                                                disabled={deployment.initialMessage === undefined}
                                                title={deployment.initialMessage === undefined ? "초기 메시지가 있어야 지금 실행할 수 있어요" : undefined}
                                                onClick={() => void runDeployment(deployment.id).then((started) => (started === undefined ? setError("실행하지 못했어요.") : router.push(paths.session(started.id))))}
                                            >
                                                <ArrowRight data-icon="inline-start" aria-hidden />지금 실행
                                            </Button>
                                        </div>
                                    </div>
                                    {deployment.initialMessage === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">초기 메시지 · {deployment.initialMessage}</p>}
                                    <p className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{deployment.home}</p>
                                    {memoryOf === deployment.id ? <Memory deploymentId={deployment.id} /> : null}
                                </Card>
                            </li>
                        ))}
                    </ul>
                )}
        </div>
    );
}

export function SessionsTab({ agentId }: { readonly agentId: string })
{
    const [sessions, setSessions] = useState<ReadonlyArray<AgentSession> | null>(null);
    const [now, setNow] = useState(0);

    useEffect(() =>
    {
        setNow(Date.now());
        void agentSessions(agentId).then(setSessions);
    }, [agentId]);

    if (sessions === null)
    {
        return null;
    }

    return sessions.length === 0
        ? <EmptyState className="py-12" title="아직 세션이 없어요" description="배포에서 「지금 실행」이나 「새 세션」으로 열면 여기에 쌓여요." />
        : (
            <ul aria-label="세션" className="flex flex-col py-4">
                {sessions.map((session) => (
                    <li key={session.id}>
                        <Link href={paths.session(session.id)} className="flex items-center gap-3 rounded-md px-3 py-2 hover:bg-muted/50">
                            <span className="min-w-0 flex-1 truncate">{session.title}</span>
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{session.instanceName}{session.agentVersion === undefined ? "" : ` · v${session.agentVersion}`}</span>
                            <span className="w-24 text-right text-[length:var(--ui-text-sm)] text-muted-foreground">{since(session.updatedAt, now)}</span>
                        </Link>
                    </li>
                ))}
            </ul>
        );
}
