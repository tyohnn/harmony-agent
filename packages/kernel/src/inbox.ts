import { randomUUID } from "node:crypto";

import { canRead, canSeeChannel, canSeeSession, type NoticeSource, type Notification, type Roster } from "@os-playground/agents";
import { readNotice, type NoticeInput } from "@os-playground/apps";

import { rosterOf, seatOf } from "./access";
import { ensureTenant, type KernelConfig } from "./config";

/**
 * 조직의 받은편지함(9단계). 앱의 `notify`(`app-api.ts`)가 `postToInbox` 로 올린다. 에이전트가 보고하던 시스템 도구 `inbox.report` 는 2026-11-06 에 걷었다.
 *
 * ⚠ **올리는 쪽은 보낸 이를 적는다.** 앱이면 `app_actor` 에 앱과 앱을 호출한 세션 · 고용한 에이전트를, 에이전트면 `session_actor` 에 세션과 고용한 에이전트를
 *    적는다. 에이전트의 보고에는 그 세션이 선 채널 · 스레드도 적는다. 판정(그 앱에 `notify` 권한이 있는지, 그 에이전트가 보고해도 되는지)은
 *    올리기 전에 호출하는 쪽이 한다.
 * ⚠ 제목은 80자, 본문은 1000자까지다. 넘거나 제목이 비면 올리지 않고 이유를 돌려준다.
 * ⚠ **받는 사람이 정해진 알림은 그 사람에게만 서고, 읽음은 사람마다다**(2026-11-09). 사람이 호출하면 DB 에 그 사람을 읽는 사람(`reader`)으로 넘긴다.
 *    채널의 멘션은 받는 사람이 그 채널을 지금도 볼 때만 선다.
 * ⚠ **알림은 그 알림이 나온 대화를 볼 수 있는 사람에게만 선다(12b).** 비공개 채널의 코디네이터가 올린 보고나 남의 DM 에서 호출된 앱의 알림이
 *    조직 모두의 받은편지함으로 새지 않게 한다. 나온 세션이 있으면 그 세션을, 세션이 삭제됐으면 적힌 채널을 판정하고, 둘 다 없으면 모두 본다.
 */
export type InboxPost = { readonly ok: true; readonly notification: Notification } | { readonly ok: false; readonly reason: string };

/** 받은편지함에 알림 하나를 올린다 */
export const postToInbox = async (notice: NoticeInput, source: NoticeSource, config: KernelConfig, now: Date = new Date()): Promise<InboxPost> =>
{
    const read = readNotice(notice);

    if (!read.ok)
    {
        return read;
    }

    await ensureTenant(config);

    const notification = await config.store.addNotification(config.tenantId, {
        id: randomUUID(),
        title: read.value.title,
        ...(read.value.body === undefined ? {} : { body: read.value.body }),
        source,
        createdAt: now.toISOString(),
    });

    return { ok: true, notification };
};

/** 호출하는 쪽이 그 알림이 나온 대화를 보는가 */
const seesSource = async (source: NoticeSource, roster: Roster, config: KernelConfig): Promise<boolean> =>
{
    // ⚠ 메모리의 충돌은 그 공간을 읽는 사람에게만 선다. DM 공간은 그 사람만 본다(조직 소유자도 아니다)
    if (source.type === "memory_compiler")
    {
        return config.principal.kind === "person" && canRead(roster, { type: "user", userId: config.principal.userId }, source.space);
    }

    if (source.type === "channel_mention" || source.type === "workflow_approval")
    {
        return canSeeChannel(config.principal, source.channel, roster);
    }

    const record = source.sessionId === undefined ? undefined : await config.store.getSession(config.tenantId, source.sessionId);

    if (record !== undefined)
    {
        return canSeeSession(config.principal, await seatOf(record, config), roster);
    }

    return source.type !== "session_actor" || source.channel === undefined || canSeeChannel(config.principal, source.channel, roster);
};

/** 받은편지함을 읽는 사람. 사람이 호출하면 그 사람이고, 시스템이면 없다(받는 사람이 정해지지 않은 알림만 보고 읽음은 싣지 않는다) */
const readerOf = (config: KernelConfig): { readonly reader?: string } => (config.principal.kind === "person" ? { reader: config.principal.userId } : {});

const visible = async (notifications: ReadonlyArray<Notification>, config: KernelConfig): Promise<ReadonlyArray<Notification>> =>
{
    // ⚠ 받는 사람이 정해진 알림은 그 사람에게만 선다. 시스템으로 읽어도 빼서, 앱 · 에이전트가 남의 멘션 글을 꺼내는 길이 생기지 않게 한다(보안 리뷰 2026-11-09)
    if (config.principal.kind === "system")
    {
        return notifications.filter((notification) => notification.recipient === undefined);
    }

    if (notifications.length === 0)
    {
        return notifications;
    }

    const roster = await rosterOf(config);
    const seen = await Promise.all(notifications.map((notification) => seesSource(notification.source, roster, config)));

    return notifications.filter((_, index) => seen[index] === true);
};

/** 받은편지함. 최근 것이 앞이고, 호출하는 쪽이 볼 수 있는 알림만 준다 */
export const listInbox = async (config: KernelConfig, filter: { readonly unread?: boolean; readonly limit?: number } = {}): Promise<ReadonlyArray<Notification>> =>
    visible(await config.store.listNotifications(config.tenantId, { limit: 100, ...filter, ...readerOf(config) }), config);

/** 알림 하나를 읽음으로 적는다. 없거나 볼 수 없는 알림은 `undefined` 다 */
export const readNotification = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<Notification | undefined> =>
{
    const found = (await listInbox(config, { limit: 1000 })).find((notification) => notification.id === id);

    const { reader } = readerOf(config);

    // ⚠ 읽음은 사람마다다. 시스템은 읽음을 적지 않는다
    return found === undefined || reader === undefined ? undefined : config.store.markNotificationRead(config.tenantId, id, now.toISOString(), reader);
};
