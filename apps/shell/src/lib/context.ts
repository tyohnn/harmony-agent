import type { ContextUsage } from "@os-playground/session";

import { tokens } from "./format";

/**
 * 세션 레일의 컨텍스트. 클로드 코드의 `/context` 를 따라 문맥 창을 항목별 막대와 범례로 나눈다(화면 사진, 2026-11-05).
 *
 * ⚠ 색은 항목의 `id` 로 선택한다. SDK 가 주는 `color` 는 어떤 모양의 문자열인지 아직 확인하지 않아 쓰지 않는다.
 * ⚠ 0 토큰인 항목은 막대에도 범례에도 세우지 않는다.
 * ⚠ 창 밖에 있는 항목(`deferred`)은 막대에 넣지 않고 범례의 맨 아래에 따로 둔다. 창의 몇 할인지는 「—」로 적는다.
 */
export type ContextTone = "messages" | "mcp" | "system" | "memory" | "neutral" | "free";

export interface ContextLegendRow
{
    readonly key: string;
    readonly name: string;
    readonly tokens: string;
    readonly percent: string;
    readonly tone: ContextTone;
}

export interface ContextSegment
{
    readonly key: string;
    readonly tone: ContextTone;
    /** 창 전체에서 차지하는 몫(0~100) */
    readonly width: number;
}

export interface ContextBreakdown
{
    /** 「26% 사용됨」 */
    readonly used: string;
    /** 「261.9k / 1M」 */
    readonly amount: string;
    /** 막대의 왼쪽에서부터 서는 항목. 쓴 것이다 */
    readonly start: ReadonlyArray<ContextSegment>;
    /** 막대의 오른쪽 끝에 서는 항목. 압축에 남겨 둔 공간이다 */
    readonly end: ReadonlyArray<ContextSegment>;
    readonly legend: ReadonlyArray<ContextLegendRow>;
    readonly deferred: ReadonlyArray<ContextLegendRow>;
}

const TONES: Readonly<Record<string, ContextTone>> = {
    messages: "messages",
    mcp_tools: "mcp",
    system_tools: "system",
    memory_files: "memory",
    free_space: "free",
};

export const contextTone = (id: string | undefined): ContextTone => (id === undefined ? "neutral" : TONES[id] ?? "neutral");

/** 범례의 토큰. 천을 넘으면 소수 한 자리의 k 로, 그 아래는 그대로 적는다(「18.0k」 · 「950」) */
export const legendTokens = (count: number): string =>
{
    if (count >= 1_000_000)
    {
        return `${(count / 1_000_000).toFixed(1)}M`;
    }

    return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
};

/** 창의 몇 할인지. 소수 한 자리다(「18.8%」) */
export const legendPercent = (count: number, max: number): string => `${max <= 0 ? "0.0" : ((count / max) * 100).toFixed(1)}%`;

export const contextBreakdown = (usage: ContextUsage): ContextBreakdown =>
{
    const shown = usage.categories.filter((category) => category.tokens > 0);
    const width = (count: number): number => (usage.maxTokens <= 0 ? 0 : Math.min(100, (count / usage.maxTokens) * 100));
    const row = (category: ContextUsage["categories"][number], index: number, percent: boolean): ContextLegendRow => ({
        key: category.id ?? `${category.name}-${index}`,
        name: category.name,
        tokens: legendTokens(category.tokens),
        percent: percent ? legendPercent(category.tokens, usage.maxTokens) : "—",
        tone: contextTone(category.id),
    });
    const segment = (category: ContextUsage["categories"][number], index: number): ContextSegment => ({
        key: category.id ?? `${category.name}-${index}`,
        tone: contextTone(category.id),
        width: width(category.tokens),
    });
    const used = shown.filter((category) => category.kind === "used");
    const buffer = shown.filter((category) => category.kind === "buffer");
    const free = shown.filter((category) => category.kind === "free");

    return {
        used: `${Math.round(usage.percentage)}% 사용됨`,
        amount: `${legendTokens(usage.totalTokens)} / ${tokens(usage.maxTokens)}`,
        start: used.map(segment),
        end: buffer.map(segment),
        legend: [...used, ...buffer, ...free].map((category, index) => row(category, index, true)),
        deferred: shown.filter((category) => category.kind === "deferred").map((category, index) => row(category, index, false)),
    };
};

/** 「방금」 · 「3분 전」 · 「2시간 전」 · 「4일 전」. 컨텍스트를 마지막으로 측정한 뒤 지난 시간이다 */
export const updatedAgo = (ms: number): string =>
{
    const minutes = Math.floor(Math.max(0, ms) / 60_000);

    if (minutes < 1)
    {
        return "방금";
    }

    if (minutes < 60)
    {
        return `${minutes}분 전`;
    }

    return minutes < 60 * 24 ? `${Math.floor(minutes / 60)}시간 전` : `${Math.floor(minutes / (60 * 24))}일 전`;
};
