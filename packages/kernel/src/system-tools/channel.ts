import { audienceSeesChannel, CHANNEL_MESSAGE_LIMIT, channelOfKey, channelRole, channelWriteVerdict, RELAY_LIMIT, sameChannel, threadOpenPlan, type ChannelMessage, type ChannelScope, type ThreadOpenSeat, type WriteVerdict } from "@os-playground/agents";
import { speakerOf } from "@os-playground/session";
import { Schema } from "effect";

import { rangeOfSession } from "../access";
import { listSessions } from "../catalog";
import { coordinatorThreadsOf, memberChannel, memberChannels, openThreadFor, rootLine, threadLines, type ChannelInfo } from "../channel-context";
import { coordinatorReplies } from "../channel-thread";
import { UNSTAFFED_NAME } from "../channels";
import type { KernelConfig } from "../config";
import { openThreadFromDm } from "../dm-threads";
import { listSpace, writeDriveFile } from "../drive";
import { liveIn } from "../registry";
import { spaceId } from "./drive";
import { defineTool, type SystemTool, type ToolCaller, type ToolOutcome } from "./registry";
import { relayMark, relayOrStop, turnChain } from "./relay-chain";

/**
 * 채널의 시스템 도구 셋(10c). 7단계의 읽기 API 를 에이전트에게 연 것과, 코디네이터가 일을 넘기는 도구다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`).
 *
 * - `channel.read` · `channel.search`: 배포가 구성원인 채널만 읽고 찾는다. 채널을 비우면 구성원인 채널의 목록을 돌려준다. `channel.search` 는 그 채널
 *   드라이브 공간의 파일 경로도 찾고, 그 공간에 공유받은 파일은 주인 공간의 번호 · 이름 · 권한(`shared`)과 함께 돌려준다. 파일은 드라이브 API 를 그
 *   세션의 자격으로 불러 받으므로 그 대화의 청중이 읽지 못하는 파일은 서지 않는다(공유 판정 그대로, 2026-11-06).
 * - `thread.open`: 스레드를 여는 도구는 이것 하나다(2026-11-11, `dm.thread` 를 합쳤다). DM 세션과 코디네이터의 채널 세션에만 준다(`access: "opener"`).
 *   맡을 이(`member`)를 비우면 부른 에이전트 자신의 스레드이고(DM 은 `dm-threads.ts`, 채널은 본문에 제목을 남기고 그 아래 코디네이터의 스레드 세션),
 *   채우면 그 채널의 팀원에게 맡긴다. 판정은 도메인의 `threadOpenPlan` 이다. 맡길 때 어느 채널을 맡았는지는 부를 때마다 그 채널의 코디네이터인지로 다시 판정한다.
 * - 자기 스레드는 사람이 말한 차례에서만 연다. 스레드 끝 알림 · 시계가 깨운 차례에서 열면 스레드 끝 → 깨우기 → 새 스레드의 고리가 사람 없이 돈다.
 * - 채널 요약을 고치던 `summary.update` 는 걷었다(2026-11-06). 채널의 핵심 메모리(`memory/MEMORY.md`)는 코디네이터가 메모리 도구로 고친다(`./memory.ts`).
 * - `thread.open` 이 팀원에게 보내는 위임장도 에이전트끼리 전하는 말이라 사슬을 센다(10c-4, `relay-chain.ts`). 자기 스레드는 세지 않고 연 차례의 사슬을 그대로 싣는다.
 *   다른 에이전트에게 넘긴 것이 아니기 때문이다. 자기 스레드의 고리는 사슬이 아니라 「사람이 말한 차례에서만 연다」가 막는다. 전한 말 · 알림으로 깨운 차례는 열지 못한다.
 *
 * ⚠ **구성원이 아닌 채널은 거절이 아니라 「찾지 못했다」로 답한다.** 남의 채널이 있다는 것도 알리지 않는다. 드라이브 도구와 같다.
 * ⚠ **에이전트는 그 대화를 보는 사람이 볼 수 없는 채널을 꺼내지 않는다(12b).** 구성원인 채널 가운데서도 그 세션의 청중이 함께 볼 수 있는
 *    채널만 읽고 찾는다(`audienceSeesChannel`): 채널의 스레드와 채널 세션은 그 채널과 공개 채널, DM 은 그 사람이 볼 수 있는 채널, 사람 없이
 *    도는 세션은 공개 채널이다. 범위 밖의 채널도 「찾지 못했다」로 답한다.
 * ⚠ **지금 대화의 청중보다 넓은 채널에는 쓰지 않는다(12b 의 쓰기 쪽).** 비공개 채널의 차례는 공개 채널을 읽을 수는 있어도 거기에 스레드를 열거나
 *    말을 전하지 못한다(`widerThanAudience`, 도메인의 `channelWriteVerdict`). 읽을 수 있는 채널이라 「찾지 못했다」가 아니라 그 까닭을 알린다.
 *    DM 의 차례는 DM 을 연 사람이 구성원인 채널이면 쓰기 전에 그 사람에게 묻고(`widensChannel`, 2026-11-06) 허락받은 호출(`approved`)만 쓴다.
 * ⚠ 이미 있는 스레드와 코디네이터 사이에서 말을 전하는 `thread.send` · `coordinator.send` 는 전하기 묶음(`./relay.ts`)에 있다.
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
 * 팀 채널은 팀 코디네이터, 프로젝트 채널은 코디네이터다(2026-11-06 에 「진행 담당」 · 「팀장」에서 바꿨다, 도메인의 `channelRole`).
 */
