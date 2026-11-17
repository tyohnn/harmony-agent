import type { SessionEvent } from "@os-playground/session";

import type { AuditedApi } from "./audit";
import { callOutcome } from "./audit";
import type { AppMessage } from "./conversation";
import { appToolOf } from "./tools";

/**
 * 개발자 대시보드의 기록(9단계). 앱 개발자가 쌓인 대화에서 제 앱이 어떻게 쓰였는지 본다. 실행 중의 읽기 API(7단계)와 따로 선다.
 *
 * ⚠ **범위는 실행 중과 같다.** 세션마다 그 앱이 지금 가진 권한으로 `conversationFor` 를 지난 메시지만 담는다. 대시보드라고 더 읽지 않는다.
 * ⚠ **사람과 에이전트의 이름은 기본으로 가명이다.** 가명은 `<사람|에이전트>-<6자리>` 이고, 6자리는 커널이 앱마다 다른 키로 지은
 *    다이제스트다. 그래서 한 앱의 기록 안에서는 같은 사람이 항상 같은 가명이고, 다른 앱의 기록과는 이어 볼 수 없다.
 * ⚠ 텍스트 속의 이름은 긴 이름부터 한 번에 바꾼다. 「카드」와 「카드 정리 비서」가 함께 있어도 섞이지 않고, 바꾼 가명을 다시 바꾸지 않는다.
 *    한 글자 이름은 다른 낱말을 망가뜨리므로 텍스트 속에서는 바꾸지 않는다(칸의 이름은 바꾼다).
 * ⚠ 칸 이름은 밖의 개발자가 읽으므로 읽기 API · 웹훅과 같이 snake_case 다.
 */
export type NamedKind = "person" | "agent";

export interface Named
{
    readonly kind: NamedKind;
    readonly id: string;
    readonly name: string;
}

export interface PseudonymRow extends Named
{
    readonly pseudonym: string;
}

/** 이름표. `digest` 는 커널이 앱마다 다른 키로 지은 16진 다이제스트다 */
export const pseudonymTable = (named: ReadonlyArray<Named>, digest: (kind: NamedKind, id: string) => string): ReadonlyArray<PseudonymRow> =>
    named.map((row) => ({ ...row, pseudonym: `${row.kind === "person" ? "사람" : "에이전트"}-${digest(row.kind, row.id).slice(0, 6)}` }));

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 텍스트 속의 이름을 가명으로 바꾼다 */
export const scrub = (text: string, table: ReadonlyArray<PseudonymRow>): string =>
{
    const names = table.filter((row) => row.name.trim().length >= 2).sort((left, right) => right.name.length - left.name.length);

    if (names.length === 0)
    {
        return text;
    }

    const byName = new Map(names.map((row) => [row.name, row.pseudonym]));

    return text.replace(new RegExp(names.map((row) => escape(row.name)).join("|"), "g"), (found) => byName.get(found) ?? found);
};

const scrubValue = (value: unknown, table: ReadonlyArray<PseudonymRow>): unknown =>
{
    if (typeof value === "string")
    {
        return scrub(value, table);
    }

    if (Array.isArray(value))
    {
        return value.map((item: unknown) => scrubValue(item, table));
    }

    if (typeof value === "object" && value !== null)
    {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubValue(item, table)]));
    }

    return value;
};

const scrubMessage = (message: AppMessage, table: ReadonlyArray<PseudonymRow>): AppMessage =>
{
    switch (message.role)
    {
        case "user":
        case "assistant":
            return { ...message, text: scrub(message.text, table) };
        case "tool":
        {
            const input = scrubValue(message.input, table);

            return {
                ...message,
                input: typeof input === "object" && input !== null && !Array.isArray(input) ? Object.fromEntries(Object.entries(input)) : {},
                ...(message.output === undefined ? {} : { output: scrub(message.output, table) }),
            };
        }
    }
};

export interface SessionFacts
{
    readonly sessionId: string;
    readonly startedAt: string;
    /** 세션에서 말한 사람. 로그인 전의 셸은 조직의 소유자 하나다 */
    readonly personId?: string;
    /** 세션을 연 배포 */
    readonly agentId?: string;
    readonly messages: ReadonlyArray<AppMessage>;
}

export interface DeveloperSession
{
    readonly session_id: string;
    readonly started_at: string;
    readonly person?: string;
    readonly agent?: string;
    readonly pseudonymized: boolean;
    readonly messages: ReadonlyArray<AppMessage>;
}

