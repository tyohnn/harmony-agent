import { audienceSeesChannel, channelOfKey, channelRole, channelWriteVerdict, sameChannel, type ChannelMessage, type ChannelScope, type WriteVerdict } from "@os-playground/agents";
import { Schema } from "effect";

import { rangeOfSession } from "../access";
import { listSessions } from "../catalog";
import { coordinatorThreadsOf, memberChannel, memberChannels, sessionLines, timelineOf, type ChannelInfo } from "../channel-context";
import { coordinatorReplies } from "../channel-thread";
import { UNSTAFFED_NAME } from "../channels";
import type { KernelConfig } from "../config";
import { listSpace, writeDriveFile } from "../drive";
import { isWorkSession, workSessionOf } from "../work-sessions";
import { spaceId } from "./drive";
import { defineTool, type SystemTool, type ToolCaller, type ToolOutcome } from "./registry";

/**
 * 프로젝트의 대화를 읽는 시스템 도구 둘(10c). 7단계의 읽기 API 를 에이전트에게 연 것이다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * - `project.read` · `project.search`(2026-11-18 에 `channel.*` 에서 이름을 바꿨다): 고용한 에이전트가 구성원인 프로젝트만 읽고 찾는다.
 *   프로젝트의 대화는 사람이 코디네이터에게 한 말(채널 본문)이고, 스레드는 세션 하나의 전체 대화다. 팀 채널은 2026-11-20 에 걷어 그 번호(`team:`)는
 *   꼴에서 막는다. 입력의 칸 이름 `channel` 은 그대로 둔다(`plan.*` · `thread.open` · `agent.list` 가 같은 칸을 쓰고, 녹화의 모델 입력도 그 이름이다).
 *   채널을 비우면 구성원인 채널의 목록을 돌려준다. `project.search` 는 그 채널
 *   드라이브 공간의 파일 경로도 찾고, 그 공간에 공유받은 파일은 주인 공간의 번호 · 이름 · 권한(`shared`)과 함께 돌려준다. 파일은 드라이브 API 를 그
 *   세션의 자격으로 호출해 받으므로 그 세션의 청중이 읽지 못하는 파일은 서지 않는다(공유 판정 그대로, 2026-11-06).
 * - 채널 요약을 고치던 `summary.update` 는 걷었다(2026-11-06). 채널의 핵심 메모리(`memory/MEMORY.md`)는 코디네이터가 메모리 도구로 고친다(`./memory.ts`).
 *
 * ⚠ **구성원이 아닌 채널은 거절이 아니라 「찾지 못했다」로 답한다.** 남의 채널이 있다는 것도 알리지 않는다. 드라이브 도구와 같다.
 * ⚠ **에이전트는 그 세션을 보는 사람이 볼 수 없는 채널을 꺼내지 않는다(12b).** 구성원인 채널 가운데서도 그 세션의 청중이 함께 볼 수 있는
 *    채널만 읽고 찾는다(`audienceSeesChannel`): 채널의 스레드와 채널 세션은 그 채널과 공개 채널, DM 은 그 사람이 볼 수 있는 채널, 사람 없이
 *    실행되는 세션은 공개 채널이다. 범위 밖의 채널도 「찾지 못했다」로 답한다.
 * ⚠ **지금 세션의 청중보다 넓은 채널에는 쓰지 않는다(12b 의 쓰기 쪽).** 비공개 채널의 턴은 공개 채널을 읽을 수는 있어도 거기에 스레드를 열거나
 *    말을 전하지 못한다(`widerThanAudience`, 도메인의 `channelWriteVerdict`). 읽을 수 있는 채널이라 「찾지 못했다」가 아니라 그 이유를 알린다. 사람에게 묻고 쓰던 DM 의 길은 걷었다(2026-11-17).
 * ⚠ 스레드를 여는 `thread.open` 은 제 파일(`./thread-open.ts`)에 있고, 이 파일의 채널 찾기와 쓰기 판정을 함께 쓴다.
 * ⚠ 이미 있는 스레드와 코디네이터 사이에서 말을 전하는 `thread.send` · `coordinator.send` 는 전하기 묶음(`./relay.ts`)에 있다.
 * ⚠ 도구의 답은 모델이 사람에게 옮기는 글이라 해요체로 쓴다. 설명은 모델이 읽는 글이라 평서체다.
 */