export const roleOf = (scope: ChannelScope): string => channelRole(scope.kind);

/**
 * 역할 이름에 받침에 맞는 조사를 붙인다. 「이」 자리에는 「이 · 가」, 「은」 자리에는 「은 · 는」 가운데 맞는 것이 선다.
 * 지금의 두 이름(팀 코디네이터 · 코디네이터)은 받침이 없어 「가」 · 「는」이다.
 */
export const roleWith = (scope: ChannelScope, particle: "이" | "은"): string =>
{
    const role = roleOf(scope);
    const last = role.charCodeAt(role.length - 1);
    const batchim = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0;

    return particle === "이" ? `${role}${batchim ? "이" : "가"}` : `${role}${batchim ? "은" : "는"}`;
};

/** 그 채널의 코디네이터가 아닌 배포가 코디네이터의 도구를 부르면 */
export const notCoordinator = (scope: ChannelScope): string => `이 채널의 ${roleOf(scope)}만 쓸 수 있는 도구예요.`;
export const WIDER_CHANNEL = "이 채널은 지금 대화보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 그 채널에서 다시 부탁해 주세요.";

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
 * 그 채널에 쓰는 것을 막는가(12b 의 쓰기 쪽). 스레드를 열고 말을 전하는 도구가 쓰기 전에 잰다. 비공개 채널의 차례가 공개 채널에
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

/** 부른 세션이 사람이 말한 차례에 있는가. 지금 차례를 연 말이 전한 말이 아니고 말한 사람(창의 보낸 이 · 채널에 남긴 사람)이 있으면 그렇다 */
const byPerson = async (sessionId: string, config: KernelConfig): Promise<boolean> =>
{
    // ⚠ 도는 차례의 사건은 아직 장부에 다 오르지 않았을 수 있어 메모리의 세션을 먼저 본다
    const live = await liveIn(config, sessionId);
    const events = live === undefined ? (await config.store.readEvents(sessionId)).map((entry) => entry.event) : live.events.map((timed) => timed.event);
    const said = [...events].reverse().find((event) => event.kind === "user.said");

    return said?.kind === "user.said" && said.relay === undefined && speakerOf(said) !== undefined;
};

/** 부른 세션의 자리. DM 세션이면 `dm`, 그 밖은 채널이고 채널 세션이면 그 채널이다. 없는 세션이면 `undefined` 다 */
const seatOfCaller = async (caller: ToolCaller, config: KernelConfig): Promise<{ readonly seat: ThreadOpenSeat; readonly channel?: string } | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, caller.sessionId);

    if (record === undefined)
    {
        return undefined;
    }

    return record.header.dm === true ? { seat: "dm" } : { seat: "channel", ...(record.header.channel === undefined ? {} : { channel: record.header.channel.key }) };
};

