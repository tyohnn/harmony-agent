import { audienceSeesChannel, CHANNEL_MESSAGE_LIMIT, channelOfKey, channelWriteVerdict, RELAY_LIMIT, sameChannel, SUMMARY_PATH, SUMMARY_TOKEN_LIMIT, summaryVerdict, type ChannelMessage, type ChannelScope, type WriteVerdict } from "@os-playground/agents";
import { Schema } from "effect";

import { rangeOfSession } from "../access";
import { listSessions } from "../catalog";
import { coordinatorThreadsOf, memberChannel, memberChannels, openThreadFor, rootLine, threadLines, type ChannelInfo } from "../channel-context";
import { coordinatorReplies } from "../channel-thread";
import { UNSTAFFED_NAME } from "../channels";
import type { KernelConfig } from "../config";
import { listSpace, writeDriveFile } from "../drive";
import { spaceId } from "./drive";
import { defineTool, type SystemTool, type ToolCaller, type ToolOutcome } from "./registry";
import { relayMark, relayOrStop } from "./relay-chain";

/**
 * 채널의 시스템 도구 넷(10c). 7단계의 읽기 API 를 에이전트에게 연 것과, 코디네이터가 일을 넘기고 채널 요약을 고치는 도구다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * - `channel.read` · `channel.search`: 배포가 구성원인 채널만 읽고 찾는다. 채널을 비우면 구성원인 채널의 목록을 돌려준다. `channel.search` 는 그 채널
 *   드라이브 공간의 파일 경로도 찾고, 그 공간에 공유받은 파일은 주인 공간의 번호 · 이름 · 권한(`shared`)과 함께 돌려준다. 파일은 드라이브 API 를 그
 *   세션의 자격으로 불러 받으므로 그 대화의 청중이 읽지 못하는 파일은 서지 않는다(공유 판정 그대로, 2026-11-06).
 * - `thread.open` · `summary.update`: 코디네이터만 받는다(`access: "coordinator"`). 어느 채널을 맡았는지는 부를 때마다 그 채널의
 *   코디네이터인지로 다시 판정한다. 팀장이 프로젝트 채널의 요약을 고치려 하면 거절한다.
 * - `thread.open` 이 보내는 위임장도 에이전트끼리 전하는 말이라 사슬을 센다(10c-4, `relay-chain.ts`). 세지 않으면 채널 세션이 받은 말마다
 *   새 스레드를 열어 고리를 끊지 못한다.
 *
 * ⚠ **구성원이 아닌 채널은 거절이 아니라 「찾지 못했다」로 답한다.** 남의 채널이 있다는 것도 알리지 않는다. 드라이브 도구와 같다.
 * ⚠ **에이전트는 그 대화를 보는 사람이 볼 수 없는 채널을 꺼내지 않는다(12b).** 구성원인 채널 가운데서도 그 세션의 청중이 함께 볼 수 있는
 *    채널만 읽고 찾는다(`audienceSeesChannel`): 채널의 스레드와 채널 세션은 그 채널과 공개 채널, DM 은 그 사람이 볼 수 있는 채널, 사람 없이
 *    도는 세션은 공개 채널이다. 범위 밖의 채널도 「찾지 못했다」로 답한다.
 * ⚠ **지금 대화의 청중보다 넓은 채널에는 쓰지 않는다(12b 의 쓰기 쪽).** 비공개 채널의 차례는 공개 채널을 읽을 수는 있어도 거기에 스레드를 열거나
 *    요약을 고치지 못한다(`widerThanAudience`, 도메인의 `channelWriteVerdict`). 읽을 수 있는 채널이라 「찾지 못했다」가 아니라 그 까닭을 알린다.
 *    DM 의 차례는 DM 을 연 사람이 구성원인 채널이면 쓰기 전에 그 사람에게 묻고(`widensChannel`, 2026-11-06) 허락받은 호출(`approved`)만 쓴다.
 * ⚠ **요약은 2천 토큰(어림)을 넘으면 쓰지 않는다.** 덧붙이지 않고 고쳐 쓰는 지금 상태라서, 넘치면 코디네이터가 끝난 일을 빼고 줄인다.
 *    판은 드라이브 API 로 세션의 자격(`session_actor`)으로 남긴다.
 * ⚠ 코디네이터가 사람에게 보고하는 `inbox.report` 는 받은편지함 묶음(`./inbox.ts`)에, 이미 있는 스레드와 코디네이터 사이에서 말을
 *    전하는 `thread.send` · `coordinator.send` 는 전하기 묶음(`./relay.ts`)에 있다.
 * ⚠ 도구의 답은 모델이 사람에게 옮기는 글이라 해요체로 쓴다. 설명은 모델이 읽는 글이라 평서체다.
 */
