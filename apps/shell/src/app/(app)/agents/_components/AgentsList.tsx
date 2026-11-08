"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Plus } from "@os-playground/ui/icons";

import { PendingTableRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listAgents, type AgentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { modelLine, since } from "./labels";

/**
 * 에이전트 목록. Console 의 에이전트 목록을 따른다: 이름과 설명 · 모델 · 버전 · 배포 · 마지막 업데이트.
 *
 * ⚠ 줄을 누르면 그 정의의 상세(구성 탭)로 간다. 「만들기」는 설명이나 템플릿으로 시작하는 만들기 화면이다.
 */
export function AgentsList()
{
    const router = useRouter();
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const now = useNowOnce();

    useEffect(() =>
    {
        void listAgents().then(setAgents);
    }, []);

    return (
        <ScreenFrame title="에이전트" actions={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}><Plus data-icon="inline-start" aria-hidden />만들기</Button>}>
            {agents?.length === 0
                ? <EmptyState title="아직 에이전트가 없어요" description="설명을 적거나 템플릿을 골라 첫 에이전트를 만들어 보세요." action={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}>첫 에이전트 만들기</Button>} />
                : (
                        <Table aria-label="에이전트" aria-busy={agents === null || undefined}>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>이름</TableHead>
                                    <TableHead>모델</TableHead>
                                    <TableHead>버전</TableHead>
                                    <TableHead>배포</TableHead>
                                    <TableHead>마지막 업데이트</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody data-reveal={agents === null ? undefined : ""}>
                                {agents === null ? <PendingTableRows columns={5} /> : agents.map((agent) => (
                                    <TableRow key={agent.id} className="cursor-pointer" onClick={() => router.push(paths.agent(agent.id))}>
                                        <TableCell className="max-w-md">
                                            <Link href={paths.agent(agent.id)} className="font-medium hover:underline">{agent.config.name}</Link>
                                            {agent.config.description === undefined ? null : <p className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{agent.config.description}</p>}
                                        </TableCell>
                                        <TableCell className="font-mono text-[length:var(--ui-text-sm)]">{modelLine(agent.config.model)}</TableCell>
                                        <TableCell>v{agent.version}</TableCell>
                                        <TableCell>{agent.instances}</TableCell>
                                        <TableCell className="text-muted-foreground">{since(agent.updatedAt, now)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                )}
        </ScreenFrame>
    );
}