const CHANNEL = /^project:[^\s:]+$/;

export const channel = Schema.String.check(Schema.isPattern(CHANNEL)).annotate({
    description: "프로젝트 번호. `project:<프로젝트 번호>` 다. 그 드라이브 공간 번호와 같다. project_read 를 channel 없이 호출해 알아낸다",
});

export const ok = (data: Readonly<Record<string, unknown>>): ToolOutcome => ({ ok: true, data });

export const fail = (message: string): ToolOutcome => ({ ok: false, message });

export const NO_CHANNEL = "그 프로젝트를 찾지 못했어요. 없는 프로젝트이거나, 이 에이전트가 구성원이 아니거나, 이 세션을 보는 사람이 볼 수 없는 프로젝트예요. project_read 를 channel 없이 호출해 읽을 수 있는 프로젝트를 보세요.";
export const NO_THREAD = "그 스레드를 찾지 못했어요. project_read 로 프로젝트의 스레드 목록(threads)을 읽어 스레드 번호를 확인해 주세요.";
/**
 * 거절 글이 코디네이터를 멘션하는 이름. 거절 글은 모델이 거의 그대로 사람에게 옮기는 화면 글이라 채널의 역할 이름을 쓴다.
 * 프로젝트 채널은 코디네이터다(2026-11-06 에 「진행 담당」 · 「팀장」에서 바꿨다, 도메인의 `channelRole`). 「팀 코디네이터」는 2026-11-20 에 팀과 함께 걷었다.
 */
export const roleOf = (scope: ChannelScope): string => channelRole(scope.kind);

/**
 * 역할 이름에 받침에 맞는 조사를 붙인다. 「이」 자리에는 「이 · 가」, 「은」 자리에는 「은 · 는」 가운데 맞는 것이 선다.
 * 지금의 이름(코디네이터)은 받침이 없어 「가」 · 「는」이다.
 */
export const roleWith = (scope: ChannelScope, particle: "이" | "은"): string =>
{
    const role = roleOf(scope);
    const last = role.charCodeAt(role.length - 1);
    const batchim = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0;

    return particle === "이" ? `${role}${batchim ? "이" : "가"}` : `${role}${batchim ? "은" : "는"}`;
};

/** 그 채널의 코디네이터가 아닌 고용한 에이전트가 코디네이터의 도구를 호출하면 */
export const notCoordinator = (scope: ChannelScope): string => `이 채널의 ${roleOf(scope)}만 쓸 수 있는 도구예요.`;
export const WIDER_CHANNEL = "이 채널은 지금 세션보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 그 채널에서 다시 부탁해 주세요.";

const TEXT_LIMIT = 2_000;

const clipped = (text: string, limit: number = TEXT_LIMIT): string => (text.length > limit ? `${text.slice(0, limit)}…` : text);

const authorName = (message: ChannelMessage, info: ChannelInfo): string =>
    info.names.get(message.author.type === "user" ? message.author.userId : message.author.instanceId) ?? "사람";

/** 그 세션의 청중이 함께 볼 수 있는 채널만 남긴다. 세션을 찾지 못하면 아무것도 남기지 않는다 */
const inRange = async (channels: ReadonlyArray<ChannelInfo>, caller: ToolCaller, config: KernelConfig): Promise<ReadonlyArray<ChannelInfo>> =>
{
    const range = await rangeOfSession(caller.sessionId, config);

    return range === undefined ? [] : channels.filter((info) => audienceSeesChannel(range.audience, info.scope, range.roster));
};

/** 그 고용한 에이전트가 구성원인 채널 가운데 그 세션의 청중이 함께 볼 수 있는 채널 */
export const reachable = async (caller: ToolCaller, config: KernelConfig): Promise<ReadonlyArray<ChannelInfo>> => inRange(await memberChannels(caller.instanceId, config), caller, config);

/** 모델이 넘긴 채널을 그 고용한 에이전트가 구성원이고 그 세션의 청중이 함께 볼 수 있는 채널로 찾는다 */
export const reach = async (key: string, caller: ToolCaller, config: KernelConfig): Promise<ChannelInfo | undefined> =>
{
    const scope: ChannelScope | undefined = channelOfKey(key);
    const info = scope === undefined ? undefined : await memberChannel(scope, caller.instanceId, config);

    return info === undefined ? undefined : (await inRange([info], caller, config))[0];
};