const CHANNEL = /^(team|project):[^\s:]+$/;

export const channel = Schema.String.check(Schema.isPattern(CHANNEL)).annotate({
    description: "채널 번호. 팀 채널은 `team:<팀 번호>`, 프로젝트 채널은 `project:<프로젝트 번호>` 다. 그 채널의 드라이브 공간 번호와 같다. channel_read 를 채널 없이 불러 알아낸다",
});

export const ok = (data: Readonly<Record<string, unknown>>): ToolOutcome => ({ ok: true, data });

export const fail = (message: string): ToolOutcome => ({ ok: false, message });

export const NO_CHANNEL = "그 채널을 찾지 못했어요. 없는 채널이거나, 이 에이전트가 구성원이 아니거나, 이 대화를 보는 사람이 볼 수 없는 채널이에요. channel_read 를 채널 없이 불러 읽을 수 있는 채널을 보세요.";
export const NO_THREAD = "그 스레드를 찾지 못했어요. channel_read 로 채널 본문을 읽어 메시지 번호를 확인해 주세요.";
/**
 * 거절 글이 코디네이터를 부르는 이름. 거절 글은 모델이 거의 그대로 사람에게 옮기는 화면 글이라 채널의 역할 이름을 쓴다.
 * 팀 채널은 팀장, 프로젝트 채널은 코디네이터다(2026-11-06 에 「진행 담당」에서 바꿨다).
 */
export const roleOf = (scope: ChannelScope): string => (scope.kind === "team" ? "팀장" : "코디네이터");

/** 역할 이름에 받침에 맞는 조사를 붙인다. 팀장은 받침이 있고 코디네이터는 없다 */
export const roleWith = (scope: ChannelScope, particle: "이" | "은"): string =>
    scope.kind === "team" ? `팀장${particle}` : `코디네이터${particle === "이" ? "가" : "는"}`;

/** 그 채널의 코디네이터가 아닌 배포가 코디네이터의 도구를 부르면 */
export const notCoordinator = (scope: ChannelScope): string => `이 채널의 ${roleOf(scope)}만 쓸 수 있는 도구예요.`;
export const WIDER_CHANNEL = "이 채널은 지금 대화보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 그 채널에서 다시 부탁해 주세요.";
const CONFLICT = "그 사이 다른 이가 요약을 고쳤어요. drive_read 로 지금 판을 읽고, 그 판 번호를 baseVersion 으로 주어 다시 써 주세요.";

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

/** 그 배포가 구성원인 채널 가운데 그 세션의 청중이 함께 볼 수 있는 채널 */
export const reachable = async (caller: ToolCaller, config: KernelConfig): Promise<ReadonlyArray<ChannelInfo>> => inRange(await memberChannels(caller.instanceId, config), caller, config);

/** 모델이 넘긴 채널을 그 배포가 구성원이고 그 세션의 청중이 함께 볼 수 있는 채널로 찾는다 */
export const reach = async (key: string, caller: ToolCaller, config: KernelConfig): Promise<ChannelInfo | undefined> =>
{
    const scope: ChannelScope | undefined = channelOfKey(key);
    const info = scope === undefined ? undefined : await memberChannel(scope, caller.instanceId, config);

    return info === undefined ? undefined : (await inRange([info], caller, config))[0];
};

/** 그 배포가 코디네이터인 채널을 찾는다. 코디네이터의 도구가 물을지 정하기 전에 쓴다 */
export const coordinated = async (key: string, caller: ToolCaller, config: KernelConfig): Promise<ChannelInfo | undefined> =>
{
    const info = await reach(key, caller, config);

    return info?.coordinator?.instanceId === caller.instanceId ? info : undefined;
};

