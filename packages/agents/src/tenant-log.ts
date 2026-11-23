import type { ChannelScope } from "./channel";
import { channelOfKey } from "./channel-memory";
import type { SpaceScope } from "./drive";
import type { Actor } from "./roster";
import type { Store } from "./store";
import type { Task, TaskStatus } from "./task";

/**
 * 조직마다 하나인 순서 있는 이벤트 로그(2026-11-19, `docs/decisions/2026-11-19-조직마다-하나의-순서-있는-로그를-두고-신호와-스레드-끝-알림은-커서로-따라간다.md`).
 * 화면이 지켜보는 쓰기와 세션의 이벤트가 끝나면 커널이 한 줄씩 덧붙이고, 신호 흐름과 스레드 끝 알림이 저장한 번호(커서) 뒤를 읽어 따라간다.
 *
 * ⚠ **이벤트에는 번호 · 때 · 종류 · 토픽만 싣는다.** 글 · 제목 · 사람 이름은 싣지 않는다. 받는 쪽이 들어온 사람의 관문으로 DB 를 다시 읽는다.
 * ⚠ **토픽은 주소 글이다**: `channel:project:<번호>` · `session:<번호>` · `instance:<번호>` · `person:<사람 번호>` · `thread:<뿌리 메시지>` · `task:<작업>` · `shell`.
 *    작업 쓰기에는 그 쓰기를 한 쪽(`by:user:<번호>` · `by:instance:<번호>`)과 시킨 사람(`for:user:<번호>`)도 단다. 주소가 아니라 작업 감시자가 읽는 표시다.
 *    흐름은 제 토픽과 겹치는 이벤트에만 깨어난다(`touches`). `thread:` 는 스레드 끝 알림의 소비자가 끝난 스레드를 찾는 주소다.
 * ⚠ 이 파일은 순수 함수와 표만 둔다. 쓰기의 인자만으로 토픽을 다 짓지 못하는 쓰기(세션 · 스레드 · 공간 · 계획 · 댓글 스레드의 번호만 받는 쓰기)는
 *    가리키는 것(`LogRef`)만 내고, 커널(`packages/kernel/src/changes.ts` 의 `loggingStore`)이 쓰기 전에 DB 에서 읽어 토픽으로 바꾼다.
 */

/**
 * 이벤트의 종류. ⚠ DB 의 `os.tenant_event.kind` 칸과 짝이다(`supabase/migrations/20261119009000_tenant_log.sql`). 칸은 글이라 제약은 없지만,
 * 이름을 바꾸면 지난 이벤트를 읽는 소비자가 그 이름을 모른다. 더하기만 한다.
 */
export const TENANT_EVENT_KINDS = [
    "message.posted",
    "thread.closed",
    "thread.reopened",
    "session.changed",
    "session.event",
    "drive.changed",
    // ⚠ 채널의 계획을 보드로 옮겨(2026-11-23) 더 남기지 않는다. 지난 이벤트를 읽으려고 이름은 둔다
    "plan.changed",
    "membership.changed",
    // ⚠ 팀을 걷어(2026-11-20) 더 남기지 않는다. 지난 이벤트를 읽으려고 이름은 둔다(더하기만 한다)
    "team.changed",
    "project.changed",
    "instance.changed",
    "notification.added",
    "notification.read",
    "widget-comment.changed",
    "task.created",
    "task.ready",
    "task.started",
    "task.blocked",
    "task.unblocked",
    "task.done",
    "task.failed",
    "task.canceled",
    "task.released",
    // ⚠ 채널 스레드의 세션의 턴이 실패하거나 사람이 멈췄다(2026-11-23, 3단계). 작업 감시자가 그 작업의 담당을 놓게 한다. 커널이 턴이 끝날 때 덧붙인다
    "turn.stopped",
] as const;

export type TenantEventKind = typeof TENANT_EVENT_KINDS[number];

export interface TenantEvent
{
    /** 그 조직 안에서 1부터 빈틈없이 늘어나는 번호 */
    readonly seq: number;
    readonly at: string;
    readonly kind: TenantEventKind;
    readonly topics: ReadonlyArray<string>;
}