/** 그 고용한 에이전트가 코디네이터인 채널을 찾는다. 코디네이터의 도구가 물을지 정하기 전에 쓴다 */
export const coordinated = async (key: string, caller: ToolCaller, config: KernelConfig): Promise<ChannelInfo | undefined> =>
{
    const info = await reach(key, caller, config);

    return info?.coordinator?.instanceId === caller.instanceId ? info : undefined;
};

/** 그 채널에 쓰는 것이 지금 세션의 청중 안인지. 세션을 찾지 못하면 거절한다 */
const verdictOf = async (info: ChannelInfo, caller: ToolCaller, config: KernelConfig): Promise<WriteVerdict> =>
{
    const range = await rangeOfSession(caller.sessionId, config);

    return range === undefined ? "wider" : channelWriteVerdict(range.audience, info.scope, range.roster);
};

/**
 * 그 채널에 쓰는 것을 막는가(12b 의 쓰기 쪽). 스레드를 열고 말을 전하는 도구가 쓰기 전에 잰다. 비공개 채널의 턴이 공개 채널에
 * 쓰면 그 채널에서 들은 것이 더 많은 사람에게 옮겨진다. 도메인의 「묻기」(`ask`)는 물을 길이 없어 거절과 같다(DM 과 함께 걷었다, 2026-11-17)
 */
export const widerThanAudience = async (info: ChannelInfo, caller: ToolCaller, config: KernelConfig): Promise<boolean> => (await verdictOf(info, caller, config)) !== "covered";

/** 말의 앞부분 */
export const preview = (text: string): string => clipped(text, 200);

const PAGE = 20;
const PAGE_LIMIT = 50;

const page = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: PAGE_LIMIT })).annotate({ description: `한 번에 읽을 수. 기본 ${PAGE}, 많아야 ${PAGE_LIMIT}` });
const from = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "읽기 시작할 차례(0 부터). 비우면 가장 최근 것들을 읽는다" });

/** 차례대로 놓인 목록의 한 쪽. `from` 을 비우면 마지막 쪽이다 */
const slice = <T>(items: ReadonlyArray<T>, start: number | undefined, limit: number): { readonly from: number; readonly items: ReadonlyArray<T>; readonly earlier?: number; readonly later?: number } =>
{
    const begin = Math.min(start ?? Math.max(items.length - limit, 0), items.length);
    const end = Math.min(begin + limit, items.length);

    return {
        from: begin,
        items: items.slice(begin, end),
        ...(begin > 0 ? { earlier: Math.max(begin - limit, 0) } : {}),
        ...(end < items.length ? { later: end } : {}),
    };
};

