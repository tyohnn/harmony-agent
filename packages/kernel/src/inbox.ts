import { randomUUID } from "node:crypto";

import type { NoticeSource, Notification } from "@os-playground/agents";
import { readNotice, type NoticeInput } from "@os-playground/apps";

import { ensureTenant, readConfig, type KernelConfig } from "./config";

/**
 * 조직의 받은편지함(9단계). 앱의 `notify`(`app-api.ts`)와 시스템 도구(10c)의 `inbox.report`(`system-tools/inbox.ts`)가 같은 함수(`postToInbox`)로 올린다.
 *
 * ⚠ **올리는 쪽은 보낸 이를 적는다.** 앱이면 `app_actor` 에 앱과 앱을 부른 세션 · 배포를, 에이전트면 `session_actor` 에 세션과 배포를
 *    적는다. 에이전트의 보고에는 그 세션이 선 채널 · 스레드도 적는다. 판정(그 앱에 `notify` 권한이 있는지, 그 에이전트가 보고해도 되는지)은
 *    올리기 전에 부르는 쪽이 한다.
 * ⚠ 제목은 80자, 본문은 1000자까지다. 넘거나 제목이 비면 올리지 않고 까닭을 돌려준다.
 */
export type InboxPost = { readonly ok: true; readonly notification: Notification } | { readonly ok: false; readonly reason: string };

/** 받은편지함에 알림 하나를 올린다 */
export const postToInbox = async (notice: NoticeInput, source: NoticeSource, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<InboxPost> =>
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

/** 받은편지함. 최근 것이 앞이다 */
export const listInbox = async (config: KernelConfig = readConfig(), filter: { readonly unread?: boolean; readonly limit?: number } = {}): Promise<ReadonlyArray<Notification>> =>
    config.store.listNotifications(config.tenantId, { limit: 100, ...filter });

/** 알림 하나를 읽음으로 적는다. 없는 알림은 `undefined` 다 */
export const readNotification = async (id: string, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Notification | undefined> =>
    config.store.markNotificationRead(config.tenantId, id, now.toISOString());
