import { randomUUID } from "node:crypto";

import { audienceOf, channelVisibility, type Member, type Store, type WidgetShare } from "@os-playground/agents";
import { canManageShare, shareNeedsConfirm, snapshotOf, type ShareSource } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import { rosterOf, seatOf, visibleRecords } from "./access";
import { appResource, getApp } from "./apps";
import { personOf, type KernelConfig } from "./config";
import { loadSession } from "./registry";
import { sessionAppConfig } from "./session-spec";

/**
 * 앱 화면의 공유(2026-11-10, 3a, `docs/decisions/2026-11-10-앱-화면의-공유는-공유한-때의-복사본이고-보기만-한다.md`).
 *
 * ⚠ **공유는 그 세션을 볼 수 있는 사람이 만든다.** 세션을 읽는 길(`loadSession`)이 판정을 맡으므로 볼 수 없는 세션(남의 DM · 비공개 채널 · 다른 조직)의
 *    화면은 `missing` 이다. 쓰기 권한(채널의 구성원)은 묻지 않는다. 공유는 그 대화에 무언가를 남기지 않는다.
 * ⚠ **공유는 복사본이다.** 만들 때 화면의 프레임(HTML)을 앱 서버에서 한 번 읽고 도구 입력 · 결과 · 화면 상태와 함께 둔다. 공유를 볼 때는 DB 만 읽고 앱 서버를
 *    호출하지 않는다. 원래 세션이 이어지거나 삭제돼도, 앱을 삭제해도 공유한 모습 그대로다.
 * ⚠ **조직보다 좁은 자리(DM · 비공개 채널)의 화면은 확인을 받아야 공유한다**(`needs-confirm`, 도메인의 `shareNeedsConfirm`). 그 대화를 볼 수 없는 사람도
 *    화면의 내용을 보게 되기 때문이다.
 * ⚠ 공유는 같은 조직의 사람 누구나 본다. 다른 조직의 사람에게는 `missing` 이다. 만든 사람이 조직에서 빠지면 `missing` 이다.
 *    끝내는 사람은 만든 사람과 조직 소유자다(도메인의 `canManageShare`).
 */
export type WidgetShareFailure = "missing" | "forbidden" | "needs-confirm" | "too-large" | "unavailable" | "public-links-off" | "view-only";

export type WidgetShareOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: WidgetShareFailure };

/** 화면에 보일 공유. 만든 사람의 이름을 붙인다 */
export interface WidgetShareView extends WidgetShare
{
    readonly createdByName: string;
}

export const fail = (reason: WidgetShareFailure): WidgetShareOutcome<never> => ({ ok: false, reason });

/**
 * 공유를 만든 사람이 아직 그 조직의 구성원이면 그 구성원. 공유의 수명을 정하는 한 곳이다. 조직 안 공유(`viewOf`)와 공개 링크(`publicShare`)가 함께 쓴다
 */
export const creatorOf = async (store: Store, tenantId: string, share: WidgetShare): Promise<Member | undefined> =>
    creatorIn(await store.listMembers(tenantId), share);

/** 이미 읽은 명부에서 공유를 만든 사람. 목록이 줄마다 명부를 다시 읽지 않게 한다 */
const creatorIn = (members: ReadonlyArray<Member>, share: WidgetShare): Member | undefined => members.find((each) => each.userId === share.createdBy);

/** 화면에 세울 만든 사람의 이름 */
const creatorName = (member: Member): string => member.name || "이름 없는 사람";

/**
 * 만든 사람의 이름을 붙인 공유. 만든 사람이 조직에서 빠졌으면 없다.
 *
 * ⚠ 공유는 만든 사람이 조직에 있는 동안만 산다(보안 리뷰 2026-11-10). 빠진 사람이 남긴 화면이 그 사람의 범위를 넘어 남지 않게 한다.
 */
export const viewOf = async (share: WidgetShare, config: KernelConfig): Promise<WidgetShareView | undefined> =>
{
    const member = await creatorOf(config.store, config.tenantId, share);

    return member === undefined ? undefined : { ...share, createdByName: creatorName(member) };
};

const shown = async (share: WidgetShare | undefined, config: KernelConfig): Promise<WidgetShareOutcome<WidgetShareView>> =>
{
    const view = share === undefined ? undefined : await viewOf(share, config);

    return view === undefined ? fail("missing") : { ok: true, value: view };
};

