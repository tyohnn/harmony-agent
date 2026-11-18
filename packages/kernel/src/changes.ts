import type { Store } from "@os-playground/agents";

/**
 * 「바뀌었음」 버스. 채널에 닿는 쓰기(글 · 스레드 · 세션 · 드라이브 · 계획 · 팀과 프로젝트의 사람)와 셸 둘레에 닿는 쓰기(팀 · 프로젝트 · 배포된 에이전트 · 받은편지함), 배포된 에이전트의 실행이
 * 있으면 그 조직 번호로 알린다. 채널 · 실행 기록의 신호 창구(`…/changes`)와 셸의 신호 창구(`/api/changes`)가 이 알림을 받을 때만 자기 지문을 다시 짓는다(`docs/decisions/2026-11-11-화면의-값은-서버가-그리고-채널의-변화는-지문-신호로-다시-그린다.md`).
 *
 * ⚠ **알림에는 조직 번호만 싣는다.** 어느 채널 · 글 · 사람인지 싣지 않는다. 받는 쪽이 들어온 사람의 관문으로 다시 읽어 판정한다.
 * ⚠ 기본은 이 프로세스 안의 메모리 버스다. 서버가 여럿이면(Vercel) 창이 Supabase Broadcast 버스를 넣어 인스턴스 사이로 퍼뜨린다.
 */
export interface ChangeBus
{
    readonly publish: (tenantId: string) => void;
    /** 그 조직의 알림을 받는다. 돌려준 함수로 끊는다 */
    readonly subscribe: (tenantId: string, listener: () => void) => () => void;
}

export const memoryChangeBus = (): ChangeBus =>
{
    const listeners = new Map<string, Set<() => void>>();

    return {
        publish: (tenantId) =>
        {
            for (const listener of [...(listeners.get(tenantId) ?? [])])
            {
                listener();
            }
        },
        subscribe: (tenantId, listener) =>
        {
            const set = listeners.get(tenantId) ?? new Set<() => void>();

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
 * 화면이 지켜보는 DB 의 쓰기(채널 화면 · 배포된 에이전트의 실행 기록 · 세션의 앱 화면 댓글). 첫 인자가 조직 번호다(세션 만들기는 그 줄의 `tenantId`, `tenantOfCall`).
 *
 * ⚠ 세션의 이벤트(`appendEvent`)는 넣지 않는다. 턴이 실행되는 동안 아주 잦고, 채널에 서는 스레드의 상태는 `updateSession` 이 바꾼다.
 */
export const CHANGE_WRITES = [
    "addChannelMessage",
    "addProjectMessage",
    "closeThread",
    "reopenThread",
    "createSession",
    "updateSession",
    "deleteSession",
    "writeDriveFile",
    "setDriveFileMeta",
    "shareDriveFile",
    "unshareDriveFile",
    "addPlanItem",
    "updatePlanItem",
    "removePlanItem",
    "addTeamMember",
    "removeTeamMember",
    "setTeamLead",
    "setTeamPurpose",
    "updateProject",
    "inviteToProject",
    "setProjectCoordinator",
    // 셸 둘레(사이드바 목록 · 「내 활동」 배지 · 받은편지함)에 닿는 쓰기. 팀 · 프로젝트 · 배포된 에이전트가 생기고 바뀌는 것과 알림이 오고 읽히는 것이다
    "createTeam",
    "createProject",
    "hire",
    "updateAgentInstance",
    "addNotification",
    "markNotificationRead",
    // 앱 화면의 댓글(스레드 · 댓글 · 해결 · 지움). 에이전트의 답이 달리는 길(`recordCommentTurn`)도 이 쓰기라 같이 알린다. 세션 단위 신호(`…/comments/changes`)가 받는다
    "openWidgetThread",
    "addWidgetComment",
    "editWidgetComment",
    "setWidgetThreadResolved",
    "deleteWidgetThread",
    // ⚠ 배포된 에이전트의 실행(배포된 에이전트 상세 › 실행 기록). 스케줄러 · 웹훅이 실행한 실행이 화면이 모르는 사이에 선다
    "startRun",
    "settleRun",
] as const satisfies ReadonlyArray<keyof Store>;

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

/**
 * DB 를 감싸 채널에 닿는 쓰기(`CHANGE_WRITES`)가 끝나면 그 조직 번호로 알린다. 읽기와 다른 쓰기는 그대로 지난다.
 *
 * ⚠ 쓰기가 실패하거나(던져도) 바뀐 것이 없어도 알린다. 받는 쪽이 지문을 견줘 바뀐 것이 없으면 화면에 알리지 않으므로 넉넉히 알려도 틀리지 않는다.
 */
export const signalingStore = (store: Store, publish: (tenantId: string) => void): Store =>
{
    const writes = new Set<string | symbol>(CHANGE_WRITES);

    return new Proxy(store, {
        get: (target, property, receiver) =>
        {
            const value: unknown = Reflect.get(target, property, receiver);

            if (!writes.has(property) || typeof value !== "function")
            {
                return value;
            }

            return async (...args: ReadonlyArray<unknown>): Promise<unknown> =>
            {
                try
                {
                    return await Reflect.apply(value, receiver, args);
                }
                finally
                {
                    const tenantId = tenantOfCall(args[0]);

                    if (tenantId !== undefined)
                    {
                        publish(tenantId);
                    }
                }
            };
        },
    });
};

/**
 * 채널 화면에 보이는 세션의 이벤트(스레드의 답 · 상태 · 코디네이터의 줄 · 끝난 스레드). 커널이 이벤트를 DB 에 덧붙인 뒤 이 이벤트이면 그 조직으로 알린다(`registry.ts`).
 *
 * ⚠ 흐르는 조각(`assistant.delta`)과 도구의 오감은 넣지 않는다. 턴이 실행되는 동안 아주 잦고, 채널에는 답의 글과 상태만 선다.
 */
export const CHANGE_EVENTS: ReadonlySet<string> = new Set([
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