export type NewTenantEvent = Omit<TenantEvent, "seq">;

/** 파일에서 읽은 한 줄이 이벤트인가. 파일 DB 가 로그 파일을 읽을 때 쓴다. 이 코드가 모르는 종류는 이벤트가 아니다 */
export const isTenantEvent = (value: unknown): value is TenantEvent =>
    typeof value === "object" && value !== null
    && "seq" in value && typeof value.seq === "number" && Number.isSafeInteger(value.seq)
    && "at" in value && typeof value.at === "string"
    && "kind" in value && TENANT_EVENT_KINDS.some((kind) => kind === value.kind)
    && "topics" in value && Array.isArray(value.topics) && value.topics.every((topic: unknown) => typeof topic === "string");

/** 로그를 남겨 두는 날. `/api/cron/tick` 이 이보다 오래된 이벤트를 지운다(`pruneTenantEvents`) */
export const LOG_RETENTION_DAYS = 7;

/** 스레드 끝 알림을 넘기는 소비자의 이름. DB 의 `os.tenant_log_cursor.consumer` 칸에 이 글로 커서를 적는다 */
export const THREAD_NOTES_CONSUMER = "thread-notes";

export const SHELL_TOPIC = "shell";

export const channelTopic = (scope: ChannelScope): string => `channel:project:${scope.projectId}`;

export const sessionTopic = (id: string): string => `session:${id}`;

export const instanceTopic = (id: string): string => `instance:${id}`;

export const personTopic = (userId: string): string => `person:${userId}`;

export const threadTopic = (messageId: string): string => `thread:${messageId}`;

export const taskTopic = (id: string): string => `task:${id}`;

/**
 * 그 쓰기를 한 쪽(2026-11-23, 3단계). 주소가 아니라 작업 감시자가 읽는 표시라서 어느 흐름도 이 토픽을 지켜보지 않는다. 번호만 싣는다
 */
export const actorTopic = (actor: Actor): string => (actor.type === "user" ? `by:user:${actor.userId}` : `by:instance:${actor.instanceId}`);

/**
 * 그 작업 쓰기를 시킨 사람(2026-11-23, 3단계 리뷰). 사람이 행위자이거나, 에이전트가 사람이 말한 턴에서 쓴 것이면 그 사람이다. 작업 감시자가 그 쓰기로 준비된 할 일을 맡길 때
 * 작업 스레드의 첫 턴을 그 사람이 있는 턴(꼬리표의 `onBehalfOf`)으로 연다. 사람 없는 쓰기(시계 · 사람 없는 턴)에는 없다. `by:` 처럼 주소가 아닌 표시다
 */
export const onBehalfTopic = (userId: string): string => `for:user:${userId}`;

/** 토픽에서 그 쓰기를 시킨 사람의 번호를 꺼낸다. 없으면 `undefined` 다 */
export const onBehalfOfTopics = (topics: ReadonlyArray<string>): string | undefined =>
    topics.map((topic) => (topic.startsWith("for:user:") ? topic.slice("for:user:".length) : "")).find((id) => id !== "");

/** 담당한 세션의 턴이 어떻게 멈췄나. `failed` 는 오류(`session.failed`), `interrupted` 는 사람의 멈추기(`turn.interrupted`)다 */
export type TurnStop = "failed" | "interrupted";

/**
 * `turn.stopped` 에 싣는 멈춘 모양(2026-11-23, 3단계 리뷰). 커널이 그 턴의 이벤트에서 정해 싣고, 감시자는 세션 전체를 다시 읽지 않고 이 토픽으로 판정한다. `by:` 처럼 주소가 아닌 표시다
 */
export const stopTopic = (stop: TurnStop): string => `stop:${stop}`;

/** 토픽에서 멈춘 모양을 꺼낸다. 없거나 모르는 모양이면 `undefined` 다 */
export const stopOfTopics = (topics: ReadonlyArray<string>): TurnStop | undefined =>
    topics.includes(stopTopic("failed")) ? "failed" : topics.includes(stopTopic("interrupted")) ? "interrupted" : undefined;

