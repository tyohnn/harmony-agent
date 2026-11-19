"use client";

import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ChevronRight } from "@os-playground/ui/icons";

import type { DeploymentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

/**
 * 에이전트 상세 › 배포된 에이전트 탭의 배포된 에이전트 한 줄. 이름 · 상태 · 고정 버전 · 예산을 한눈에 보이고, 누르면 배포된 에이전트 상세로 간다.
 * 앱 이벤트 · 컴퓨터 · 메모리 · 실행 기록은 상세에 있다(`/agents/deployments/[id]`). 스케줄러와 웹훅은 프로젝트의 트리거다(2026-11-18).
 * ⚠ 「새 세션」은 줄 밖의 따로 선 단추다(고리 안에 고리를 두지 않는다). 보관한 배포된 에이전트에는 서지 않는다.
 */
export function DeploymentCard({ deployment }: { readonly deployment: DeploymentRow })
{
    const archived = deployment.status === "archived";
    const paused = deployment.status === "paused";

    return (
        <Card data-status={deployment.status} className="flex-row items-center gap-3 px-4 py-3">
            <Link href={paths.deployment(deployment.id)} className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{deployment.name}</span>
                    {paused ? <Badge variant="secondary">일시 중지됨</Badge> : null}
                    {archived ? <Badge variant="secondary">보관됨</Badge> : null}
                    <Badge variant="outline">{deployment.agentVersion === undefined ? "최신" : `v${deployment.agentVersion}`}</Badge>
                    {deployment.budgetUsd === undefined ? null : <Badge variant="outline">{`예산 US$${deployment.budgetUsd}`}</Badge>}
                </span>
                <span className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{deployment.home}</span>
            </Link>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Card>
    );
}
