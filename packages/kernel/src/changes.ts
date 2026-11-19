import { channelOfKey, channelTopic, eventOfWrite, refsOfWrite, sessionTopics, spaceTopics, watchedWrite, type ChannelScope, type LogRef, type NewTenantEvent, type SessionRecord, type Store, type TenantEvent, type TenantLogRead } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 「바뀌었음」 버스와 조직의 이벤트 로그를 남기는 DB(2026-11-19, `docs/decisions/2026-11-19-조직마다-하나의-순서-있는-로그를-두고-신호와-스레드-끝-알림은-커서로-따라간다.md`).
 * 화면이 지켜보는 쓰기가 끝나면 커널이 그 조직의 로그에 한 줄을 덧붙이고(`loggingStore`), 버스는 덧붙인 번호를 힌트로 알린다. 신호 흐름(`…/changes`)과
 * 스레드 끝 알림(`thread-notes.ts`)은 저장한 번호(커서) 뒤를 읽어 따라가므로 버스의 알림을 잃어도 다음 읽기가 잡는다.
 *
 * ⚠ **로그와 알림에는 번호 · 때 · 종류 · 토픽만 싣는다.** 어느 글 · 사람인지 싣지 않는다. 받는 쪽이 들어온 사람의 관문으로 다시 읽어 판정한다.
 * ⚠ 기본은 이 프로세스 안의 메모리 버스다. 서버가 여럿이면(Vercel) 창이 Supabase Broadcast 버스를 넣어 인스턴스 사이로 퍼뜨린다.
 */
export interface ChangeBus
{
    /** 그 조직의 로그에 `seq` 번이 붙었다는 힌트 */
    readonly publish: (tenantId: string, seq: number) => void;
    /** 그 조직의 알림을 받는다. 돌려준 함수로 끊는다 */
    readonly subscribe: (tenantId: string, listener: (seq: number) => void) => () => void;
}

export const memoryChangeBus = (): ChangeBus =>
{
    const listeners = new Map<string, Set<(seq: number) => void>>();

    return {
        publish: (tenantId, seq) =>
        {
            for (const listener of [...(listeners.get(tenantId) ?? [])])
            {
                listener(seq);
            }
        },
        subscribe: (tenantId, listener) =>
        {
            const set = listeners.get(tenantId) ?? new Set<(seq: number) => void>();

            set.add(listener);
            listeners.set(tenantId, set);

            return () =>
            {
                set.delete(listener);

                if (set.size === 0)
                {
                    listeners.delete(tenantId);
                }
            };
        },
    };
};

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 같은 버스를 쓴다. 버스는 프로세스에 하나다
const holder = globalThis as typeof globalThis & { osPlaygroundChanges?: ChangeBus };

/** 커널이 쓸 버스를 넣는다. 창이 서버가 뜰 때 한 번 호출한다. 넣지 않으면 메모리 버스다 */
export const installChangeBus = (bus: ChangeBus): void =>
{
    holder.osPlaygroundChanges = bus;
};

export const changeBus = (): ChangeBus =>
{
    holder.osPlaygroundChanges ??= memoryChangeBus();

    return holder.osPlaygroundChanges;
};

/**
 * 쓰기의 첫 인자에서 조직 번호를 읽는다. 대개 조직 번호 그대로이고, 세션 만들기(`createSession`)처럼 줄 하나를 받으면 그 줄의 `tenantId` 다
 */
const tenantOfCall = (first: unknown): string | undefined =>
{
    if (typeof first === "string")
    {
        return first;
    }

    if (typeof first !== "object" || first === null || !("tenantId" in first))
    {
        return undefined;
    }

    const value: unknown = first.tenantId;

    return typeof value === "string" ? value : undefined;
};