export const projectRead = defineTool({
    name: "project.read",
    description: "프로젝트의 대화를 차례대로 읽는다. channel 을 비우면 이 에이전트가 구성원이고 이 세션을 보는 사람이 볼 수 있는 프로젝트(번호 · 이름 · 코디네이터 · 내 역할)를 돌려준다. 팀 채널도 함께 서고 같은 방법으로 읽는다. channel 에 프로젝트 번호를 주면 프로젝트의 대화, 곧 사람이 코디네이터에게 한 말(번호 · 시각 · 쓴 이 · 글 · 그 말의 스레드에서 답한 에이전트)을 오래된 것부터 한 쪽씩 돌려준다. 프로젝트의 스레드(일하는 세션: 번호 · 제목 · 에이전트 · 상태 · 마지막 답)도 threads 로 함께 돌려준다. thread 에 그 스레드 번호(thread_open · task_claim 이 돌려준 번호)를 더 주면 그 스레드, 곧 세션 하나의 전체 대화(처음 말 · 사람의 메시지 · 에이전트의 답)를 돌려준다. from 을 비우면 가장 최근 쪽이고, earlier 로 앞쪽을 읽는다.",
    input: Schema.Struct({
        channel: Schema.optionalKey(channel),
        thread: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "스레드 번호(일하는 세션의 번호)" })),
        from: Schema.optionalKey(from),
        limit: Schema.optionalKey(page),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        if (input.channel === undefined)
        {
            const channels = await reachable(caller, config);

            return ok({
                channels: channels.map((info) => ({
                    channel: info.key,
                    name: info.name,
                    kind: info.scope.kind,
                    coordinator: info.coordinator?.name ?? null,
                    role: info.coordinator?.instanceId === caller.instanceId ? "coordinator" : "member",
                })),
            });
        }

        const info = await reach(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        const limit = input.limit ?? PAGE;

        if (input.thread !== undefined)
        {
            // ⚠ 스레드는 프로젝트의 일하는 세션이다(2026-12-09 부터 뿌리 메시지 없이). 다른 프로젝트의 세션 · 채널 세션은 「찾지 못했다」다
            const place = await workSessionOf(input.thread, config);

            if (place === undefined || place.info.key !== info.key)
            {
                return fail(NO_THREAD);
            }

            const root: ChannelMessage = { id: place.record.id, tenantId: config.tenantId, channel: info.scope, author: { type: "user", userId: place.record.openedBy ?? "" }, text: "", at: place.record.createdAt };
            const lines = sessionLines(await timelineOf(place.record, config), root, info);
            const { items, ...position } = slice(lines, input.from, limit);

            return ok({ channel: info.key, thread: place.record.id, title: place.record.title ?? "", total: lines.length, ...position, lines: items.map((line) => ({ at: line.at, who: line.who, role: line.role, text: clipped(line.text) })) });
        }

        const messages = await config.store.listChannelMessages(config.tenantId, info.scope);
        const { items, ...position } = slice(messages, input.from, limit);
        const [threads, coordinator, work] = await Promise.all([listSessions(config, { threadIds: items.map((message) => message.id) }), coordinatorThreadsOf(info, config), workThreadsOf(info, config)]);

        return ok({
            channel: info.key,
            name: info.name,
            total: messages.length,
            ...position,
            messages: items.map((message) => ({
                id: message.id,
                at: message.at,
                author: authorName(message, info),
                text: clipped(message.text),
                threads: [
                    ...threads
                        .filter((session) => session.threadId === message.id)
                        .map((session) => ({ agent: session.instanceId === undefined ? UNSTAFFED_NAME : (info.names.get(session.instanceId) ?? "삭제한 에이전트"), status: session.status, last: clipped(session.summary, 300) })),
                    // ⚠ 코디네이터는 그 스레드의 말을 채널 세션에서 받는다(10c-5). 그 줄도 스레드에서 답한 이로 선다
                    ...coordinatorReplies(info, coordinator, message.id).map((reply) => ({ agent: reply.name, status: reply.status, last: clipped(reply.summary, 300) })),
                ],
            })),
            threads: work,
        });
    },
});

/** 그 프로젝트의 스레드(일하는 세션) 줄. 최근에 연 것이 뒤다 */
const workThreadsOf = async (info: ChannelInfo, config: KernelConfig): Promise<ReadonlyArray<Readonly<Record<string, unknown>>>> =>
{
    if (info.scope.kind !== "project")
    {
        return [];
    }

    const records = (await config.store.listSessions(config.tenantId, { projectId: info.scope.projectId })).filter(isWorkSession);
    const ids = new Set(records.map((record) => record.id));
    const summaries = (await listSessions(config, { projectId: info.scope.projectId })).filter((summary) => ids.has(summary.id));
    const openedAt = new Map(records.map((record) => [record.id, record.createdAt]));
    const sorted = [...summaries].sort((left, right) => (openedAt.get(left.id) ?? "").localeCompare(openedAt.get(right.id) ?? ""));

    return sorted.map((summary) => ({
        thread: summary.id,
        title: summary.title ?? "",
        agent: summary.instanceId === undefined ? UNSTAFFED_NAME : (info.names.get(summary.instanceId) ?? "삭제한 에이전트"),
        status: records.find((record) => record.id === summary.id)?.closure === undefined ? summary.status : "done",
        last: clipped(summary.summary, 300),
    }));
};