/** 이벤트의 토픽에서 그 쓰기를 한 쪽을 꺼낸다. 없으면 `undefined` 다 */
export const actorOfTopics = (topics: ReadonlyArray<string>): Actor | undefined =>
{
    for (const topic of topics)
    {
        const [head, type, id] = topic.split(":");

        if (head === "by" && id !== undefined && id !== "" && (type === "user" || type === "instance"))
        {
            return type === "user" ? { type: "user", userId: id } : { type: "instance", instanceId: id };
        }
    }

    return undefined;
};

/** 작업 하나에 닿는 토픽: 그 프로젝트 채널 · 그 작업 · 부모 작업. 부모의 담당자가 자식의 바뀜을 따라간다 */
export const taskTopics = (task: Pick<Task, "id" | "projectId" | "parentId">): ReadonlyArray<string> =>
    [channelTopic({ kind: "project", projectId: task.projectId }), taskTopic(task.id), ...(task.parentId === undefined ? [] : [taskTopic(task.parentId)])];

/**
 * 작업 하나가 어느 상태에서 어느 상태로 바뀌었을 때의 종류. 상태가 그대로면(제목 · 브리프 같은 칸만 고친 것) 없다.
 *
 * ⚠ **다시 열어 할 일로 돌아오면 `task.ready` 다.** 앞선 작업이 아직 남았을 수 있어, 받는 쪽은 그 작업을 다시 읽어 `readiness` 로 판정한다.
 *    앞선 작업이 완료되어 기다리던 작업이 준비되는 것은 앞선 작업의 `task.done` 이 알리고, 받는 쪽(작업 감시자)이 기다리던 작업을 다시 읽는다.
 */
export const taskEventKind = (from: TaskStatus, to: TaskStatus): TenantEventKind | undefined =>
{
    if (from === to)
    {
        return undefined;
    }

    switch (to)
    {
        case "in_progress":
            return from === "blocked" ? "task.unblocked" : "task.started";
        case "blocked":
            return "task.blocked";
        case "done":
            return "task.done";
        case "failed":
            return "task.failed";
        case "canceled":
            return "task.canceled";
        case "todo":
            return from === "in_progress" || from === "blocked" ? "task.released" : "task.ready";
    }
};

/** 토픽에서 그 꼴의 번호를 꺼낸다. 꼴이 다르면 `undefined` 다 */
export const topicId = (topic: string, prefix: "session" | "instance" | "person" | "thread" | "task"): string | undefined =>
    topic.startsWith(`${prefix}:`) && topic.length > prefix.length + 1 ? topic.slice(prefix.length + 1) : undefined;

/** 공간의 토픽. 프로젝트 공간은 그 채널, 에이전트 공간은 그 고용한 에이전트다. 조직 공간과 옛 DM 공간은 지켜보는 흐름이 없다(DM 은 2026-11-17 에 걷었다) */
export const spaceTopics = (scope: SpaceScope): ReadonlyArray<string> =>
{
    switch (scope.kind)
    {
        case "project":
            return [channelTopic({ kind: "project", projectId: scope.projectId })];
        case "agent":
            return [instanceTopic(scope.instanceId)];
        default:
            return [];
    }
};

/**
 * 세션 하나에 닿는 토픽: 그 세션 · 그 고용한 에이전트 · 선 채널 · 셸 둘레. 세션의 줄과 그 세션의 이벤트가 함께 쓴다.
 * 셸 둘레를 다는 것은 사이드바의 세션 목록과 「내 활동」 배지(기다리는 승인)가 세션의 상태로 그려지기 때문이다.
 */
export const sessionTopics = (session: { readonly id: string; readonly instanceId?: string; readonly channel?: ChannelScope }): ReadonlyArray<string> =>
    unique([sessionTopic(session.id), ...(session.instanceId === undefined ? [] : [instanceTopic(session.instanceId)]), ...(session.channel === undefined ? [] : [channelTopic(session.channel)]), SHELL_TOPIC]);