/** 그 채널에 쓰는 것이 지금 대화의 청중 안인지, DM 을 연 사람에게 물을 자리인지, 거절할 자리인지. 세션을 찾지 못하면 거절한다 */
const verdictOf = async (info: ChannelInfo, caller: ToolCaller, config: KernelConfig): Promise<WriteVerdict> =>
{
    const range = await rangeOfSession(caller.sessionId, config);

    return range === undefined ? "wider" : channelWriteVerdict(range.audience, info.scope, range.roster);
};

/**
 * 그 채널에 쓰는 것을 막는가(12b 의 쓰기 쪽). 스레드를 열고 말을 전하고 요약을 고치는 도구가 쓰기 전에 잰다. 비공개 채널의 차례가 공개 채널에
 * 쓰면 그 채널에서 들은 것이 더 많은 사람에게 옮겨진다. DM 의 차례는 DM 을 연 사람이 허락한 호출(`approved`)이면 막지 않는다(2026-11-06)
 */
export const widerThanAudience = async (info: ChannelInfo, caller: ToolCaller, config: KernelConfig): Promise<boolean> =>
{
    const verdict = await verdictOf(info, caller, config);

    return verdict === "wider" || (verdict === "ask" && caller.approved !== true);
};

/** 그 채널에 쓰기 전에 DM 을 연 사람에게 물어야 하는가. 쓰는 도구의 `widens` 가 부른다 */
export const widensChannel = async (info: ChannelInfo, caller: ToolCaller, config: KernelConfig): Promise<boolean> => (await verdictOf(info, caller, config)) === "ask";

/** 승인 카드에 보일 말의 앞부분 */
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

export const channelRead = defineTool({
    name: "channel.read",
    description: "채널을 차례대로 읽는다. channel 을 비우면 이 에이전트가 구성원이고 이 대화를 보는 사람이 볼 수 있는 채널(번호 · 이름 · 코디네이터 · 내 역할)을 돌려준다. channel 을 주면 본문 메시지(번호 · 시각 · 쓴 이 · 글 · 스레드에서 답한 에이전트)를 오래된 것부터 한 쪽씩 돌려주고, thread 에 메시지 번호를 주면 그 스레드의 말(처음 말 · 사람의 말 · 에이전트의 답)을 돌려준다. from 을 비우면 가장 최근 쪽이고, earlier 로 앞쪽을 읽는다.",
    input: Schema.Struct({
        channel: Schema.optionalKey(channel),
        thread: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "스레드의 뿌리 메시지 번호" })),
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
            const root = await config.store.getChannelMessage(config.tenantId, input.thread);

            if (root === undefined || !sameChannel(root.channel, info.scope))
            {
                return fail(NO_THREAD);
            }

            const lines = [rootLine(root, info), ...await threadLines(root, info, config)];
            const { items, ...position } = slice(lines, input.from, limit);

            return ok({ channel: info.key, thread: root.id, total: lines.length, ...position, lines: items.map((line) => ({ at: line.at, who: line.who, role: line.role, text: clipped(line.text) })) });
        }

        const messages = await config.store.listChannelMessages(config.tenantId, info.scope);
        const { items, ...position } = slice(messages, input.from, limit);
        const [threads, coordinator] = await Promise.all([listSessions(config, { threadIds: items.map((message) => message.id) }), coordinatorThreadsOf(info, config)]);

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
                        .map((session) => ({ agent: session.instanceId === undefined ? UNSTAFFED_NAME : (info.names.get(session.instanceId) ?? "지운 배포"), status: session.status, last: clipped(session.summary, 300) })),
                    // ⚠ 코디네이터는 그 스레드의 말을 채널 세션에서 받는다(10c-5). 그 줄도 스레드에서 답한 이로 선다
                    ...coordinatorReplies(info, coordinator, message.id).map((reply) => ({ agent: reply.name, status: reply.status, last: clipped(reply.summary, 300) })),
                ],
            })),
        });
    },
});

