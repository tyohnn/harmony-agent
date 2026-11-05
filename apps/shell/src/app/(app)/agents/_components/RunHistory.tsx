"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";

import { deploymentRuns, type DeploymentRunRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { triggerLabel, wallTime } from "./labels";

/**
 * 배포 카드의 「실행 기록」. 깨울 때마다 선 실행 한 줄: 무엇이 깨웠는지(일정 · 웹훅 · 수동 · 앱 이벤트 · 채널) · 언제 · 연 세션이나 실패의 까닭.
 *
 * ⚠ 펼쳐 둔 동안 10초마다 다시 읽는다. 일정이나 웹훅이 깨운 실행은 이 화면이 모르는 사이에 서기 때문이다.
 */
const REFRESH_MS = 10_000;

export function RunHistory({ deploymentId }: { readonly deploymentId: string })
{
    const [runs, setRuns] = useState<ReadonlyArray<DeploymentRunRow> | undefined | null>(null);

    useEffect(() =>
    {
        const load = (): void =>
        {
            void deploymentRuns(deploymentId).then(setRuns);
        };
        const timer = setInterval(load, REFRESH_MS);

        load();

        return () => clearInterval(timer);
    }, [deploymentId]);

    if (runs === null || runs === undefined)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{runs === null ? "실행 기록을 읽는 중이에요." : "실행 기록을 읽지 못했어요."}</p>;
    }

    return runs.length === 0
        ? <p className="rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 실행한 적이 없어요.</p>
        : (
            <ul aria-label="실행 기록" className="flex flex-col rounded-md bg-muted/40 py-1 text-[length:var(--ui-text-sm)]">
                {runs.map((run) => (
                    <li key={run.id} className="flex items-center gap-3 px-3 py-1.5">
                        <Badge variant="outline">{triggerLabel(run.trigger, run.source, run.eventId)}</Badge>
                        <span className="w-44 shrink-0 text-muted-foreground">{wallTime(run.startedAt)}</span>
                        {run.status === "failed"
                            ? <span className="min-w-0 flex-1 truncate text-destructive">{run.error?.message ?? "세션을 열지 못했어요."}</span>
                            : <span className="min-w-0 flex-1 truncate text-muted-foreground">{run.status === "started" ? "세션을 여는 중이에요." : ""}</span>}
                        {run.sessionId === undefined ? null : <Link href={paths.session(run.sessionId)} className="text-primary hover:underline">세션 열기</Link>}
                    </li>
                ))}
            </ul>
        );
}