/**
 * 로그에 남기는 세션의 이벤트(채널 · 셸 둘레에 보이는 답과 상태). 커널이 DB 에 덧붙인 뒤 `session.event` 로 남긴다(`registry.ts`).
 *
 * ⚠ 흐르는 조각(`assistant.delta`)과 도구의 오감은 넣지 않는다. 턴이 실행되는 동안 아주 잦고, 화면에는 답의 글과 상태만 선다.
 */
export const LOGGED_SESSION_EVENTS: ReadonlySet<string> = new Set([
    "session.started",
    "user.said",
    "assistant.text",
    "permission.asked",
    "permission.answered",
    "question.asked",
    "question.answered",
    "channel.noted",
    "thread.completed",
    "turn.interrupted",
    "session.finished",
    "session.failed",
]);

/** 쓰기의 인자만으로 토픽을 짓지 못할 때 가리키는 것. 커널이 쓰기 전에 DB 에서 읽어 토픽으로 바꾼다 */
export type LogRef =
    | { readonly session: string }
    | { readonly thread: string }
    | { readonly space: string }
    | { readonly widgetThread: string };

/**
 * 지켜보는 쓰기 하나. 토픽은 인자(와 돌려받은 값)에서, 모자란 것은 가리키는 것(`refs`)에서 짓는다.
 * 종류는 대개 정해져 있고, 작업처럼 쓰기 하나가 어떤 전이였는지에 따라 갈리면 돌려받은 값에서 정한다. 그때 종류가 없으면(충돌 · 없는 줄 · 상태가 그대로) 로그에 남기지 않는다.
 */
export interface WatchedWrite<K extends WatchedName>
{
    readonly kind: TenantEventKind | ((args: Parameters<Store[K]>, result: Awaited<ReturnType<Store[K]>> | undefined) => TenantEventKind | undefined);
    readonly topics: (args: Parameters<Store[K]>, result: Awaited<ReturnType<Store[K]>> | undefined) => ReadonlyArray<string>;
    readonly refs?: (args: Parameters<Store[K]>) => ReadonlyArray<LogRef>;
}

const unique = (topics: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(topics)];

const projectWrite = (kind: TenantEventKind): WatchedWrite<"updateProject" | "addProjectMessage" | "inviteToProject" | "setProjectCoordinator"> => ({
    kind,
    topics: ([, projectId]) => [channelTopic({ kind: "project", projectId }), SHELL_TOPIC],
});

const widgetThreadWrite = <K extends "setWidgetThreadResolved" | "deleteWidgetThread">(): WatchedWrite<K> => ({
    kind: "widget-comment.changed",
    topics: () => [],
    refs: ([, threadId]) => [{ widgetThread: threadId }],
});

/** 세션 줄이 선 채널. 코디네이터의 채널 세션은 머리의 채널, 옛 프로젝트의 스레드는 그 프로젝트다. 스레드의 세션은 뿌리 메시지(`refs`)에서 읽는다 */
const markedChannel = (record: { readonly header: { readonly channel?: { readonly key: string } }; readonly projectId?: string }): ChannelScope | undefined =>
    (record.header.channel === undefined ? undefined : channelOfKey(record.header.channel.key)) ?? (record.projectId === undefined ? undefined : { kind: "project", projectId: record.projectId });

/**
 * 지켜보는 쓰기마다의 이벤트(옛 `CHANGE_WRITES` 를 대신하는 한 표). 표에 없는 쓰기(읽기 · 잦은 쓰기 · 화면이 보지 않는 쓰기)는 로그에 남지 않는다.
 *
 * ⚠ **스레드 끝내기(`closeThread`)는 표에 없다.** 에이전트가 `thread.done` 으로 끝낸 스레드는 마지막 답이 그 뒤에 오므로, 커널이 턴이 끝날 때
 *    `thread.closed` 를 덧붙인다. 사람의 「완료하기」도 같은 이벤트를 커널이 덧붙인다(`channel-wake.ts`). 그래야 끝남마다 이벤트가 하나다.
 */