const NOT_HUMAN_TURN = "사람이 말한 차례에서만 자기 스레드를 열 수 있어요. 결과는 이 대화의 답으로 남겨 주세요.";
const DM_MEMBER = "DM의 스레드는 이 에이전트 자신의 것이에요. 자기 스레드를 열려면 member 를 비우고, 팀원에게 맡기려면 channel 에 맡을 채널을 함께 적어 주세요.";
const DM_CHANNEL = "자기 스레드는 이 DM에 열려요. channel 을 비우고 다시 불러 주세요. 그 채널의 팀원에게 맡기려면 member 를 함께 적어 주세요.";
const REFUSALS = { "dm-member": DM_MEMBER, "dm-channel": DM_CHANNEL, woken: NOT_HUMAN_TURN } as const;
const NO_CHANNEL_GIVEN = "스레드를 열 채널이 정해지지 않았어요. channel 을 적어 주세요.";

/**
 * DM 에서 자기 스레드를 연다. 브리프는 DM 의 에이전트가 전한 말이라 사람의 말로 적히지 않는다.
 *
 * ⚠ **자기 스레드는 사슬을 세지 않는다.** 다른 에이전트에게 넘긴 것이 아니라 같은 에이전트의 자리가 하나 더 선 것이라, 지금 차례의 사슬을 그대로 싣는다.
 *    고리는 사람이 말한 차례에서만 여는 것(`threadOpenPlan` 의 `byPerson`)이 막는다. 전한 말로 열린 스레드는 자기 스레드를 다시 열지 못한다.
 */
const openOwnInDm = async (input: { readonly title: string; readonly brief: string }, caller: ToolCaller, config: KernelConfig): Promise<ToolOutcome> =>
{
    const turn = await turnChain(caller.sessionId, config);
    const deployment = await config.store.getInstance(config.tenantId, caller.instanceId);
    const relay = relayMark("thread.open", { instanceId: caller.instanceId, name: deployment?.name ?? "에이전트" }, caller, turn.chain);
    const opened = await openThreadFromDm(caller.sessionId, { ...input, relay }, config);

    return opened === "missing" ? fail("DM에서만 스레드를 열 수 있어요.") : ok({ thread: opened.id, title: input.title.trim() });
};

