"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { StatusBadge } from "@os-playground/blocks/status-badge";
import type { Tone } from "@os-playground/blocks/tone";

import { FilterPill, ListToolbar } from "@/components/list/ListToolbar";
import { displayId, middleEllipsis } from "@/components/list/filters";
import { ResourceTable, type Column } from "@/components/list/ResourceTable";
import { deploymentRunsWithSession, type RunWithSession } from "@/lib/deploymentsApi";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";

import { triggerLabel, wallTime } from "../../_components/labels";
import { filterRuns, RESULT, RESULT_CHOICES, runDisplayId, TRIGGER_CHOICES, type ResultFilter, type TriggerFilter } from "../../_components/runs";

/**
 * 배포 상세 › 실행 기록. 깨울 때마다 선 실행 한 줄: 번호 · 시작 시각 · 깨운 것 · 결과 · 에이전트 버전 · 세션 · 세션 상태(Console 의 Runs).
 * 번호로 찾고, 깨운 것과 결과로 좁힌다.
 *
 * ⚠ 보이는 동안 10초마다 다시 읽는다. 일정이나 웹훅이 깨운 실행은 이 화면이 모르는 사이에 서기 때문이다. 부모가 `reload` 를 올리면 바로 다시 읽는다
 *    (「지금 실행」 직후 새 줄이 서게 한다).
 * ⚠ 「결과」는 실행이 세션을 열었는지다. 열린 세션이 그 뒤 어떻게 됐는지는 「세션 상태」가 보인다.
 */
const REFRESH_MS = 10_000;

const SESSION_TONE: Readonly<Record<string, Tone>> = { starting: "info", running: "info", waiting: "warning", finished: "success", failed: "danger" };

export function DeploymentRuns({ deploymentId, reload }: { readonly deploymentId: string; readonly reload: number })
{
    const [runs, setRuns] = useState<ReadonlyArray<RunWithSession> | undefined | null>(null);
    const [query, setQuery] = useState("");
    const [trigger, setTrigger] = useState<TriggerFilter>("all");
    const [result, setResult] = useState<ResultFilter>("all");

    useEffect(() =>
    {
        const load = (): void =>
        {
            void deploymentRunsWithSession(deploymentId).then(setRuns);
        };
        const timer = setInterval(load, REFRESH_MS);

        load();

        return () => clearInterval(timer);
    }, [deploymentId, reload]);

    if (runs === undefined)
    {
        return <EmptyState className="py-12" title="실행 기록을 읽지 못했어요" description="잠시 뒤 다시 열어 주세요." />;
    }

    const shown = runs === null ? null : filterRuns(runs, { query, trigger, result });

    const columns: ReadonlyArray<Column<RunWithSession>> = [
        { id: "startedAt", header: "시작 시각", className: "whitespace-nowrap", cell: (run) => wallTime(run.startedAt) },
        { id: "trigger", header: "깨운 것", cell: (run) => triggerLabel(run.trigger, run.source, run.eventId) },
        {
            id: "result",
            header: "결과",
            cell: (run) => (
                <span className="flex flex-col items-start gap-1">
                    <StatusBadge tone={RESULT[run.status].tone} label={RESULT[run.status].label} />
                    {run.status === "failed" ? <span className="max-w-64 truncate text-[length:var(--ui-text-xs)] text-destructive">{run.error?.message ?? "세션을 열지 못했어요."}</span> : null}
                </span>
            ),
        },
        { id: "version", header: "에이전트 버전", cell: (run) => (run.agentVersion === undefined ? "—" : `v${run.agentVersion}`) },
        {
            id: "session",
            header: "세션",
            cell: (run) => (run.sessionId === undefined
                ? "—"
                : <Link href={paths.session(run.sessionId)} className="font-mono text-[length:var(--ui-text-sm)] text-primary hover:underline" onClick={(event) => event.stopPropagation()}>{middleEllipsis(displayId("sesn", run.sessionId))}</Link>),
        },
        {
            id: "sessionStatus",
            header: "세션 상태",
            cell: (run) => (run.sessionStatus === undefined || statusWord(run.sessionStatus) === ""
                ? "—"
                : <StatusBadge tone={SESSION_TONE[run.sessionStatus] ?? "neutral"} label={statusWord(run.sessionStatus)} />),
        },
    ];

    return (
        <div className="flex flex-col gap-4 py-6">
            {runs?.length === 0
                ? null
                : (
                    <ListToolbar search={query} onSearch={setQuery} searchLabel="실행 번호로 찾기">
                        <FilterPill label="깨운 것" value={trigger} choices={TRIGGER_CHOICES} onChange={setTrigger} />
                        <FilterPill label="결과" value={result} choices={RESULT_CHOICES} onChange={setResult} />
                    </ListToolbar>
                )}
            <ResourceTable
                label="실행 기록"
                rows={shown}
                getId={(run) => run.id}
                rowName={(run) => runDisplayId(run.id)}
                displayId={(run) => runDisplayId(run.id)}
                columns={columns}
                empty={runs?.length === 0
                    ? <EmptyState className="py-12" title="아직 실행한 적이 없어요" description="일정이 돌거나 「지금 실행」을 누르면 실행이 여기에 쌓여요." />
                    : <EmptyState className="py-12" title="맞는 실행이 없어요" description="검색어나 조건을 바꿔 보세요." />}
            />
        </div>
    );
}