export const LOGGED_WRITES: { readonly [K in WatchedName]: WatchedWrite<K> } = {
    addChannelMessage: { kind: "message.posted", topics: ([, message]) => [channelTopic(message.channel)] },
    addProjectMessage: { kind: "message.posted", topics: ([, projectId]) => [channelTopic({ kind: "project", projectId })] },
    reopenThread: { kind: "thread.reopened", topics: ([, messageId]) => [threadTopic(messageId)], refs: ([, messageId]) => [{ thread: messageId }] },
    createSession: {
        kind: "session.changed",
        topics: ([record]) =>
        {
            const channel = markedChannel(record);

            return sessionTopics({ id: record.id, ...(record.instanceId === undefined ? {} : { instanceId: record.instanceId }), ...(channel === undefined ? {} : { channel }) });
        },
        refs: ([record]) => (record.threadId === undefined ? [] : [{ thread: record.threadId }]),
    },
    updateSession: { kind: "session.changed", topics: ([, id]) => [sessionTopic(id), SHELL_TOPIC], refs: ([, id]) => [{ session: id }] },
    deleteSession: { kind: "session.changed", topics: ([, id]) => [sessionTopic(id), SHELL_TOPIC], refs: ([, id]) => [{ session: id }] },
    writeDriveFile: { kind: "drive.changed", topics: () => [], refs: ([, spaceId]) => [{ space: spaceId }] },
    setDriveFileMeta: { kind: "drive.changed", topics: () => [], refs: ([, spaceId]) => [{ space: spaceId }] },
    shareDriveFile: { kind: "drive.changed", topics: () => [], refs: ([, share]) => [{ space: share.spaceId }, { space: share.targetSpaceId }] },
    unshareDriveFile: { kind: "drive.changed", topics: () => [], refs: ([, , targetSpaceId]) => [{ space: targetSpaceId }] },
    createProject: { kind: "project.changed", topics: ([, project]) => [channelTopic({ kind: "project", projectId: project.id }), SHELL_TOPIC] },
    // ⚠ 기본 프로젝트는 서고 나면 사이드바에 카드로 선다(2026-11-20). 이미 있어 돌려주기만 해도 남기지만 셸이 다시 그려도 같다
    ensureDefaultProject: { kind: "project.changed", topics: ([, project], result) => [channelTopic({ kind: "project", projectId: result?.id ?? project.id }), SHELL_TOPIC] },
    updateProject: projectWrite("project.changed"),
    inviteToProject: projectWrite("membership.changed"),
    setProjectCoordinator: projectWrite("project.changed"),
    hire: { kind: "instance.changed", topics: ([, instance]) => [instanceTopic(instance.id), SHELL_TOPIC] },
    updateAgentInstance: { kind: "instance.changed", topics: ([, id]) => [instanceTopic(id), SHELL_TOPIC] },
    // ⚠ 받는 사람이 정해진 알림은 그 사람의 토픽만 단다. 받는 사람이 없는 알림은 그 대화를 볼 수 있는 사람 모두의 것이라 셸 둘레의 토픽이다
    addNotification: { kind: "notification.added", topics: ([, notification]) => (notification.recipient === undefined ? [SHELL_TOPIC] : [personTopic(notification.recipient)]) },
    markNotificationRead: { kind: "notification.read", topics: ([, , , reader]) => [personTopic(reader)] },
    openWidgetThread: { kind: "widget-comment.changed", topics: ([, thread]) => [sessionTopic(thread.sessionId)] },
    addWidgetComment: { kind: "widget-comment.changed", topics: () => [], refs: ([, comment]) => [{ widgetThread: comment.threadId }] },
    editWidgetComment: { kind: "widget-comment.changed", topics: () => [], refs: ([, edit]) => [{ widgetThread: edit.threadId }] },
    setWidgetThreadResolved: widgetThreadWrite(),
    deleteWidgetThread: widgetThreadWrite(),
    // ⚠ 같은 멱등 키로 다시 만든 것도 한 번 더 남긴다. 받는 쪽이 다시 읽어 견주므로 넉넉히 남겨도 틀리지 않는다
    createTask: {
        kind: (_args, task) => (task === undefined ? undefined : "task.created"),
        topics: ([, draft], task) => (task === undefined ? [] : [...taskTopics(task), ...(draft.onBehalfOf === undefined ? [] : [onBehalfTopic(draft.onBehalfOf)])]),
    },
    updateTask: {
        kind: (_args, update) => (update?.kind === "updated" ? taskEventKind(update.from, update.task.status) : undefined),
        topics: ([, , , patch], update) => (update?.kind === "updated"
            ? [...taskTopics(update.task), ...(patch.by === undefined ? [] : [actorTopic(patch.by)]), ...(patch.onBehalfOf === undefined ? [] : [onBehalfTopic(patch.onBehalfOf)])]
            : []),
    },
    claimNextTask: { kind: (_args, task) => (task === undefined ? undefined : "task.started"), topics: (_args, task) => (task === undefined ? [] : taskTopics(task)) },
    // ⚠ 앞선 작업을 바꿔 준비된 할 일이 된 것만 남긴다. 기다림이 된 것은 담당할 일이 생긴 것이 아니다
    setTaskNeeds: {
        kind: (_args, update) => (update?.kind === "set" && update.ready ? "task.ready" : undefined),
        topics: (_args, update) => (update?.kind === "set" ? taskTopics(update.task) : []),
    },
};