/** 세션 줄이 선 채널. 스레드의 세션은 뿌리 메시지의 채널, 코디네이터의 채널 세션은 머리의 채널, 옛 프로젝트의 스레드는 그 프로젝트다(`access.ts` 의 `seatOf` 와 같다) */
export const channelOfRecord = async (store: Store, tenantId: string, record: Pick<SessionRecord, "threadId" | "header" | "projectId">): Promise<ChannelScope | undefined> =>
{
    const root = record.threadId === undefined ? undefined : await store.getChannelMessage(tenantId, record.threadId);

    return root?.channel ?? (record.header.channel === undefined ? undefined : channelOfKey(record.header.channel.key)) ?? (record.projectId === undefined ? undefined : { kind: "project", projectId: record.projectId });
};

/**
 * 공간 번호 → 그 공간의 토픽. 포트에는 번호로 공간을 찾는 읽기가 없어, 처음 묻는 번호이면 팀 · 프로젝트의 공간을 한 번 훑어 채운다.
 * 공간의 범위는 바뀌지 않으므로 찾지 못한 번호(에이전트 · 조직 공간)도 빈 토픽으로 적어 둔다. 지켜보는 흐름은 채널의 「파일 및 링크」뿐이다.
 */
const spaceTopicsOf = (store: Store) =>
{
    const known = new Map<string, ReadonlyArray<string>>();

    return async (tenantId: string, spaceId: string): Promise<ReadonlyArray<string>> =>
    {
        const cached = known.get(`${tenantId}/${spaceId}`);

        if (cached !== undefined)
        {
            return cached;
        }

        const [teams, projects] = await Promise.all([store.listTeams(tenantId), store.listProjects(tenantId)]);
        const scopes = [...teams.map((team) => ({ kind: "team", teamId: team.id }) as const), ...projects.map((project) => ({ kind: "project", projectId: project.id }) as const)];
        const spaces = await Promise.all(scopes.map(async (scope) => store.getSpace(tenantId, scope)));

        for (const space of spaces)
        {
            if (space !== undefined)
            {
                known.set(`${tenantId}/${space.id}`, spaceTopics(space.scope));
            }
        }

        const found = known.get(`${tenantId}/${spaceId}`) ?? [];

        known.set(`${tenantId}/${spaceId}`, found);

        return found;
    };
};

/** 쓰기가 가리키는 것을 DB 에서 읽어 토픽으로 바꾼다. 지우는 쓰기도 있어 쓰기 전에 읽는다 */
const refTopics = (store: Store) =>
{
    const spaceOf = spaceTopicsOf(store);

    return async (tenantId: string, ref: LogRef): Promise<ReadonlyArray<string>> =>
    {
        if ("session" in ref)
        {
            const record = await store.getSession(tenantId, ref.session);
            const channel = record === undefined ? undefined : await channelOfRecord(store, tenantId, record);

            return record === undefined ? [] : sessionTopics({ id: record.id, ...(record.instanceId === undefined ? {} : { instanceId: record.instanceId }), ...(channel === undefined ? {} : { channel }) });
        }

        if ("thread" in ref)
        {
            const root = await store.getChannelMessage(tenantId, ref.thread);

            return root === undefined ? [] : [channelTopic(root.channel)];
        }

        if ("planItem" in ref)
        {
            const item = await store.getPlanItem(tenantId, ref.planItem);

            return item === undefined ? [] : [channelTopic(item.channel)];
        }

        if ("widgetThread" in ref)
        {
            const thread = await store.getWidgetThread(tenantId, ref.widgetThread);

            return thread === undefined ? [] : [`session:${thread.sessionId}`];
        }

        return spaceOf(tenantId, ref.space);
    };
};

/**
 * 그 조직의 로그를 커서(`after`) 뒤로 `limit` 개까지 읽는다. 창의 신호 흐름이 쓰는 길이다(`apps/shell/src/app/api/_lib/changeStream.ts`). `limit` 이 0 이면 머리 번호만 묻는다.
 *
 * ⚠ 이벤트에는 번호 · 때 · 종류 · 토픽만 있다. 호출하는 쪽은 겹치는 토픽이 있을 때 들어온 사람의 관문으로 다시 읽는다.
 */
export const followLog = async (config: Pick<KernelConfig, "store" | "tenantId">, after: number, limit?: number): Promise<TenantLogRead> =>
    config.store.readTenantEvents(config.tenantId, after, limit);

