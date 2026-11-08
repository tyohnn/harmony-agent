"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import type { Tone } from "@os-playground/blocks/tone";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";

import { PendingTableRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listInstances, type InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { nextRunAt, wallTime } from "./labels";

/**
 * 에이전트 › 배포. 모든 에이전트의 배포를 한 표에 둔다: 이름 · 에이전트 · 상태 · 일정 · 다음 실행. 사이드바에서 빠진 「예약됨」의 자리다.
 *
 * ⚠ 줄을 누르면 그 배포의 에이전트 상세로 간다. 일시 중지 · 보관 · 실행 기록은 그 화면의 배포 탭에 있다.
 * ⚠ 다음 실행은 일정이 있고 활성인 배포에만 선다. 일시 중지한 배포는 일정이 깨우지 않는다.
 */
const STATUS: Readonly<Record<InstanceChoice["status"], { readonly label: string; readonly tone: Tone }>> = {
    active: { label: "활성", tone: "success" },
    paused: { label: "일시 중지됨", tone: "warning" },
    archived: { label: "보관됨", tone: "neutral" },
};

export function AllDeployments()
{
    const router = useRouter();
    const [deployments, setDeployments] = useState<ReadonlyArray<InstanceChoice> | null>(null);
    const now = useNowOnce();

    useEffect(() =>
    {
        void listInstances().then(setDeployments);
    }, []);

    return (
        <ScreenFrame title="배포">
            {deployments?.length === 0
                    ? <EmptyState title="아직 배포가 없어요" description="에이전트를 고른 뒤 배포를 만들어 보세요." action={<Link href={paths.agents()} className="underline underline-offset-4">에이전트 보기</Link>} />
                    : (
                        <Table aria-label="배포" aria-busy={deployments === null || undefined}>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>이름</TableHead>
                                    <TableHead>에이전트</TableHead>
                                    <TableHead>상태</TableHead>
                                    <TableHead>일정</TableHead>
                                    <TableHead>다음 실행</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody data-reveal={deployments === null ? undefined : ""}>
                                {deployments === null ? <PendingTableRows columns={5} /> : deployments.map((deployment) =>
                                {
                                    const next = deployment.schedule === undefined || deployment.status !== "active" ? undefined : nextRunAt(deployment.schedule, now);

                                    return (
                                        <TableRow key={deployment.id} className="cursor-pointer" onClick={() => router.push(paths.agent(deployment.agentId))}>
                                            <TableCell><Link href={paths.agent(deployment.agentId)} className="font-medium hover:underline">{deployment.name}</Link></TableCell>
                                            <TableCell>{deployment.agentName} · v{deployment.version}</TableCell>
                                            <TableCell><StatusBadge tone={STATUS[deployment.status].tone} label={STATUS[deployment.status].label} /></TableCell>
                                            <TableCell className="font-mono text-[length:var(--ui-text-sm)]">{deployment.schedule === undefined ? "—" : deployment.schedule.expression}</TableCell>
                                            <TableCell className="text-muted-foreground">{next === undefined ? "—" : wallTime(next, deployment.schedule?.timezone)}</TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    )}
        </ScreenFrame>
    );
}