export type WatchedName =
    | "addChannelMessage" | "addProjectMessage" | "reopenThread" | "createSession" | "updateSession" | "deleteSession"
    | "writeDriveFile" | "setDriveFileMeta" | "shareDriveFile" | "unshareDriveFile"
    | "createProject" | "ensureDefaultProject" | "updateProject" | "inviteToProject" | "setProjectCoordinator"
    | "hire" | "updateAgentInstance" | "addNotification" | "markNotificationRead"
    | "openWidgetThread" | "addWidgetComment" | "editWidgetComment" | "setWidgetThreadResolved" | "deleteWidgetThread"
    | "createTask" | "updateTask" | "claimNextTask" | "setTaskNeeds";

const isWatched = (name: string | symbol): name is WatchedName => typeof name === "string" && Object.hasOwn(LOGGED_WRITES, name);

/** 지켜보는 쓰기인가 */
export const watchedWrite = (name: string | symbol): WatchedName | undefined => (isWatched(name) ? name : undefined);

/**
 * 쓰기가 가리키는 것. 커널이 쓰기 전에 읽는다(지우는 쓰기는 쓴 뒤에 읽을 줄이 없다). 지켜보지 않는 쓰기면 빈 목록이다.
 *
 * ⚠ 인자는 그 쓰기를 부른 그대로다. 표의 칸은 이름마다 그 메서드의 인자 모양을 알고, 여기서 한 번만 이름과 인자를 잇는다.
 */
export const refsOfWrite = (name: WatchedName, args: ReadonlyArray<unknown>): ReadonlyArray<LogRef> =>
{
    const entry: WatchedWrite<WatchedName> = LOGGED_WRITES[name];

    return entry.refs?.(args as never) ?? [];
};

/**
 * 쓰기 하나가 남길 이벤트(번호와 때를 뺀 것). `resolved` 는 커널이 가리키는 것에서 읽은 토픽이다. 지켜보지 않는 쓰기면 `undefined` 다.
 */
export const eventOfWrite = (name: string | symbol, args: ReadonlyArray<unknown>, result: unknown, resolved: ReadonlyArray<string> = []): Omit<NewTenantEvent, "at"> | undefined =>
{
    const watched = watchedWrite(name);

    if (watched === undefined)
    {
        return undefined;
    }

    const entry: WatchedWrite<WatchedName> = LOGGED_WRITES[watched];
    const kind = typeof entry.kind === "function" ? entry.kind(args as never, result as never) : entry.kind;

    return kind === undefined ? undefined : { kind, topics: unique([...entry.topics(args as never, result as never), ...resolved]) };
};

/** 그 이벤트가 그 흐름의 토픽과 겹치는가. 겹치지 않는 이벤트는 그 흐름을 깨우지 않는다 */
export const touches = (event: Pick<TenantEvent, "topics">, topics: ReadonlySet<string>): boolean => event.topics.some((topic) => topics.has(topic));
