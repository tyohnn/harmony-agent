"use client";

import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ChevronRight } from "@os-playground/ui/icons";

import type { DeploymentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { nextRunAt, wallTime } from "./labels";
import { scheduleSummary } from "./scheduleCron";

/**
 * 에이전트 상세 › 배포 탭의 배포 한 줄. 이름 · 상태 · 고정 버전 · 트리거 · 예산과 다음 실행을 한눈에 보이고, 누르면 배포 상세로 간다.
 * 웹훅 · 앱 이벤트 · 컴퓨터 · 메모리 · 실행 기록은 상세에 있다(`/agents/deployments/[id]`).
 *
 * ⚠ 다음 실행은 그린 뒤에 셈한다. 렌더 중에 시각을 읽지 않는다.
 * ⚠ 「새 세션」은 줄 밖의 따로 선 버튼이다(고리 안에 고리를 두지 않는다). 보관한 배포에는 서지 않는다.
 */
export function DeploymentCard({ deployment }: { readonly deployment: DeploymentRow })
{
    const now = useNowOnce();
    const archived = deployment.status === "archived";
    const paused = deployment.status === "paused";
    const next = deployment.schedule === undefined || deployment.status !== "active" ? undefined : nextRunAt(deployment.schedule, now);

    return (
        <Card data-status={deployment.status} className="flex-row items-center gap-3 px-4 py-3">
            <Link href={paths.deployment(deployment.id)} className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{deployment.name}</span>
                    {paused ? <Badge variant="secondary">일시 중지됨</Badge> : null}
                    {archived ? <Badge variant="secondary">보관됨</Badge> : null}
                    <Badge variant="outline">{deployment.agentVersion === undefined ? "최신" : `v${deployment.agentVersion}`}</Badge>
                    <Badge variant="outline">{deployment.schedule === undefined ? "수동" : `일정 · ${scheduleSummary(deployment.schedule.expression)}`}</Badge>
                    {deployment.budgetUsd === undefined ? null : <Badge variant="outline">{`예산 US$${deployment.budgetUsd}`}</Badge>}
                </span>
                {next === undefined ? null : <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">다음 실행 · {wallTime(next, deployment.schedule?.timezone)}</span>}
                <span className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{deployment.home}</span>
            </Link>
            {archived ? null : <Button variant="outline" size="sm" nativeButton={false} render={<Link href={paths.sessionsAs(deployment.id)} />}>새 세션</Button>}
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Card>
    );
}
