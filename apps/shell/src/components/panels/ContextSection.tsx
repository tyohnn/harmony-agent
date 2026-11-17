"use client";

import type { ReactNode } from "react";

import { modelById, type SessionView } from "@os-playground/session";
import { cn } from "@os-playground/ui/lib/utils";

import { contextBreakdown, updatedAgo, type ContextLegendRow, type ContextSegment, type ContextTone } from "@/lib/context";
import { tokens, usageLine } from "@/lib/format";
import { useNow } from "@/lib/useNow";

import { Fold } from "./Fold";

/**
 * 세션 레일의 컨텍스트. 실물 앱의 레일을 따른다(화면 사진, 2026-11-05): 「26% 사용됨 · 261.9k / 1M」, 항목별 막대, 범례,
 * 창 밖의 항목, 그리고 MCP 도구 · 메모리 파일 · 커스텀 에이전트를 펴는 줄과 마지막으로 측정한 때.
 *
 * ⚠ 항목별 크기(`contextUsage`)가 아직 없으면 마지막 모델 호출이 읽은 문맥(`contextTokens`)을 모델의 창에 비교한 막대 하나만 세운다.
 * ⚠ 「모델 · 창」과 「마지막 턴」 줄은 실물에 없는 이 셸의 부가 정보다. e2e(`panels.spec.ts` · `recorded.spec.ts`)가 이 문구를 읽는다.
 * ⚠ 색은 디자인 시스템의 차트 색에서 선택한다. 주황과 청록은 차트 색에 없어 가까운 둘을 섞는다.
 */
const TONE_CLASS: Readonly<Record<ContextTone, string>> = {
    messages: "bg-chart-2",
    mcp: "bg-[color-mix(in_oklab,var(--chart-3)_50%,var(--chart-5))]",
    system: "bg-[color-mix(in_oklab,var(--chart-1)_55%,var(--chart-2))]",
    memory: "bg-chart-3",
    neutral: "bg-muted-foreground/60",
    free: "bg-muted ring-1 ring-inset ring-border",
};

function Bar({ start, end }: { readonly start: ReadonlyArray<ContextSegment>; readonly end: ReadonlyArray<ContextSegment> })
{
    const piece = (segment: ContextSegment) => (
        <span key={segment.key} className={cn("h-full min-w-[2px] shrink-0", TONE_CLASS[segment.tone])} style={{ width: `${segment.width}%` }} />
    );

    return (
        <div aria-hidden className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-muted">
            {start.map(piece)}
            <span className="flex-1" />
            {end.map(piece)}
        </div>
    );
}

function Legend({ rows }: { readonly rows: ReadonlyArray<ContextLegendRow> })
{
    return (
        <ul className="flex flex-col gap-1.5">
            {rows.map((row) => (
                <li key={row.key} className="flex items-center gap-2">
                    <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[3px]", TONE_CLASS[row.tone])} />
                    <span className="min-w-0 flex-1 truncate">{row.name}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{row.tokens}</span>
                    <span className="w-12 shrink-0 text-right text-muted-foreground tabular-nums">{row.percent}</span>
                </li>
            ))}
        </ul>
    );
}

function Items({ items }: { readonly items: ReadonlyArray<{ readonly key: string; readonly name: ReactNode; readonly tokens: number }> })
{
    return (
        <ul className="flex flex-col gap-1 pl-4 text-muted-foreground">
            {items.map((item) => (
                <li key={item.key} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span className="shrink-0 tabular-nums">{tokens(item.tokens)}</span>
                </li>
            ))}
        </ul>
    );
}

function Headline({ used, amount }: { readonly used: string; readonly amount: string })
{
    return (
        <div className="flex items-baseline gap-2">
            <span>{used}</span>
            <span className="ml-auto text-muted-foreground tabular-nums">{amount}</span>
        </div>
    );
}

/** 컨텍스트 칸의 몸통. `updatedAt` 은 항목별 크기를 측정한 때(이 브라우저의 시계, ms)다 */
export function ContextSection({ view, updatedAt }: { readonly view: SessionView; readonly updatedAt?: number })
{
    const now = useNow(30_000, updatedAt !== undefined);
    const model = modelById(view.model);
    const window = model?.contextWindow ?? 1_000_000;
    const usage = view.contextUsage;
    const breakdown = usage === undefined ? undefined : contextBreakdown(usage);
    const extra = (
        <div className="flex flex-col gap-0.5 text-[length:var(--ui-text-xs)] text-muted-foreground">
            <p>{model?.label ?? view.model ?? "모델 모름"} · 창 {tokens(window)}</p>
            {view.result === undefined ? null : <p>마지막 턴 · {usageLine(view.result)}</p>}
        </div>
    );

    if (usage === undefined || breakdown === undefined)
    {
        if (view.contextTokens === undefined)
        {
            return (
                <>
                    <p className="text-muted-foreground">메시지를 보내면 컨텍스트 사용량을 볼 수 있어요.</p>
                    {extra}
                </>
            );
        }

        return (
            <>
                <Headline used={`${Math.round((view.contextTokens / window) * 100)}% 사용됨`} amount={`${tokens(view.contextTokens)} / ${tokens(window)}`} />
                <Bar start={[{ key: "used", tone: "neutral", width: Math.min(100, (view.contextTokens / window) * 100) }]} end={[]} />
                {extra}
            </>
        );
    }

    return (
        <>
            <Headline used={breakdown.used} amount={breakdown.amount} />
            <Bar start={breakdown.start} end={breakdown.end} />
            <Legend rows={breakdown.legend} />
            {breakdown.deferred.length === 0 ? null : <div className="pt-1"><Legend rows={breakdown.deferred} /></div>}
            {usage.mcpTools.length === 0 && usage.memoryFiles.length === 0 && usage.agents.length === 0
                ? null
                : (
                    <div className="flex flex-col gap-1 pt-1">
                        {usage.mcpTools.length === 0 ? null : (
                            <Fold title="MCP 도구" count={usage.mcpTools.length}>
                                <Items items={usage.mcpTools.map((tool) => ({ key: `${tool.serverName}/${tool.name}`, name: tool.name, tokens: tool.tokens }))} />
                            </Fold>
                        )}
                        {usage.memoryFiles.length === 0 ? null : (
                            <Fold title="메모리 파일" count={usage.memoryFiles.length}>
                                <Items items={usage.memoryFiles.map((file) => ({ key: file.path, name: <span className="font-mono">{file.path}</span>, tokens: file.tokens }))} />
                            </Fold>
                        )}
                        {usage.agents.length === 0 ? null : (
                            <Fold title="커스텀 에이전트" count={usage.agents.length}>
                                <Items items={usage.agents.map((agent) => ({ key: `${agent.source}/${agent.agentType}`, name: agent.agentType, tokens: agent.tokens }))} />
                            </Fold>
                        )}
                    </div>
                )}
            {extra}
            {updatedAt === undefined || now === undefined
                ? null
                : <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">마지막 업데이트: {updatedAgo(now - updatedAt)}. 답이 끝날 때마다 새로 고쳐요.</p>}
        </>
    );
}