/** 세션 하나의 기록. 가명을 켜면 칸과 텍스트 속의 이름을 모두 가명으로 바꾼다 */
export const developerSession = (facts: SessionFacts, table: ReadonlyArray<PseudonymRow>, pseudonymize: boolean): DeveloperSession =>
{
    const label = (kind: NamedKind, id: string | undefined): string | undefined =>
    {
        const row = id === undefined ? undefined : table.find((found) => found.kind === kind && found.id === id);

        return row === undefined ? undefined : pseudonymize ? row.pseudonym : row.name;
    };
    const person = label("person", facts.personId);
    const agent = label("agent", facts.agentId);

    return {
        session_id: facts.sessionId,
        started_at: facts.startedAt,
        ...(person === undefined ? {} : { person }),
        ...(agent === undefined ? {} : { agent }),
        pseudonymized: pseudonymize,
        messages: pseudonymize ? facts.messages.map((message) => scrubMessage(message, table)) : facts.messages,
    };
};

/** 앱의 도구를 호출한 한 번. 모델이 호출했으면 세션의 이벤트에서, 화면이 호출했으면 앱이 한 일의 기록에서 온다. `at` 은 epoch ms 다 */
export interface ToolCallFact
{
    readonly sessionId: string;
    readonly tool: string;
    readonly source: "model" | "widget";
    readonly ok: boolean;
    readonly at: number;
}

/**
 * 세션 하나의 이벤트에서 그 앱의 도구를 모델이 호출한 것을 모은다. 실패는 그 호출의 `tool.returned` 가 오류인 것이다.
 * 개발자 기록(9단계)과 콘솔의 애널리틱스(7d-2)가 함께 쓴다.
 */
export const modelToolFacts = (appId: string, sessionId: string, startedAt: number, events: ReadonlyArray<{ readonly at: number; readonly event: SessionEvent }>): ReadonlyArray<ToolCallFact> =>
{
    const failed = new Set(events.flatMap(({ event }) => (event.kind === "tool.returned" && event.isError ? [event.toolUseId] : [])));

    return events.flatMap(({ at, event }) =>
    {
        const tool = event.kind === "tool.called" ? appToolOf(event.name) : undefined;

        return event.kind === "tool.called" && tool?.appId === appId ? [{ sessionId, tool: tool.tool, source: "model" as const, ok: !failed.has(event.toolUseId), at: startedAt + at }] : [];
    });
};

export interface ToolUsage
{
    readonly tool: string;
    readonly calls: number;
    readonly failures: number;
    /** 같은 세션에서 같은 도구가 실패한 바로 뒤에 다시 호출한 수 */
    readonly retries: number;
    readonly by_model: number;
    readonly by_widget: number;
}

const byName = <T extends { readonly tool: string } | { readonly api: string }>(left: T, right: T): number =>
    ("tool" in left ? left.tool : left.api).localeCompare("tool" in right ? right.tool : right.api);

/** 도구마다의 사용량. 도구 이름 차례다 */
export const toolUsage = (calls: ReadonlyArray<ToolCallFact>): ReadonlyArray<ToolUsage> =>
{
    const ordered = [...calls].sort((left, right) => left.at - right.at);
    const lastOk = new Map<string, boolean>();
    const rows = new Map<string, { calls: number; failures: number; retries: number; by_model: number; by_widget: number }>();

    for (const call of ordered)
    {
        const key = `${call.sessionId}\u0000${call.tool}`;
        const row = rows.get(call.tool) ?? { calls: 0, failures: 0, retries: 0, by_model: 0, by_widget: 0 };

        row.calls += 1;
        row.failures += call.ok ? 0 : 1;
        row.retries += lastOk.get(key) === false ? 1 : 0;
        row.by_model += call.source === "model" ? 1 : 0;
        row.by_widget += call.source === "widget" ? 1 : 0;
        rows.set(call.tool, row);
        lastOk.set(key, call.ok);
    }

    return [...rows].map(([tool, row]) => ({ tool, ...row })).sort(byName);
};

export interface ApiUsage
{
    readonly api: AuditedApi;
    readonly calls: number;
    readonly denied: number;
    readonly failed: number;
}

/** 서버 API 마다의 사용량. API 이름 차례다 */
export const apiUsage = (calls: ReadonlyArray<{ readonly api: AuditedApi; readonly status: number }>): ReadonlyArray<ApiUsage> =>
{
    const rows = new Map<AuditedApi, { calls: number; denied: number; failed: number }>();

    for (const call of calls)
    {
        const row = rows.get(call.api) ?? { calls: 0, denied: 0, failed: 0 };
        const outcome = callOutcome(call.status);

        row.calls += 1;
        row.denied += outcome === "denied" ? 1 : 0;
        row.failed += outcome === "failed" ? 1 : 0;
        rows.set(call.api, row);
    }

    return [...rows].map(([api, row]) => ({ api, ...row })).sort(byName);
};