const snippet = (text: string, query: string): string =>
{
    const at = text.toLowerCase().indexOf(query.toLowerCase());
    const start = Math.max(at - 60, 0);

    return `${start > 0 ? "…" : ""}${text.slice(start, start + 200)}${start + 200 < text.length ? "…" : ""}`;
};

const SEARCH_LIMIT = 30;

export const projectSearch = defineTool({
    name: "project.search",
    description: "이 에이전트가 구성원인 프로젝트에서 사람이 코디네이터에게 한 말의 글과 스레드 세션의 제목, 그 드라이브 공간의 파일 경로를 찾는다(대소문자를 가리지 않는 부분 일치). channel 에 프로젝트 번호를 주면 그 프로젝트에서만 찾는다. 최근 것부터 돌려주고, 메시지는 메시지 번호 · channel · 시각 · 쓴 이 · 찾은 글 둘레를, 스레드(match: thread)는 스레드 번호(thread) · channel · 시각 · 에이전트 · 제목 둘레를, 파일(match: file)은 channel · 고친 시각 · 공간 번호(space) · 경로를 싣는다. 다른 공간에서 공유받은 파일은 shared(주인 공간의 번호 space · 이름 · 권한 view/edit)가 붙고 space 가 주인 공간이다. 파일은 drive_read 의 space · path 에 그대로 주어 읽는다. 스레드(세션 하나)의 전체 대화는 project_read 에 thread 를 주어 읽는다.",
    input: Schema.Struct({
        query: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "찾을 말" }),
        channel: Schema.optionalKey(channel),
        limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: SEARCH_LIMIT })).annotate({ description: `돌려줄 수. 기본 10, 많아야 ${SEARCH_LIMIT}` })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const scoped = input.channel === undefined ? undefined : await reach(input.channel, caller, config);

        if (input.channel !== undefined && scoped === undefined)
        {
            return fail(NO_CHANNEL);
        }

        const channels = scoped === undefined ? await reachable(caller, config) : [scoped];
        const needle = input.query.toLowerCase();
        const found = await Promise.all(channels.map(async (info) =>
        {
            const messages = await config.store.listChannelMessages(config.tenantId, info.scope);
            // ⚠ 스레드는 프로젝트의 일하는 세션이다(2026-12-09). 찾은 스레드는 그 번호(thread)로 project_read 에 준다
            const sessions = info.scope.kind === "project" ? (await config.store.listSessions(config.tenantId, { projectId: info.scope.projectId })).filter(isWorkSession) : [];
            const byMessage = messages.filter((message) => message.text.toLowerCase().includes(needle))
                .map((message) => ({ match: "message" as const, channel: info.key, name: info.name, messageId: message.id, at: message.at, author: authorName(message, info), text: snippet(message.text, input.query) }));
            const byThread = sessions.flatMap((session) =>
            {
                const title = session.title ?? session.header.prompt;

                return !title.toLowerCase().includes(needle)
                    ? []
                    : [{ match: "thread" as const, channel: info.key, name: info.name, thread: session.id, at: session.createdAt, author: session.instanceId === undefined ? UNSTAFFED_NAME : (info.names.get(session.instanceId) ?? "삭제한 에이전트"), text: snippet(title, input.query) }];
            });

            const files = await listSpace(info.scope, { type: "session_actor", sessionId: caller.sessionId }, config) ?? [];
            // ⚠ 공유받은 파일의 주소는 늘 (주인 공간, 경로)라서 space 에 주인 공간을 싣는다. 이 채널 공간에 같은 경로의 파일이 있어도 둘이 따로 선다
            const byFile = files.filter((file) => file.path.toLowerCase().includes(needle)).map((file) => ({
                match: "file" as const,
                channel: info.key,
                name: info.name,
                at: file.updatedAt,
                space: spaceId(file.shared?.owner ?? info.scope),
                path: file.path,
                ...(file.shared === undefined ? {} : { shared: { space: spaceId(file.shared.owner), name: file.shared.name, access: file.shared.access } }),
            }));

            return [...byMessage, ...byThread, ...byFile];
        }));
        const hits = found.flat().sort((left, right) => right.at.localeCompare(left.at)).slice(0, input.limit ?? 10);

        return ok({ query: input.query, hits });
    },
});

export const PROJECT_TOOLS: ReadonlyArray<SystemTool> = [projectRead, projectSearch];