/** 그 세션의 넓이. 조직의 세션 · 공개 채널 · 비공개 채널 · 한 사람의 DM 가운데 하나다. 세션이 삭제됐으면 없다 */
export const sourceOf = async (sessionId: string, config: KernelConfig): Promise<ShareSource | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    if (record === undefined)
    {
        return undefined;
    }

    const audience = audienceOf(await seatOf(record, config));

    switch (audience.kind)
    {
        case "org":
            return "org";
        case "person":
            return "person";
        case "channel":
            return channelVisibility(await rosterOf(config), audience.channel) === "public" ? "public-channel" : "private-channel";
        case "nobody":
            // ⚠ 걷은 자리의 세션(2026-11-20)은 넓이가 없는 것과 같다
            return undefined;
    }
};

/** 그 화면의 마지막 상태(`window.openai.setWidgetState`). 없으면 없다 */
const stateOf = (events: ReadonlyArray<SessionEvent>, toolUseId: string): unknown =>
    [...events].reverse().find((event): event is Extract<SessionEvent, { kind: "app.state" }> => event.kind === "app.state" && event.toolUseId === toolUseId)?.state;

/**
 * 세션의 화면 하나를 조직에 공유한다. 같은 사람이 같은 화면을 다시 공유하면 번호는 그대로 두고 복사본을 지금 모습으로 바꾼다.
 *
 * ⚠ 프레임을 읽지 못하면(앱을 삭제했거나 앱 서버가 답하지 않으면) `unavailable` 이고 공유하지 않는다.
 * ⚠ **프레임은 그 세션의 실행 주체만 읽는다**(`sessionAppConfig`, 보안 리뷰 2026-11-18). 읽는 부름에 실행 주체(프로젝트를 만든 사람 · DM 을 연 사람)의
 *    연결이 실리므로, 보기만 하는 사람이 공유하면 `view-only` 이고 앱 서버를 부르지 않는다.
 */
export const shareWidget = async (sessionId: string, toolUseId: string, input: { readonly confirm: boolean }, config: KernelConfig, now: Date = new Date()): Promise<WidgetShareOutcome<WidgetShareView>> =>
{
    const person = personOf(config);
    const session = person === undefined ? undefined : await loadSession(sessionId, config);
    const events = session?.events.map((timed) => timed.event) ?? [];
    const widget = events.find((event): event is Extract<SessionEvent, { kind: "app.widget" }> => event.kind === "app.widget" && event.toolUseId === toolUseId);
    const source = widget === undefined ? undefined : await sourceOf(sessionId, config);

    if (person === undefined || widget === undefined || source === undefined)
    {
        return fail("missing");
    }

    if (shareNeedsConfirm(source) && !input.confirm)
    {
        return fail("needs-confirm");
    }

    const scoped = await sessionAppConfig(sessionId, config);

    if (!scoped.ok)
    {
        return fail(scoped.reason === "view-only" ? "view-only" : "missing");
    }

    const [resource, app] = await Promise.all([appResource(widget.appId, widget.resourceUri, scoped.config), getApp(widget.appId, config)]);

    if (!resource.ok)
    {
        return fail("unavailable");
    }

    const made = snapshotOf(widget, stateOf(events, toolUseId), resource.value, app?.name ?? widget.appId);

    if (!made.ok)
    {
        return fail("too-large");
    }

    const saved = await config.store.saveWidgetShare(config.tenantId, { id: randomUUID(), sessionId, toolUseId, createdBy: person.userId, snapshot: made.snapshot, now: now.toISOString() });

    return shown(saved, config);
};

/** 호출한 사람이 그 화면을 공유했으면 그 공유. 볼 수 없는 세션이면 `undefined` 다 */
export const myWidgetShare = async (sessionId: string, toolUseId: string, config: KernelConfig): Promise<WidgetShareView | undefined> =>
{
    const person = personOf(config);

    if (person === undefined || (await loadSession(sessionId, config)) === undefined)
    {
        return undefined;
    }

    const found = await config.store.findWidgetShare(config.tenantId, { sessionId, toolUseId, createdBy: person.userId });

    return found === undefined ? undefined : viewOf(found, config);
};

/**
 * 공유 하나. 같은 조직의 사람이면 그 세션을 볼 수 없어도 본다. DB 만 읽고 앱 서버를 호출하지 않는다
 */
