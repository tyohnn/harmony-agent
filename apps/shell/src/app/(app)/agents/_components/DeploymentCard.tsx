"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ArrowRight } from "@os-playground/ui/icons";

import { instanceMemory, runDeployment, type DeploymentRow, type MemoryView } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

/**
 * 배포 탭의 배포 하나. 이름과 고정 버전 · 트리거 · 예산, 「메모리」 · 「새 세션」 · 「지금 실행」, 초기 메시지와 홈 폴더, 펼친 메모리.
 *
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

export function DeploymentCard({ deployment, onError }: { readonly deployment: DeploymentRow; readonly onError: (message: string) => void })
{
    const router = useRouter();
    const [memoryOf, setMemoryOf] = useState<string | null>(null);

    return (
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
                        onClick={() => void runDeployment(deployment.id).then((started) => (started === undefined ? onError("실행하지 못했어요.") : router.push(paths.session(started.id))))}
                    >
                        <ArrowRight data-icon="inline-start" aria-hidden />지금 실행
                    </Button>
                </div>
            </div>
            {deployment.initialMessage === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">초기 메시지 · {deployment.initialMessage}</p>}
            <p className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{deployment.home}</p>
            {memoryOf === deployment.id ? <Memory deploymentId={deployment.id} /> : null}
        </Card>
    );
}
