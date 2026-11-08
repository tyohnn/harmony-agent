"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { StatusBadge } from "@os-playground/blocks/status-badge";
import type { Tone } from "@os-playground/blocks/tone";
import { toast } from "@os-playground/ui/components/toast";

import { FilterPill, ListToolbar, PeriodPill } from "@/components/list/ListToolbar";
import { displayId, inPeriod, matchesQuery, type Period } from "@/components/list/filters";
import type { QuickviewSpec } from "@/components/list/Quickview";
import { ResourceTable, type Column, type RowAction } from "@/components/list/ResourceTable";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listInstances, runDeployment, setDeploymentStatus, type InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { nextRunAt, wallTime } from "./labels";

/**
 * 에이전트 › 배포. 모든 에이전트의 배포를 한 표에 둔다: 번호 · 이름 · 에이전트 · 상태 · 일정 · 다음 실행. 사이드바에서 빠진 「예약됨」의 자리다.
 *
 * ⚠ 줄을 누르면 그 배포의 에이전트 상세로 간다(배포 상세 화면이 서면 그리로 옮긴다). 줄 메뉴의 「지금 실행」 · 「일시 중지」 · 「다시 시작」 · 「보관」은
 *    배포 탭의 단추와 같은 창구를 부른다.
 * ⚠ 다음 실행은 일정이 있고 활성인 배포에만 선다. 일시 중지한 배포는 일정이 깨우지 않는다.
 * ⚠ 상태의 기본값 「활성」은 일시 중지한 것과 보관한 것을 가린다.
 */
const STATUS: Readonly<Record<InstanceChoice["status"], { readonly label: string; readonly tone: Tone }>> = {
    active: { label: "활성", tone: "success" },
    paused: { label: "일시 중지됨", tone: "warning" },
    archived: { label: "보관됨", tone: "neutral" },
};

type StatusFilter = "active" | "paused" | "all";

const STATUS_CHOICES: ReadonlyArray<{ readonly value: StatusFilter; readonly label: string }> = [
    { value: "active", label: "활성" },
    { value: "paused", label: "일시 중지" },
    { value: "all", label: "전체" },
];

const quickview: QuickviewSpec<InstanceChoice> = {
    kind: "배포",
    title: (deployment) => deployment.name,
    openHref: (deployment) => paths.agent(deployment.agentId),
    summary: (deployment) => [
        { label: "에이전트", value: `${deployment.agentName} · v${deployment.version}` },
        { label: "상태", value: STATUS[deployment.status].label },
        { label: "일정", value: deployment.schedule === undefined ? "없음" : <span className="font-mono">{deployment.schedule.expression}</span> },
        { label: "모델", value: <span className="font-mono">{deployment.model}</span> },
    ],
    raw: (deployment) => deployment,
    apiPath: (deployment) => paths.deploymentApi(deployment.id),
};

const wanted = (status: InstanceChoice["status"], filter: StatusFilter): boolean => filter === "all" || status === filter;

/** 상태를 바꾸고 결과를 토스트로 알린다. 코디네이터인 배포의 보관처럼 막힌 까닭은 창구가 준 글 그대로다 */
const changeStatus = async (rows: ReadonlyArray<InstanceChoice>, action: "pause" | "unpause" | "archive", done: string): Promise<void> =>
{
    const results = await Promise.all(rows.map((row) => setDeploymentStatus(row.id, action)));
    const failed = results.find((result) => !result.ok);

    if (results.some((result) => result.ok))
    {
        const count = results.filter((result) => result.ok).length;

        toast.add({ title: count === 1 ? done : `배포 ${count}개를 바꿨어요`, type: "success" });
    }

    if (failed !== undefined && !failed.ok)
    {
        toast.add({ title: "바꾸지 못한 배포가 있어요", description: failed.error, type: "error" });
    }
};

