"use client";

import { startTransition, useMemo, useOptimistic } from "react";

import { StatCard, StatGrid } from "@os-playground/blocks/stat-card";
import { InfoCard } from "@os-playground/ui/blocks/info-card";
import { TrendAreaChart } from "@os-playground/ui/blocks/trend-area-chart";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { FilterPill } from "@/components/list/ListToolbar";
import { useUrlParams } from "@/components/screen/useUrlParams";
import type { AgentDetail } from "@/lib/agentsApi";
import { chartData, dailySeries, errorRate, percentiles, rateText, sumCounts, type Percentiles, type SessionStatRow } from "@/lib/agentStats";
import { elapsed, tokens } from "@/lib/format";
import { useNowOnce } from "@/lib/useNow";

/**
 * 에이전트 상세 › 관찰 가능성. 기간(최근 7 · 30 · 90일)을 선택하면 이 에이전트의 세션으로 수치 넷(세션 · 오류율 · 입력 토큰 · 출력 토큰),
 * 「세션 활동」 그림, 분포 카드(턴 수 · 활동 시간 · 토큰의 p50 · p90 · p95), 도구 사용과 멈춘 이유을 보인다.
 *
 * ⚠ 모두 세션의 이벤트 DB 에서 접은 수치다(`sessionStats`). 이 에이전트의 배포된 에이전트로 연 세션만 센다.
 * ⚠ 턴 수는 모델 실행 횟수(SDK 의 턴)의 세션 합계이고, 활동 시간은 턴을 실행하는 데 쓴 시간이다. 지연 시간은 DB 에 없어 두지 않았다.
 */
const PERIOD_CHOICES = [
    { value: "7", label: "최근 7일" },
    { value: "30", label: "최근 30일" },
    { value: "90", label: "최근 90일" },
] as const;

function Distribution({ title, description, spread, format }: { readonly title: string; readonly description: string; readonly spread: Percentiles | undefined; readonly format: (value: number) => string })
{
    return (
        <InfoCard title={title} description={description}>
            {spread === undefined
                ? <p className="text-muted-foreground">아직 모은 것이 없어요</p>
                : (
                    <dl className="grid grid-cols-3 gap-2">
                        {(["p50", "p90", "p95"] as const).map((key) => (
                            <div key={key} className="flex flex-col">
                                <dt className="text-[length:var(--ui-text-sm)] text-muted-foreground">{key}</dt>
                                <dd className="text-[length:var(--ui-text-lg)] font-medium">{format(spread[key])}</dd>
                            </div>
                        ))}
                    </dl>
                )}
        </InfoCard>
    );
}

function Ranking({ title, description, entries, empty }: { readonly title: string; readonly description: string; readonly entries: ReadonlyArray<readonly [string, number]>; readonly empty: string })
{
    const top = entries.slice(0, 8);
    const max = top[0]?.[1] ?? 1;

    return (
        <InfoCard title={title} description={description}>
            {top.length === 0
                ? <p className="text-muted-foreground">{empty}</p>
                : (
                    <ul aria-label={title} className="flex flex-col gap-1.5">
                        {top.map(([name, count]) => (
                            <li key={name} className="flex items-center gap-3 text-[length:var(--ui-text-sm)]">
                                <span className="w-32 shrink-0 truncate font-mono">{name}</span>
                                <span aria-hidden className="h-2 min-w-1 rounded-full bg-primary/60" style={{ width: `${Math.max(4, (count / max) * 100)}%`, maxWidth: "50%" }} />
                                <span className="ml-auto text-muted-foreground">{count}</span>
                            </li>
                        ))}
                    </ul>
                )}
        </InfoCard>
    );
}

/**
 * ⚠ 기간(`?days=`)과 그 기간의 통계는 서버가 읽어 넘긴다(`_lib/loadTabs.ts`). 선택한 기간은 곧바로 서고(`useOptimistic`), 통계는 서버가 새로 읽어 온다.
 */
export function AgentObservability({ detail, days: read, all }: { readonly detail: AgentDetail; readonly days: string; readonly all: ReadonlyArray<SessionStatRow> })
{
    const setParams = useUrlParams();
    const [days, showDays] = useOptimistic(read);
    const setDays = (next: string): void => startTransition(() =>
    {
        showDays(next);
        setParams({ days: next === "30" ? undefined : next });
    });
    const now = useNowOnce();
    const agentId = detail.agent.id;
    const instanceIds = useMemo(() => new Set(detail.instances.map((instance) => instance.id)), [detail.instances]);
    const stats = useMemo(() => all.filter((stat) => stat.agentId === agentId || (stat.instanceId !== undefined && instanceIds.has(stat.instanceId))), [all, agentId, instanceIds]);

    const view = useMemo(() =>
    {
        if (stats === null)
        {
            return undefined;
        }

        return {
            rate: errorRate(stats),
            input: stats.reduce((sum, stat) => sum + stat.inputTokens, 0),
            output: stats.reduce((sum, stat) => sum + stat.outputTokens, 0),
            turns: percentiles(stats.map((stat) => stat.turns)),
            active: percentiles(stats.map((stat) => stat.activeMs)),
            spent: percentiles(stats.map((stat) => stat.inputTokens + stat.outputTokens)),
            tools: sumCounts(stats.map((stat) => stat.tools)),
            stops: sumCounts(stats.map((stat) => stat.stops)),
            chart: now === 0 ? undefined : chartData(dailySeries(stats, () => "s", now, Number(read)), () => "세션"),
        };
    }, [stats, now, read]);

    return (
        <div className="flex flex-col gap-6 py-6">
            <div className="flex items-center gap-2">
                <FilterPill label="기간" value={days} choices={PERIOD_CHOICES} onChange={setDays} />
            </div>
            {stats?.length === 0
                ? <EmptyState className="py-12" title="아직 모은 것이 없어요" description="이 에이전트를 배포해 세션이 실행되면 여기에 쌓여요." />
                : (
                    <>
                        <StatGrid columns={4}>
                            <StatCard label="세션" value={`${stats?.length ?? 0}개`} loading={stats === null} />
                            <StatCard label="오류율" value={rateText(view?.rate)} loading={stats === null} />
                            <StatCard label="입력 토큰" value={tokens(view?.input ?? 0)} loading={stats === null} />
                            <StatCard label="출력 토큰" value={tokens(view?.output ?? 0)} loading={stats === null} />
                        </StatGrid>
                        <InfoCard title="세션 활동" description="하루에 연 세션 수" loading={view?.chart === undefined}>
                            {view?.chart === undefined ? null : <TrendAreaChart data={view.chart.rows} xKey="day" series={view.chart.series} />}
                        </InfoCard>
                        <div className="grid gap-[var(--surface-gap-lg)] md:grid-cols-3">
                            <Distribution title="턴 수" description="세션마다 모델 실행 횟수" spread={view?.turns} format={(value) => `${value}번`} />
                            <Distribution title="활동 시간" description="세션마다 턴 실행 시간" spread={view?.active} format={elapsed} />
                            <Distribution title="토큰" description="세션마다 입력과 출력의 합" spread={view?.spent} format={tokens} />
                        </div>
                        <div className="grid gap-[var(--surface-gap-lg)] md:grid-cols-2">
                            <Ranking title="도구 사용" description="많이 호출한 도구" entries={view?.tools ?? []} empty="호출한 도구가 없어요" />
                            <Ranking title="멈춘 이유" description="턴이 끝난 이유별 횟수" entries={view?.stops ?? []} empty="끝난 턴이 없어요" />
                        </div>
                    </>
                )}
        </div>
    );
}