export const threadOpen = defineTool({
    name: "thread.open",
    description: `스레드를 연다. 파일과 도구를 오래 쓰는 일을 대화와 따로 돌릴 때 쓰고, 짧은 물음에는 쓰지 않고 이 대화에서 바로 답한다. member 를 비우면 이 에이전트 자신의 스레드다. DM 에서는 같은 에이전트의 새 세션을, 채널 세션에서는 본문에 제목을 남기고 그 아래 이 에이전트의 스레드 세션을 brief 를 첫 말로 열고 곧바로 돌아온다. 자기 스레드는 사람이 말한 차례에서만 열 수 있다. member 를 주면 코디네이터가 그 채널의 에이전트 구성원에게 일을 넘긴다. 본문에 \`@구성원 제목\` 메시지를 남기고 그 아래 스레드에서 그 구성원의 세션을 연다. DM 에서 member 를 주려면 channel 에 이 에이전트가 코디네이터인 채널을 함께 적는다. 그 채널에 쓰기 전에 DM 을 연 사람에게 먼저 묻는다. 스레드가 끝나면 결과와 마지막 답이 이 대화에 알림으로 온다. 이미 있는 스레드에 말을 더하려면 thread_send 를 쓴다. 에이전트끼리 전하는 말은 사람의 말 하나 뒤에 ${RELAY_LIMIT}번까지이고 자기 스레드는 세지 않는다. 결과의 번호는 화면이 쓰는 값이라 사람에게 말하지 않고 제목으로 부른다.`,
    input: Schema.Struct({
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({ description: "스레드의 한 줄 제목. 채널에서는 본문에 남는다" }),
        brief: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(CHANNEL_MESSAGE_LIMIT)).annotate({ description: "위임장. 무엇을 왜 하는지, 끝난 모양, 참고할 파일을 적는다" }),
        member: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "일을 맡을 에이전트 구성원의 이름(channel_read 의 채널 목록과 본문에서 보이는 이름). 비우면 이 에이전트 자신의 스레드다" })),
        channel: Schema.optionalKey(channel),
    }),
    access: "opener",
    readOnly: false,
    widens: async (input, caller, config) =>
    {
        const seat = await seatOfCaller(caller, config);
        // DM 의 자기 스레드는 그 DM 에 서서 묻지 않는다. DM 에서 맡길 때만 적은 채널이 쓰는 자리다
        const key = seat?.seat === "dm" ? (input.member === undefined ? undefined : input.channel) : input.channel ?? seat?.channel;
        const info = key === undefined ? undefined : await coordinated(key, caller, config);

        return info === undefined || !await widensChannel(info, caller, config)
            ? undefined
            : { widening: { place: "channel", name: info.name, message: preview(`${input.member === undefined ? "" : `@${input.member} `}${input.title}\n${input.brief}`) }, refusal: WIDER_CHANNEL };
    },
    run: async (input, caller, config) =>
    {
        const seat = await seatOfCaller(caller, config);

        if (seat === undefined)
        {
            return fail("이 대화를 찾지 못했어요.");
        }

        const plan = threadOpenPlan({ seat: seat.seat, member: input.member !== undefined, channel: input.channel !== undefined, byPerson: await byPerson(caller.sessionId, config) });

        if (plan.kind === "refused")
        {
            return fail(REFUSALS[plan.reason]);
        }

        if (seat.seat === "dm" && plan.kind === "own")
        {
            return openOwnInDm(input, caller, config);
        }

        const key = input.channel ?? seat.channel;
        const info = key === undefined ? undefined : await reach(key, caller, config);

        if (key === undefined)
        {
            return fail(NO_CHANNEL_GIVEN);
        }

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (info.coordinator === undefined || info.coordinator.instanceId !== caller.instanceId)
        {
            return fail(notCoordinator(info.scope));
        }

        if (plan.kind === "own" && key !== seat.channel)
        {
            return fail("자기 스레드는 이 채널 세션의 채널에만 열 수 있어요. channel 을 비우고 다시 불러 주세요.");
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        const name = input.member?.trim();
        const member = plan.kind === "own" ? info.coordinator : info.roster.find((each) => each.name === name || each.instanceId === name);

        if (member === undefined)
        {
            return fail(`그 구성원을 찾지 못했어요. 이 채널의 에이전트 구성원은 ${info.roster.map((each) => each.name).join(" · ") || "아직 없어요"}예요.`);
        }

        if (plan.kind === "delegate" && member.instanceId === caller.instanceId)
        {
            return fail("자기에게는 일을 넘길 수 없어요. 자기 스레드를 열려면 member 를 비워 주세요.");
        }

        // 자기 스레드는 사슬을 세지 않고 지금 차례의 사슬을 그대로 싣는다(`openOwnInDm` 과 같다). 맡기기만 한 번을 센다
        const relay = plan.kind === "own" ? { ok: true as const, ...await turnChain(caller.sessionId, config) } : await relayOrStop(caller, config);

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

        if (opened.replied.kind === "invalid")
        {
            return fail("맡길 일의 설명이 비었거나 너무 길어요. 2만 자 안으로 적어 주세요.");
        }

        return plan.kind === "own"
            ? ok({ channel: info.key, messageId: opened.messageId, title: input.title.trim(), sessionId: opened.replied.sessionId })
            : ok({ channel: info.key, messageId: opened.messageId, member: member.name, sessionId: opened.replied.sessionId });
    },
});

export const CHANNEL_TOOLS: ReadonlyArray<SystemTool> = [channelRead, channelSearch, threadOpen];