const snippet = (text: string, query: string): string =>
{
    const at = text.toLowerCase().indexOf(query.toLowerCase());
    const start = Math.max(at - 60, 0);

    return `${start > 0 ? "…" : ""}${text.slice(start, start + 200)}${start + 200 < text.length ? "…" : ""}`;
};

const SEARCH_LIMIT = 30;

export const channelSearch = defineTool({
    name: "channel.search",
    description: "이 에이전트가 구성원인 채널에서 본문 메시지의 글과 스레드 세션의 제목, 그 채널 드라이브 공간의 파일 경로를 찾는다(대소문자를 가리지 않는 부분 일치). channel 을 주면 그 채널에서만 찾는다. 최근 것부터 돌려주고, 메시지 · 스레드는 메시지 번호 · 채널 · 시각 · 쓴 이 · 찾은 글 둘레를, 파일(match: file)은 채널 · 고친 시각 · 공간 번호(space) · 경로를 싣는다. 다른 공간에서 공유받은 파일은 shared(주인 공간의 번호 space · 이름 · 권한 view/edit)가 붙고 space 가 주인 공간이다. 파일은 drive_read 의 space · path 에 그대로 주어 읽는다. 스레드의 전체는 channel_read 에 thread 를 주어 읽는다.",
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
            const sessions = await config.store.listSessions(config.tenantId, { threadIds: messages.map((message) => message.id) });
            const byMessage = messages.filter((message) => message.text.toLowerCase().includes(needle))
                .map((message) => ({ match: "message" as const, channel: info.key, name: info.name, messageId: message.id, at: message.at, author: authorName(message, info), text: snippet(message.text, input.query) }));
            const byThread = sessions.flatMap((session) =>
            {
                const title = session.title ?? session.header.prompt;
                const root = messages.find((message) => message.id === session.threadId);

                return root === undefined || !title.toLowerCase().includes(needle)
                    ? []
                    : [{ match: "thread" as const, channel: info.key, name: info.name, messageId: root.id, at: session.createdAt, author: session.instanceId === undefined ? UNSTAFFED_NAME : (info.names.get(session.instanceId) ?? "지운 배포"), text: snippet(title, input.query) }];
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

export const threadOpen = defineTool({
    name: "thread.open",
    description: `코디네이터가 이 채널의 에이전트 구성원에게 새 일을 넘긴다. 채널 본문에 \`@구성원 제목\` 메시지를 코디네이터의 이름으로 남기고, 그 아래 스레드에서 그 구성원의 세션을 brief(위임장)를 첫 말로 연다. 구성원은 브리핑과 함께 일을 받고 결과를 그 스레드에 답하며, 스레드가 끝나면 커널이 그날 일지에 한 줄을 적는다. 이미 있는 스레드에 말을 더하려면 thread_send 를 쓴다. 에이전트끼리 전하는 말은 사람의 말 하나 뒤에 ${RELAY_LIMIT}번까지다.`,
    input: Schema.Struct({
        channel,
        member: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "일을 받을 에이전트 구성원의 이름(channel_read 의 채널 목록과 본문에서 보이는 이름)" }),
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({ description: "본문에 남길 한 줄 제목" }),
        brief: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(CHANNEL_MESSAGE_LIMIT)).annotate({ description: "위임장. 무엇을 왜 하는지, 끝난 모양, 참고할 파일을 적는다" }),
    }),
    access: "coordinator",
    readOnly: false,
    widens: async (input, caller, config) =>
    {
        const info = await coordinated(input.channel, caller, config);

        return info === undefined || !await widensChannel(info, caller, config)
            ? undefined
            : { widening: { place: "channel", name: info.name, message: preview(`@${input.member} ${input.title}\n${input.brief}`) }, refusal: WIDER_CHANNEL };
    },
    run: async (input, caller, config) =>
    {
        const info = await reach(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (info.coordinator === undefined || info.coordinator.instanceId !== caller.instanceId)
        {
            return fail(notCoordinator(info.scope));
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        const member = info.roster.find((each) => each.name === input.member.trim() || each.instanceId === input.member.trim());

        if (member === undefined)
        {
            return fail(`그 구성원을 찾지 못했어요. 이 채널의 에이전트 구성원은 ${info.roster.map((each) => each.name).join(" · ") || "아직 없어요"}예요.`);
        }

        if (member.instanceId === caller.instanceId)
        {
            return fail("자기에게는 일을 넘길 수 없어요. 다른 구성원을 골라 주세요.");
        }

        const relay = await relayOrStop(caller, config);

        if (!relay.ok)
        {
            return fail(relay.message);
        }

        const opened = await openThreadFor(info, info.coordinator, member, {
            title: input.title,
            brief: input.brief,
            relay: relayMark("thread.open", info.coordinator, caller, relay.chain),
            ...(relay.options === undefined ? {} : { options: relay.options }),
        }, config);

        if (opened === undefined || opened.replied.kind === "missing" || opened.replied.kind === "nobody")
        {
            return fail("스레드를 열지 못했어요. 구성원의 배포가 남아 있는지 확인해 주세요.");
        }

        return opened.replied.kind === "invalid"
            ? fail("위임장이 비었거나 너무 길어요. 2만 자 안으로 적어 주세요.")
            : ok({ channel: info.key, messageId: opened.messageId, member: member.name, sessionId: opened.replied.sessionId });
    },
});

export const summaryUpdate = defineTool({
    name: "summary.update",
    description: `코디네이터가 채널 요약(${SUMMARY_PATH})을 통째로 고쳐 쓴다. 요약은 브리핑에 늘 들어가는 지금 상태다: 목표 · 진행 중인 일 · 결정 · 열린 질문과 최근 며칠의 일지 · 최근 스레드의 한 줄 색인. 덧붙이지 말고 고쳐 쓰며, 끝난 일은 빼고 일지(.channel/요약/<날짜>.md)에만 남긴다. 어림 ${SUMMARY_TOKEN_LIMIT.toLocaleString("en-US")} 토큰을 넘으면 쓰지 않고 거절한다. baseVersion 을 주면 그 사이 남이 고친 요약은 덮지 않는다.`,
    input: Schema.Struct({
        channel,
        content: Schema.String.annotate({ description: "요약의 새 내용 전체(마크다운)" }),
        baseVersion: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "읽은 판 번호. 처음 쓰는 요약은 0" })),
    }),
    access: "coordinator",
    readOnly: false,
    widens: async (input, caller, config) =>
    {
        const info = await coordinated(input.channel, caller, config);

        return info === undefined || !await widensChannel(info, caller, config) ? undefined : { widening: { place: "channel", name: info.name, file: SUMMARY_PATH }, refusal: WIDER_CHANNEL };
    },
    run: async (input, caller, config) =>
    {
        const info = await reach(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (info.coordinator === undefined || info.coordinator.instanceId !== caller.instanceId)
        {
            return fail(notCoordinator(info.scope));
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        const verdict = summaryVerdict(input.content);

        if (verdict.kind === "too_long")
        {
            return fail(`요약이 너무 길어요. 지금 약 ${verdict.tokens.toLocaleString("en-US")}토큰이고 상한은 ${verdict.limit.toLocaleString("en-US")}토큰이에요. 끝난 일과 지난 스레드의 상세는 빼고(그날 일지와 채널의 대화에 남아 있어요) 줄여서 다시 써 주세요.`);
        }

        const written = await writeDriveFile(
            info.scope,
            { path: SUMMARY_PATH, content: input.content, ...(input.baseVersion === undefined ? {} : { baseVersion: input.baseVersion }) },
            { type: "session_actor", sessionId: caller.sessionId },
            config,
        );

        switch (written?.kind)
        {
            case "written":
                return ok({ channel: info.key, path: SUMMARY_PATH, version: written.version.version, tokens: verdict.tokens });
            case "unchanged":
                return ok({ channel: info.key, path: SUMMARY_PATH, unchanged: true, tokens: verdict.tokens });
            case "conflict":
                return fail(CONFLICT);
            default:
                return fail("요약을 쓰지 못했어요. 이 채널의 드라이브 공간에 쓸 수 있는지 drive_list 로 확인해 주세요.");
        }
    },
});

export const CHANNEL_TOOLS: ReadonlyArray<SystemTool> = [channelRead, channelSearch, threadOpen, summaryUpdate];