export const widgetShare = async (shareId: string, config: KernelConfig): Promise<WidgetShareOutcome<WidgetShareView>> =>
{
    return shown(personOf(config) === undefined ? undefined : await config.store.getWidgetShare(config.tenantId, shareId), config);
};

/** 공유를 끝낸다. 만든 사람과 조직 소유자만 끝낸다 */
export const revokeShare = async (shareId: string, config: KernelConfig): Promise<WidgetShareOutcome<true>> =>
{
    const person = personOf(config);
    const share = person === undefined ? undefined : await config.store.getWidgetShare(config.tenantId, shareId);

    if (person === undefined || share === undefined)
    {
        return fail("missing");
    }

    if (!canManageShare(share, { userId: person.userId, owner: config.principal.kind === "person" && config.principal.role === "owner" }))
    {
        return fail("forbidden");
    }

    return (await config.store.deleteWidgetShare(config.tenantId, shareId)) ? { ok: true, value: true } : fail("missing");
};

/**
 * 조직의 공유 목록의 한 줄(5단계). 원래 대화의 번호(`sessionId`)는 호출한 사람이 그 세션을 볼 수 있을 때만 싣는다
 */
export interface SharedWidgetRow
{
    readonly id: string;
    readonly appName: string;
    readonly createdByName: string;
    readonly updatedAt: string;
    /** 공개 링크가 켜졌는가 */
    readonly public: boolean;
    /** 끝내고 공개를 끌 수 있는가(도메인의 `canManageShare`) */
    readonly canManage: boolean;
    readonly sessionId?: string;
}

/**
 * 조직의 공유 목록(5단계). 같은 조직의 구성원이면 누구나 본다. 공유는 같은 조직 누구나 링크로 보므로 목록도 같다(사람이 고름).
 *
 * ⚠ 만든 사람이 조직에서 빠진 공유는 싣지 않는다(`creatorIn`, 링크와 같은 수명이다). 볼 수 없는 대화(남의 DM · 들어가지 않은 비공개 채널)의
 *    공유도 싣지 않는다(만든 사람 자신의 것과 세션을 삭제한 공유는 싣는다).
 * ⚠ 원래 대화의 번호는 그 세션을 볼 수 있을 때만 싣는다(`visibleRecords`). 남의 DM · 들어가지 않은 비공개 채널 · 삭제한 세션은 번호도 싣지 않는다.
 *    세션은 줄마다 나란히 읽고, 줄은 `WIDGET_SHARE_LIST_MAX` 까지다.
 */
export const sharedWidgets = async (config: KernelConfig): Promise<ReadonlyArray<SharedWidgetRow>> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return [];
    }

    const [shares, members] = await Promise.all([config.store.listWidgetShares(config.tenantId), config.store.listMembers(config.tenantId)]);
    const live = shares.flatMap((share) =>
    {
        const creator = creatorIn(members, share);

        return creator === undefined ? [] : [{ share, name: creatorName(creator) }];
    });
    const records = await Promise.all(live.map(({ share }) => config.store.getSession(config.tenantId, share.sessionId)));
    const standing = new Set(records.flatMap((record) => (record === undefined ? [] : [record.id])));
    const visible = new Set((await visibleRecords(records.filter((record) => record !== undefined), config)).map((record) => record.id));
    const owner = config.principal.kind === "person" && config.principal.role === "owner";
    // ⚠ 볼 수 없는 대화(남의 DM · 들어가지 않은 비공개 채널)의 공유는 싣지 않는다. 링크로는 열리지만, 목록이 링크를 모르는 사람에게
    //    숨은 대화의 화면을 드러내지 않게 한다(보안 리뷰, 사람이 고름). 만든 사람 자신과 세션을 삭제한 공유는 싣는다
    const listed = live.filter(({ share }) => share.createdBy === person.userId || !standing.has(share.sessionId) || visible.has(share.sessionId));

    return listed.map(({ share, name }) => ({
        id: share.id,
        appName: share.snapshot.appName,
        createdByName: name,
        updatedAt: share.updatedAt,
        public: share.publicSince !== undefined,
        canManage: canManageShare(share, { userId: person.userId, owner }),
        ...(visible.has(share.sessionId) ? { sessionId: share.sessionId } : {}),
    }));
};

