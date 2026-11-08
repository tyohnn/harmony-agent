"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { FilterPill, ListToolbar, PeriodPill } from "@/components/list/ListToolbar";
import { displayId, inPeriod, matchesQuery, type Period } from "@/components/list/filters";
import { ResourceTable, type Column } from "@/components/list/ResourceTable";
import { agentSessions, type AgentSession } from "@/lib/agentsApi";
import { STATUS_GROUPS, statusGroup, type StatusGroup } from "@/lib/agentStats";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "./labels";

/**
 * 에이전트 상세 › 세션 탭. Console 처럼 기간 · 버전 · 배포 · 상태 알약으로 거른다.
 *
 * ⚠ 버전과 배포의 선택지는 이 에이전트의 세션에 실제로 나온 것만이다. 상태는 실행 중 · 대기 · 끝남으로 묶는다(`statusGroup`).
 * ⚠ 줄을 누르면 그 세션의 화면으로 간다. 세션이 하나도 없으면 조건 줄 없이 안내만 선다.
 */
export function AgentSessionsTab({ agentId }: { readonly agentId: string })
{
    const [sessions, setSessions] = useState<ReadonlyArray<AgentSession> | null>(null);
    const [search, setSearch] = useState("");
    const [period, setPeriod] = useState<Period>("all");
    const [version, setVersion] = useState("all");
    const [deployment, setDeployment] = useState("all");
    const [status, setStatus] = useState<StatusGroup | "all">("all");
    const now = useNowOnce();

    useEffect(() =>
    {
        void agentSessions(agentId).then(setSessions);
    }, [agentId]);

    const versionChoices = useMemo(
        () => [{ value: "all", label: "전체" }, ...[...new Set((sessions ?? []).flatMap((session) => (session.agentVersion === undefined ? [] : [session.agentVersion])))].sort((left, right) => right - left).map((item) => ({ value: String(item), label: `v${item}` }))],
        [sessions],
    );
    const deploymentChoices = useMemo(
        () => [{ value: "all", label: "전체" }, ...[...new Set((sessions ?? []).map((session) => session.instanceName))].map((name) => ({ value: name, label: name }))],
        [sessions],
    );

    const shown = sessions === null
        ? null
        : sessions.filter((session) =>
            inPeriod(session.updatedAt, period, now === 0 ? undefined : now)
            && (version === "all" || String(session.agentVersion) === version)
            && (deployment === "all" || session.instanceName === deployment)
            && (status === "all" || statusGroup(session.status) === status)
            && matchesQuery(search, session.title, [displayId("sesn", session.id), session.id]));

    const columns: ReadonlyArray<Column<AgentSession>> = [
        { id: "title", header: "제목", className: "max-w-md truncate", cell: (session) => <Link href={paths.session(session.id)} className="font-medium hover:underline">{session.title}</Link> },
        { id: "deployment", header: "배포", cell: (session) => session.instanceName },
        { id: "version", header: "버전", cell: (session) => (session.agentVersion === undefined ? "-" : `v${session.agentVersion}`) },
        { id: "status", header: "상태", cell: (session) => statusWord(session.status) },
        { id: "updated", header: "마지막 활동", className: "text-muted-foreground", cell: (session) => since(session.updatedAt, now) },
    ];

    return (
        <div className="flex flex-col gap-4 py-6">
            {sessions === null || sessions.length === 0
                ? null
                : (
                    <ListToolbar search={search} onSearch={setSearch}>
                        <PeriodPill value={period} onChange={setPeriod} />
                        <FilterPill label="버전" value={version} choices={versionChoices} onChange={setVersion} />
                        <FilterPill label="배포" value={deployment} choices={deploymentChoices} onChange={setDeployment} />
                        <FilterPill label="상태" value={status} choices={STATUS_GROUPS} onChange={setStatus} />
                    </ListToolbar>
                )}
            <ResourceTable
                label="세션"
                rows={shown}
                getId={(session) => session.id}
                rowName={(session) => session.title}
                displayId={(session) => displayId("sesn", session.id)}
                columns={columns}
                rowHref={(session) => paths.session(session.id)}
                empty={
                    sessions?.length === 0
                        ? <EmptyState className="py-12" title="아직 세션이 없어요" description="배포에서 「지금 실행」이나 「새 세션」으로 열면 여기에 쌓여요." />
                        : <EmptyState className="py-12" title="맞는 세션이 없어요" description="검색어나 조건을 바꿔 보세요." />
                }
            />
        </div>
    );
}