export function AllDeployments()
{
    const [deployments, setDeployments] = useState<ReadonlyArray<InstanceChoice> | null>(null);
    const [search, setSearch] = useState("");
    const [period, setPeriod] = useState<Period>("all");
    const [status, setStatus] = useState<StatusFilter>("active");
    const now = useNowOnce();

    const load = useCallback(() => void listInstances().then(setDeployments), []);

    useEffect(() =>
    {
        load();
    }, [load]);

    const shown = deployments === null
        ? null
        : deployments.filter((deployment) =>
            wanted(deployment.status, status)
            && (deployment.hiredAt === undefined || inPeriod(deployment.hiredAt, period, now === 0 ? undefined : now))
            && matchesQuery(search, deployment.name, [displayId("depl", deployment.id), deployment.id]));

    const columns: ReadonlyArray<Column<InstanceChoice>> = [
        { id: "name", header: "이름", cell: (deployment) => <Link href={paths.agent(deployment.agentId)} className="font-medium hover:underline">{deployment.name}</Link> },
        { id: "agent", header: "에이전트", cell: (deployment) => `${deployment.agentName} · v${deployment.version}` },
        { id: "status", header: "상태", cell: (deployment) => <StatusBadge tone={STATUS[deployment.status].tone} label={STATUS[deployment.status].label} /> },
        { id: "schedule", header: "일정", className: "font-mono text-[length:var(--ui-text-sm)]", cell: (deployment) => (deployment.schedule === undefined ? "—" : deployment.schedule.expression) },
        {
            id: "next",
            header: "다음 실행",
            className: "text-muted-foreground",
            cell: (deployment) =>
            {
                const next = deployment.schedule === undefined || deployment.status !== "active" ? undefined : nextRunAt(deployment.schedule, now);

                return next === undefined ? "—" : wallTime(next, deployment.schedule?.timezone);
            },
        },
    ];

    const actions: ReadonlyArray<RowAction<InstanceChoice>> = [
        {
            id: "run",
            label: "지금 실행",
            show: (deployment) => deployment.status !== "archived",
            run: async ([deployment]) =>
            {
                const started = deployment === undefined ? undefined : await runDeployment(deployment.id);

                toast.add(started === undefined ? { title: "실행하지 못했어요", description: "배포에 초기 메시지가 있는지 확인해 주세요.", type: "error" } : { title: "실행을 시작했어요", type: "success" });
            },
        },
        { id: "pause", label: "일시 중지", show: (deployment) => deployment.status === "active", run: (rows) => changeStatus(rows, "pause", "배포를 일시 중지했어요") },
        { id: "unpause", label: "다시 시작", show: (deployment) => deployment.status === "paused", run: (rows) => changeStatus(rows, "unpause", "배포를 다시 시작했어요") },
        {
            id: "archive",
            label: "보관",
            tone: "danger",
            bulk: true,
            show: (deployment) => deployment.status !== "archived",
            confirm: (rows) => ({
                title: rows.length === 1 ? "배포 보관" : `배포 ${rows.length}개 보관`,
                description: "보관한 배포는 일정이 더 실행되지 않아요. 실행 기록은 남아요.",
                action: "보관",
            }),
            run: (rows) => changeStatus(rows, "archive", "배포를 보관했어요"),
        },
    ];

    return (
        <ScreenFrame title="배포">
            {deployments?.length === 0
                ? null
                : (
                    <ListToolbar search={search} onSearch={setSearch}>
                        <PeriodPill value={period} onChange={setPeriod} />
                        <FilterPill label="상태" value={status} choices={STATUS_CHOICES} onChange={setStatus} />
                    </ListToolbar>
                )}
            <ResourceTable
                label="배포"
                rows={shown}
                getId={(deployment) => deployment.id}
                rowName={(deployment) => deployment.name}
                displayId={(deployment) => displayId("depl", deployment.id)}
                columns={columns}
                rowHref={(deployment) => paths.agent(deployment.agentId)}
                actions={actions}
                quickview={quickview}
                muted={(deployment) => deployment.status === "archived"}
                empty={deployments?.length === 0
                    ? <EmptyState title="아직 배포가 없어요" description="에이전트를 고른 뒤 배포를 만들어 보세요." action={<Link href={paths.agents()} className="underline underline-offset-4">에이전트 보기</Link>} />
                    : <EmptyState title="맞는 배포가 없어요" description="검색어나 조건을 바꿔 보세요." />}
                onChanged={load}
            />
        </ScreenFrame>
    );
}
