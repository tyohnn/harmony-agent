import type { AppMessage } from "./conversation";
import type { DeveloperSession } from "./records";

/**
 * 콘솔의 공유된 세션(7d-3). 「개발자에게 대화 공유」를 켠 조직의 대화를 개발자가 읽고 거른다. 대화는 개발자 기록(9단계)과 같은 모양이고,
 * 사람과 에이전트는 가명이며 범위는 앱의 `conversation.read` 동의가 정한다.
 *
 * ⚠ 조직은 이름이 아니라 앱마다 다른 가명(`org`)으로만 선다. 같은 앱의 대화끼리는 같은 조직을 묶어 볼 수 있지만 다른 앱과는 잇지 못한다.
 */
export interface SharedSession extends DeveloperSession
{
    readonly org: string;
}

export interface ConversationFilter
{
    /** 이 도구를 호출한 세션만 */
    readonly tool?: string;
    /** 도구가 실패한 세션만 */
    readonly failedOnly?: boolean;
    /** 사용자 메시지 · 답 · 도구의 입출력 가운데 이 텍스트가 든 세션만(대소문자를 가리지 않는다) */
    readonly query?: string;
}

export interface ConversationInsights
{
    readonly sessions: number;
    readonly orgs: number;
    readonly userTurns: number;
    readonly toolCalls: number;
    readonly failedCalls: number;
    /** 공유된 세션에서 도구마다 호출된 수와 실패한 수. 많이 호출된 턴이다 */
    readonly tools: ReadonlyArray<{ readonly tool: string; readonly calls: number; readonly failures: number }>;
    /** 세션마다 사람의 첫 메시지. 최근 세션이 앞이다 */
    readonly firstPrompts: ReadonlyArray<{ readonly sessionId: string; readonly org: string; readonly text: string }>;
}

const textOf = (message: AppMessage): string =>
    message.role === "tool" ? `${message.tool} ${JSON.stringify(message.input)} ${message.output ?? ""}` : message.text;

const failed = (message: AppMessage): boolean => message.role === "tool" && message.is_error === true;

export const filterSessions = (sessions: ReadonlyArray<SharedSession>, filter: ConversationFilter): ReadonlyArray<SharedSession> =>
{
    const query = filter.query?.trim().toLowerCase() ?? "";

    return sessions.filter((session) =>
        (filter.tool === undefined || filter.tool === "" || session.messages.some((message) => message.role === "tool" && message.tool === filter.tool))
        && (filter.failedOnly !== true || session.messages.some(failed))
        && (query === "" || session.messages.some((message) => textOf(message).toLowerCase().includes(query))));
};

export const conversationInsights = (sessions: ReadonlyArray<SharedSession>): ConversationInsights =>
{
    const messages = sessions.flatMap((session) => session.messages);
    const tools = new Map<string, { calls: number; failures: number }>();

    for (const message of messages)
    {
        if (message.role === "tool")
        {
            const row = tools.get(message.tool) ?? { calls: 0, failures: 0 };

            row.calls += 1;
            row.failures += failed(message) ? 1 : 0;
            tools.set(message.tool, row);
        }
    }

    const recent = [...sessions].sort((left, right) => right.started_at.localeCompare(left.started_at));

    return {
        sessions: sessions.length,
        orgs: new Set(sessions.map((session) => session.org)).size,
        userTurns: messages.filter((message) => message.role === "user").length,
        toolCalls: messages.filter((message) => message.role === "tool").length,
        failedCalls: messages.filter(failed).length,
        tools: [...tools].map(([tool, row]) => ({ tool, ...row })).sort((left, right) => right.calls - left.calls || left.tool.localeCompare(right.tool)),
        firstPrompts: recent.flatMap((session) =>
        {
            const first = session.messages.find((message) => message.role === "user");

            return first === undefined || first.role !== "user" ? [] : [{ sessionId: session.session_id, org: session.org, text: first.text }];
        }),
    };
};
