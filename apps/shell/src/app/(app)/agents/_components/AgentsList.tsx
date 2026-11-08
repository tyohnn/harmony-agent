"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { toast } from "@os-playground/ui/components/toast";
import { Plus } from "@os-playground/ui/icons";

import { ActivityPill, ListToolbar, PeriodPill } from "@/components/list/ListToolbar";
import { displayId, inPeriod, matchesQuery, type ActivityFilter, type Period } from "@/components/list/filters";
import { ResourceTable, type Column, type RowAction } from "@/components/list/ResourceTable";
import type { QuickviewSpec } from "@/components/list/Quickview";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { agentDetail, listAgents, type AgentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { archiveAgents, archiveCopy } from "./agentActions";
import { modelLine, since } from "./labels";

/**
 * 에이전트 목록. Console 의 에이전트 목록을 따른다: 번호 · 이름과 설명 · 모델 · 버전 · 배포 · 마지막 업데이트.
 *
 * ⚠ 줄을 누르면 그 정의의 상세(구성 탭)로 간다. 「만들기」는 설명이나 템플릿으로 시작하는 만들기 화면이다.
 * ⚠ 상태의 기본값 「활성」은 보관한 에이전트를 가린다. 「전체」를 고르면 보관한 것도 흐리게 선다.
 * ⚠ 줄 메뉴의 「세션 시작」은 그 에이전트의 활성 배포로 새 세션을 열고, 배포가 없으면 배포 만들기로 보낸다.
 */
const archived = (agent: AgentRow): boolean => agent.archived === true;

const quickview: QuickviewSpec<AgentRow> = {
    kind: "에이전트",
    title: (agent) => agent.config.name,
    openHref: (agent) => paths.agent(agent.id),
    summary: (agent) => [
        { label: "모델", value: <span className="font-mono">{modelLine(agent.config.model)}</span> },
        { label: "버전", value: `v${agent.version}` },
        { label: "배포", value: agent.instances },
        { label: "상태", value: archived(agent) ? "보관됨" : "활성" },
        ...(agent.config.description === undefined ? [] : [{ label: "설명", value: agent.config.description }]),
    ],
    raw: (agent) => agent,
    apiPath: (agent) => paths.agentApi(agent.id),
};

export function AgentsList()
{
    const router = useRouter();
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const [search, setSearch] = useState("");
    const [period, setPeriod] = useState<Period>("all");
    const [activity, setActivity] = useState<ActivityFilter>("active");
    const now = useNowOnce();

    const load = useCallback(() => void listAgents().then(setAgents), []);

    useEffect(() =>
    {
        load();
    }, [load]);

    const shown = agents === null
        ? null
        : agents.filter((agent) =>
            (activity === "all" || !archived(agent))
            && inPeriod(agent.updatedAt, period, now === 0 ? undefined : now)
            && matchesQuery(search, agent.config.name, [displayId("agent", agent.id), agent.id]));

    const startSession = async (agent: AgentRow): Promise<void> =>
    {
        const detail = await agentDetail(agent.id);
        const deployment = detail?.instances.find((instance) => instance.status === "active");

        if (deployment === undefined)
        {
            toast.add({ title: "세션을 열 배포가 없어요", description: "배포를 먼저 만들어 주세요." });
            router.push(paths.deploy(agent.id));

            return;
        }

        router.push(paths.sessionsAs(deployment.id));
    };

    const columns: ReadonlyArray<Column<AgentRow>> = [
        {
            id: "name",
            header: "이름",
            className: "max-w-md",
            cell: (agent) => (
                <>
                    <span className="flex items-center gap-2">
                        <Link href={paths.agent(agent.id)} className="font-medium hover:underline">{agent.config.name}</Link>
                        {archived(agent) ? <Badge variant="outline">보관됨</Badge> : null}
                    </span>
                    {agent.config.description === undefined ? null : <p className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{agent.config.description}</p>}
                </>
            ),
        },
        { id: "model", header: "모델", className: "font-mono text-[length:var(--ui-text-sm)]", cell: (agent) => modelLine(agent.config.model) },
        { id: "version", header: "버전", cell: (agent) => `v${agent.version}` },
        { id: "deployments", header: "배포", cell: (agent) => agent.instances },
        { id: "updated", header: "마지막 업데이트", className: "text-muted-foreground", cell: (agent) => since(agent.updatedAt, now) },
    ];

    const actions: ReadonlyArray<RowAction<AgentRow>> = [
        { id: "start", label: "세션 시작", show: (agent) => !archived(agent), run: ([agent]) => (agent === undefined ? undefined : startSession(agent)) },
        {
            id: "archive",
            label: "보관",
            tone: "danger",
            bulk: true,
            show: (agent) => !archived(agent),
            confirm: (rows) => archiveCopy(rows.map((agent) => agent.config.name)),
            run: async (rows) =>
            {
                await archiveAgents(rows.map((agent) => agent.id));
            },
        },
    ];

    const createButton = <Button nativeButton={false} render={<Link href={paths.newAgent()} />}><Plus data-icon="inline-start" aria-hidden />만들기</Button>;
    const nothing = agents?.length === 0
        ? <EmptyState title="아직 에이전트가 없어요" description="설명을 적거나 템플릿을 골라 첫 에이전트를 만들어 보세요." action={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}>첫 에이전트 만들기</Button>} />
        : <EmptyState title="맞는 에이전트가 없어요" description="검색어나 조건을 바꿔 보세요." />;

    return (
        <ScreenFrame title="에이전트" actions={createButton}>
            {agents?.length === 0
                ? null
                : (
                    <ListToolbar search={search} onSearch={setSearch}>
                        <PeriodPill value={period} onChange={setPeriod} />
                        <ActivityPill value={activity} onChange={setActivity} />
                    </ListToolbar>
                )}
            <ResourceTable
                label="에이전트"
                rows={shown}
                getId={(agent) => agent.id}
                rowName={(agent) => agent.config.name}
                displayId={(agent) => displayId("agent", agent.id)}
                columns={columns}
                rowHref={(agent) => paths.agent(agent.id)}
                actions={actions}
                quickview={quickview}
                muted={archived}
                empty={nothing}
                onChanged={load}
            />
        </ScreenFrame>
    );
}
