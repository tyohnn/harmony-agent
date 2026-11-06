import { createHash } from "node:crypto";

import { apiUsage, appToolOf, conversationFor, developerSession, pseudonymTable, toolUsage, type ApiUsage, type AppConversation, type DeveloperSession, type Named, type NamedKind, type ToolCallFact, type ToolUsage } from "@os-playground/apps";
import type { SessionRecord } from "@os-playground/agents";

import { withGrants } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";

/**
 * 개발자 대시보드의 기록(9단계). 앱 개발자가 쌓인 대화에서 제 앱이 어떻게 쓰였는지 본다. 실행 중의 앱 API(7단계의 열쇠)와 따로 선다.
 *
 * ⚠ **범위는 실행 중과 같다.** 세션마다 그 앱이 지금 가진 권한으로 `conversationFor` 를 지난 메시지만 싣는다. 그 앱의 도구가 불리지 않은
 *    세션은 싣지 않는다. 동의를 거두면 대시보드의 범위도 그 자리에서 좁아진다.
 * ⚠ **사람과 에이전트의 이름은 기본으로 가명이다.** 다이제스트는 `KERNEL_PSEUDONYM_SECRET`(없으면 `KERNEL_APP_SECRET`)과 조직 · 앱 · 종류 ·
 *    번호로 짓는다. 그래서 같은 앱의 기록에서는 같은 사람이 늘 같은 가명이고, 다른 앱과는 이어 볼 수 없다. 비밀이 없으면 번호를 아는 쪽은
 *    가명을 되짚을 수 있으니, 배포한 서버는 비밀을 넣는다.
 * ⚠ 쓰임새는 모델이 부른 도구(세션의 사건)와 화면이 부른 도구 · 서버 API(앱이 한 일)를 함께 센다.
 * ⚠ v0 은 부를 때마다 조직의 세션을 모두 읽는다. 세션이 많아지면 앱마다 쓰인 세션의 색인을 둔다.
 */
export interface DeveloperRecords
{
    readonly app_id: string;
    readonly scope: AppConversation["scope"];
    readonly pseudonymized: boolean;
    readonly sessions: ReadonlyArray<DeveloperSession>;
    readonly usage: { readonly tools: ReadonlyArray<ToolUsage>; readonly api: ReadonlyArray<ApiUsage> };
}

/**
 * 앱 하나에서만 이어지는 가명의 다이제스트. 개발자 기록의 가명과 화면이 부른 도구의 힌트(`openai/subject` · `openai/organization` ·
 * `openai/session`)가 같은 비밀 · 같은 방식으로 짓는다. 앱이 다르면 같은 사람도 다른 값이다.
 */
export const pseudonymDigest = (tenantId: string, appId: string, env: NodeJS.ProcessEnv = process.env): ((kind: NamedKind | "organization" | "session", id: string) => string) =>
{
    const secret = env.KERNEL_PSEUDONYM_SECRET ?? env.KERNEL_APP_SECRET ?? "";

    return (kind, id) => createHash("sha256").update(`${secret}\u0000${tenantId}\u0000${appId}\u0000${kind}\u0000${id}`).digest("hex");
};

/** 조직의 이름들. 사람(조직의 사람)과 에이전트(배포와 그 정의)다 */
const namesOf = async (config: KernelConfig): Promise<ReadonlyArray<Named>> =>
{
    const [members, instances, agents] = await Promise.all([config.store.listMembers(config.tenantId), config.store.listInstances(config.tenantId), config.store.listAgents(config.tenantId)]);

    return [
        ...members.flatMap((member): ReadonlyArray<Named> => (member.name === undefined ? [] : [{ kind: "person", id: member.userId, name: member.name }])),
        ...instances.map((instance): Named => ({ kind: "agent", id: instance.id, name: instance.name })),
        ...agents.map((agent): Named => ({ kind: "agent", id: agent.id, name: agent.config.name })),
    ];
};

const allSessions = async (config: KernelConfig): Promise<ReadonlyArray<SessionRecord>> =>
{
    const [open, archived] = await Promise.all([config.store.listSessions(config.tenantId), config.store.listSessions(config.tenantId, { archived: true })]);

    return [...open, ...archived].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
};

/**
 * 앱 하나의 개발자 기록. 설치하지 않은 앱은 `undefined` 다. 가명은 기본으로 켜고, `pseudonymize: false` 는 조직의 사람이 자기 화면에서만 쓴다.
 */
export const developerRecords = async (appId: string, options: { readonly pseudonymize?: boolean } = {}, config: KernelConfig, env: NodeJS.ProcessEnv = process.env): Promise<DeveloperRecords | undefined> =>
{
    const installed = await getApp(appId, config);

    if (installed === undefined)
    {
        return undefined;
    }

    const app = await withGrants(installed, config);
    const pseudonymize = options.pseudonymize ?? true;
    const [names, members, sessions, calls] = await Promise.all([namesOf(config), config.store.listMembers(config.tenantId), allSessions(config), config.store.listAppCalls(config.tenantId, { appId })]);
    const table = pseudonymTable(names, pseudonymDigest(config.tenantId, appId, env));
    const owner = members.find((member) => member.role === "owner")?.userId;
    const facts: Array<ToolCallFact> = [];
    const records: Array<DeveloperSession> = [];

    for (const session of sessions)
    {
        const entries = await config.store.readEvents(session.id);
        const events = entries.flatMap((entry) => (entry.kind === "event" ? [{ at: entry.at, event: entry.event }] : []));
        const conversation = conversationFor(app, events);
        const started = Date.parse(session.createdAt);
        const failed = new Set(events.flatMap(({ event }) => (event.kind === "tool.returned" && event.isError ? [event.toolUseId] : [])));

        for (const { at, event } of events)
        {
            const tool = event.kind === "tool.called" ? appToolOf(event.name) : undefined;

            if (event.kind === "tool.called" && tool?.appId === app.id)
            {
                facts.push({ sessionId: session.id, tool: tool.tool, source: "model", ok: !failed.has(event.toolUseId), at: started + at });
            }
        }

        if (conversation.messages.length > 0)
        {
            records.push(developerSession({
                sessionId: session.id,
                startedAt: session.createdAt,
                ...(owner === undefined ? {} : { personId: owner }),
                ...(session.instanceId === undefined ? {} : { agentId: session.instanceId }),
                messages: conversation.messages,
            }, table, pseudonymize));
        }
    }

    for (const call of calls)
    {
        if (call.api === "widget.tool" && call.sessionId !== undefined && call.detail?.tool !== undefined)
        {
            facts.push({ sessionId: call.sessionId, tool: call.detail.tool, source: "widget", ok: call.status < 400 && call.detail.outcome !== "error", at: Date.parse(call.at) });
        }
    }

    return {
        app_id: app.id,
        scope: conversationFor(app, []).scope,
        pseudonymized: pseudonymize,
        sessions: records,
        usage: { tools: toolUsage(facts), api: apiUsage(calls.filter((call) => call.api !== "widget.tool")) },
    };
};
