import { fold, type SessionEvent, type SessionStatus } from "@os-playground/session";

import { visibleRecords } from "./access";
import { type KernelConfig } from "./config";
import { live } from "./registry";

/**
 * 세션 하나의 사용량 수치(에이전트 개요 · 세션 목록 · 관찰 가능성이 읽는다). 이벤트 DB 에서 접어 낸다.
 *
 * ⚠ 읽기만 한다. 비용과 토큰은 턴이 끝날 때마다 오는 `session.finished` 를 모두 더한 것이다(마지막 턴의 값이 아니다).
 * ⚠ 오류는 상태가 실패이거나 끝난 턴 가운데 오류가 있을 때다.
 */
export interface SessionStat
{
    readonly id: string;
    readonly instanceId?: string;
    readonly agentId?: string;
    readonly agentVersion?: number;
    readonly status: SessionStatus;
    readonly startedAt: string;
    readonly updatedAt: string;
    readonly costUsd: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    /** 턴을 실행하는 데 쓴 시간(ms) */
    readonly activeMs: number;
    /** 모델이 실행된 횟수(SDK 가 센 턴) */
    readonly turns: number;
    readonly errored: boolean;
    /** 도구 이름마다 호출한 횟수 */
    readonly tools: Readonly<Record<string, number>>;
    /** 멈춘 이유마다 센 수. 이유는 `끝남 · 사람이 멈춤 · 마감 · 승인 기다림 · 실패 · 오류` 중 하나다 */
    readonly stops: Readonly<Record<string, number>>;
}

const bump = (counts: Record<string, number>, key: string): void =>
{
    counts[key] = (counts[key] ?? 0) + 1;
};

/** 이벤트의 줄로 수치를 접는다. 순수 함수다 */
export const statOf = (events: ReadonlyArray<SessionEvent>): Pick<SessionStat, "status" | "costUsd" | "inputTokens" | "outputTokens" | "activeMs" | "turns" | "errored" | "tools" | "stops"> =>
{
    const tools: Record<string, number> = {};
    const stops: Record<string, number> = {};
    let costUsd = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let activeMs = 0;
    let turns = 0;
    let anyError = false;

    for (const event of events)
    {
        switch (event.kind)
        {
            case "tool.called":
                bump(tools, event.name);
                break;
            case "session.finished":
                costUsd += event.costUsd;
                inputTokens += event.usage.input;
                outputTokens += event.usage.output;
                activeMs += event.durationMs;
                turns += event.turns;
                anyError ||= event.isError;
                bump(stops, event.isError ? "오류" : "끝남");
                break;
            case "turn.interrupted":
                bump(stops, "사람이 멈춤");
                break;
            case "turn.sliced":
                costUsd += event.costUsd;
                bump(stops, event.reason === "deadline" ? "마감" : "승인 기다림");
                break;
            case "session.failed":
                anyError = true;
                bump(stops, "실패");
                break;
            default:
                break;
        }
    }

    const status = fold(events).status;

    return { status, costUsd, inputTokens, outputTokens, activeMs, turns, errored: status === "failed" || anyError, tools, stops };
};

/** 실행되는 세션은 메모리의 이벤트를, 아니면 DB 의 이벤트를 읽는다 */
const eventsOf = async (config: KernelConfig, id: string): Promise<ReadonlyArray<SessionEvent>> =>
{
    const found = live().get(id);

    return found === undefined ? (await config.store.readEvents(id)).map((entry) => entry.event) : found.events.map((timed) => timed.event);
};

/**
 * 배포된 에이전트로 연 세션들의 수치. `instanceIds` 를 주면 그 배포된 에이전트의 세션만, `since` 를 주면 그 뒤에 활동한 세션만 읽는다. 새것부터 `limit` 개까지 준다.
 * 보는 판정은 목록과 같다(`visibleRecords`).
 */
export const sessionStats = async (
    config: KernelConfig,
    options: { readonly instanceIds?: ReadonlyArray<string>; readonly since?: string; readonly limit?: number } = {},
): Promise<ReadonlyArray<SessionStat>> =>
{
    const records = (await visibleRecords(await config.store.listSessions(config.tenantId, {}), config))
        .filter((record) => record.instanceId !== undefined && (options.instanceIds === undefined || options.instanceIds.includes(record.instanceId)))
        .filter((record) => options.since === undefined || record.updatedAt >= options.since)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, options.limit ?? 500);

    return Promise.all(records.map(async (record): Promise<SessionStat> => ({
        id: record.id,
        ...(record.instanceId === undefined ? {} : { instanceId: record.instanceId }),
        ...(record.agentId === undefined ? {} : { agentId: record.agentId }),
        ...(record.agentVersion === undefined ? {} : { agentVersion: record.agentVersion }),
        startedAt: record.header.recordedAt,
        updatedAt: record.updatedAt,
        ...statOf(await eventsOf(config, record.id)),
    })));
};