/**
 * 조직의 로그에 이벤트 하나를 덧붙인다. 때는 지금이다. 커널이 로그에 쓰는 길(지켜보는 쓰기 · 세션의 이벤트)이 모두 이 함수를 지난다.
 *
 * ⚠ 로그 쓰기는 도메인 쓰기와 같은 트랜잭션이 아니다(사람이 확인한 가정). 덧붙이지 못하면 서버 기록에만 남기고 `undefined` 를 돌려주며 던지지 않는다.
 */
export const logEvent = async (store: Store, tenantId: string, event: Omit<NewTenantEvent, "at">): Promise<TenantEvent | undefined> =>
    store.appendTenantEvent(tenantId, { ...event, at: new Date().toISOString() }).catch((error: unknown) =>
    {
        console.error(`[kernel] 조직의 로그에 덧붙이지 못했어요(${event.kind})`, error);

        return undefined;
    });

/**
 * DB 를 감싸 지켜보는 쓰기(도메인의 `LOGGED_WRITES`)가 끝나면 그 조직의 로그에 한 줄을 덧붙이고, 덧붙인 번호를 `onAppended` 로 알린다.
 * 커널이 직접 덧붙이는 이벤트(세션의 이벤트 · 끝난 스레드)도 이 DB 의 `appendTenantEvent` 를 지나 같이 알린다. 읽기와 다른 쓰기는 그대로 지난다.
 *
 * ⚠ **던진 쓰기는 로그에 남기지 않는다.** 바뀐 것이 없이 끝난 쓰기는 남긴다. 받는 쪽이 지문을 견줘 화면에 알리지 않으므로 넉넉히 남겨도 틀리지 않는다.
 * ⚠ 로그 쓰기는 도메인 쓰기와 같은 트랜잭션이 아니다(`logEvent`). 덧붙이지 못해도 쓰기의 답은 그대로 돌려준다.
 */
export const loggingStore = (store: Store, onAppended: (tenantId: string, seq: number) => void): Store =>
{
    const resolve = refTopics(store);

    // ⚠ 감싸지 않은 DB 로 덧붙이고 여기서 한 번만 알린다. 감싼 DB 의 `appendTenantEvent` 로 덧붙이면 두 번 알린다
    const append = async (tenantId: string, event: Omit<NewTenantEvent, "at">): Promise<void> =>
    {
        const appended = await logEvent(store, tenantId, event);

        if (appended !== undefined)
        {
            onAppended(tenantId, appended.seq);
        }
    };

    return new Proxy(store, {
        get: (target, property, receiver) =>
        {
            const value: unknown = Reflect.get(target, property, receiver);

            if (typeof value !== "function")
            {
                return value;
            }

            if (property === "appendTenantEvent")
            {
                return async (...args: ReadonlyArray<unknown>): Promise<unknown> =>
                {
                    const appended: unknown = await Reflect.apply(value, receiver, args);
                    const tenantId = tenantOfCall(args[0]);

                    if (tenantId !== undefined && typeof appended === "object" && appended !== null && "seq" in appended && typeof appended.seq === "number")
                    {
                        onAppended(tenantId, appended.seq);
                    }

                    return appended;
                };
            }

            const watched = watchedWrite(property);

            if (watched === undefined)
            {
                return value;
            }

            return async (...args: ReadonlyArray<unknown>): Promise<unknown> =>
            {
                const tenantId = tenantOfCall(args[0]);
                const refs = refsOfWrite(watched, args);
                const resolved = tenantId === undefined || refs.length === 0
                    ? []
                    : (await Promise.all(refs.map(async (ref) => resolve(tenantId, ref).catch((): ReadonlyArray<string> => [])))).flat();
                const result: unknown = await Reflect.apply(value, receiver, args);
                const event = eventOfWrite(watched, args, result, resolved);

                if (tenantId !== undefined && event !== undefined)
                {
                    await append(tenantId, event);
                }

                return result;
            };
        },
    });
};
