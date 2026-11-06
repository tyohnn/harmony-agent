"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Plus } from "@os-playground/ui/icons";

import { listAgents, type AgentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { modelLine, since } from "./labels";

/**
 * 에이전트 목록. Console 의 에이전트 목록을 따른다: 이름과 설명 · 모델 · 버전 · 인스턴스 · 마지막 업데이트.
 *
 * ⚠ 줄을 누르면 그 정의의 상세(구성 탭)로 간다. 「만들기」는 설명이나 템플릿으로 시작하는 만들기 화면이다.
 */
export function AgentsList()
{
    const router = useRouter();
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const [now, setNow] = useState(0);

    useEffect(() =>
    {
        setNow(Date.now());
        void listAgents().then(setAgents);
    }, []);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">에이전트</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
                    <div className="flex items-center gap-3">
                        <h1 className="text-[length:var(--ui-text-xl)] font-semibold">에이전트</h1>
                        <Button className="ml-auto" nativeButton={false} render={<Link href={paths.newAgent()} />}><Plus data-icon="inline-start" aria-hidden />만들기</Button>
                    </div>
                    {agents === null
                        ? null
                        : agents.length === 0
                            ? <EmptyState title="아직 에이전트가 없어요" description="설명을 적거나 템플릿을 골라 첫 에이전트를 만들어 보세요." action={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}>첫 에이전트 만들기</Button>} />
                            : (
                                <Table aria-label="에이전트">
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>이름</TableHead>
                                            <TableHead>모델</TableHead>
                                            <TableHead>버전</TableHead>
                                            <TableHead>인스턴스</TableHead>
                                            <TableHead>마지막 업데이트</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {agents.map((agent) => (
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
                </div>
            </div>
        </div>
    );
}
