import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { BrowserCommand, BrowserLink, BrowserLinkView, Store } from "@os-playground/agents";

/**
 * 사람의 브라우저(확장)를 잇는 열쇠와 그 확장에 나르는 명령(2026-11-09,
 * `docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md`).
 *
 * ⚠ **열쇠의 원문은 만든 답에만 있다.** 장부에는 SHA-256 해시만 적고, 목록에는 해시도 싣지 않는다. 초대 토큰과 같은 방식이다.
 * ⚠ **확장은 열쇠로만 들어온다.** 사람의 쿠키를 보지 않는다. 거둔 열쇠는 다음 요청부터 `unauthorized` 이고, 그 열쇠가 꺼낸 명령에만 답할 수 있다.
 * ⚠ 명령은 장부의 표로 나른다. 명령을 적은 인스턴스와 확장이 묻는 인스턴스가 달라도 된다(Vercel 함수는 WebSocket 을 들고 있지 못한다).
 * ⚠ 시계와 기다림은 넣어 받는다(`clock`). 테스트가 진짜로 기다리지 않는다.
 */
export const LINK_TOKEN_PREFIX = "osb_";

/** 확장이 명령을 기다리는 가장 긴 시간 */
export const LONG_POLL_MS = 25_000;

/** 도구가 확장의 답을 기다리는 시간 */
export const COMMAND_TIMEOUT_MS = 30_000;

/** 장부를 다시 읽는 간격 */
const POLL_EVERY_MS = 300;

/** 라벨은 사람이 알아보는 이름이라 짧게 둔다 */
const LABEL_LIMIT = 60;

export interface Clock
{
    readonly now: () => number;
    readonly sleep: (ms: number) => Promise<void>;
}

export const realClock: Clock = {
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");

const iso = (ms: number): string => new Date(ms).toISOString();

/** 화면과 판정에 싣는 열쇠의 모양. 해시는 싣지 않는다 */
export interface BrowserLinkSummary
{
    readonly id: string;
    readonly label: string;
    readonly createdAt: string;
    readonly lastSeenAt?: string;
    readonly revokedAt?: string;
}

const summaryOf = (link: BrowserLink): BrowserLinkSummary => ({
    id: link.id,
    label: link.label,
    createdAt: link.createdAt,
    ...(link.lastSeenAt === undefined ? {} : { lastSeenAt: link.lastSeenAt }),
    ...(link.revokedAt === undefined ? {} : { revokedAt: link.revokedAt }),
});

/** 도메인의 판정(`browserTarget`)에 넘기는 모양 */
export const linkView = (link: BrowserLink): BrowserLinkView => ({
    id: link.id,
    userId: link.userId,
    lastSeenAt: link.lastSeenAt === undefined ? undefined : Date.parse(link.lastSeenAt),
    revoked: link.revokedAt !== undefined,
});

/** 그 사람의 열쇠 가운데 거두지 않았고 확장이 가장 최근에 물은 것. 판정의 재료다 */
export const freshestLink = async (store: Store, userId: string): Promise<BrowserLink | undefined> =>
    (await store.listBrowserLinks(userId))
        .filter((link) => link.revokedAt === undefined && link.lastSeenAt !== undefined)
        .sort((a, b) => (b.lastSeenAt ?? "").localeCompare(a.lastSeenAt ?? ""))[0];

export type CreatedLink = { readonly kind: "created"; readonly link: BrowserLinkSummary; readonly token: string } | { readonly kind: "invalid"; readonly reason: string };

export const createBrowserLink = async (userId: string, label: string, store: Store, clock: Clock = realClock): Promise<CreatedLink> =>
{
    const name = label.trim();

    if (name === "" || name.length > LABEL_LIMIT)
    {
        return { kind: "invalid", reason: `이름은 1자에서 ${String(LABEL_LIMIT)}자 사이로 적어 주세요.` };
    }

    const token = `${LINK_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const link: BrowserLink = { id: randomUUID(), userId, label: name, tokenHash: tokenHash(token), createdAt: iso(clock.now()) };
    const added = await store.addBrowserLink(link);

    if (added === undefined)
    {
        throw new Error("잇기 열쇠의 해시가 겹쳤다");
    }

    return { kind: "created", link: summaryOf(added), token };
};

export const listBrowserLinks = async (userId: string, store: Store): Promise<ReadonlyArray<BrowserLinkSummary>> =>
    (await store.listBrowserLinks(userId)).map(summaryOf);

export const revokeBrowserLink = async (userId: string, linkId: string, store: Store, clock: Clock = realClock): Promise<"revoked" | "missing"> =>
    (await store.revokeBrowserLink(userId, linkId, iso(clock.now()))) ? "revoked" : "missing";

/** 확장이 보낸 열쇠로 그 열쇠의 줄을 찾는다. 모양이 다르거나 없거나 거둔 열쇠면 없다 */
const linkOfToken = async (token: string, store: Store): Promise<BrowserLink | undefined> =>
{
    if (!token.startsWith(LINK_TOKEN_PREFIX) || token.length > 200)
    {
        return undefined;
    }

    const link = await store.browserLinkByHash(tokenHash(token));

    return link === undefined || link.revokedAt !== undefined ? undefined : link;
};

/** 확장이 보낸 열쇠가 지금 쓸 수 있는 열쇠인가. 창구가 본문을 읽기 전에 부른다 */
export const browserLinkValid = async (token: string, store: Store): Promise<boolean> => (await linkOfToken(token, store)) !== undefined;

/** 확장에 건네는 명령의 모양. 조직 · 세션 · 사람의 번호는 싣지 않는다 */
export interface OutgoingCommand
{
    readonly id: string;
    readonly kind: string;
    readonly input: Readonly<Record<string, unknown>>;
}

/**
 * 확장이 다음 명령을 묻는다. 기다리는 명령이 있으면 바로, 없으면 `waitMs` 까지 장부를 다시 읽으며 기다린다.
 * ⚠ 물을 때마다 그 열쇠가 마지막으로 물은 때를 적는다. 판정(`browserTarget`)이 이 때로 확장이 이어졌는지 본다.
 */
export const nextBrowserCommand = async (token: string, waitMs: number, store: Store, clock: Clock = realClock): Promise<OutgoingCommand | undefined | "unauthorized"> =>
{
    const link = await linkOfToken(token, store);

    if (link === undefined)
    {
        return "unauthorized";
    }

    const deadline = clock.now() + Math.max(0, Math.min(waitMs, LONG_POLL_MS));

    await store.touchBrowserLink(link.id, iso(clock.now()));

    for (;;)
    {
        const taken = await store.takeBrowserCommand(link.id, iso(clock.now()));

        if (taken !== undefined)
        {
            return { id: taken.id, kind: taken.kind, input: taken.input };
        }

        if (clock.now() >= deadline)
        {
            return undefined;
        }

        await clock.sleep(POLL_EVERY_MS);
    }
};

/** 확장이 명령에 답한다. 그 열쇠가 꺼낸 명령에 처음 온 답만 받는다 */
export const answerBrowserCommand = async (token: string, commandId: string, result: Readonly<Record<string, unknown>>, store: Store, clock: Clock = realClock): Promise<"accepted" | "ignored" | "unauthorized"> =>
{
    const link = await linkOfToken(token, store);

    if (link === undefined)
    {
        return "unauthorized";
    }

    return (await store.finishBrowserCommand(link.id, commandId, result, iso(clock.now()))) ? "accepted" : "ignored";
};

export type IssuedCommand =
    | { readonly kind: "done"; readonly result: Readonly<Record<string, unknown>> }
    | { readonly kind: "timeout" }
    | { readonly kind: "missing" };

export const TIMEOUT_REASON = "브라우저가 30초 안에 답하지 않았어요. 확장이 켜져 있는지 확인해 주세요.";

/**
 * 세션의 이름으로 그 사람의 확장에 명령을 내고 답을 기다린다. 볼 수 있는 세션인지는 부른 쪽(시스템 도구)이 먼저 판정했다.
 * ⚠ 장부가 그 세션이 그 조직의 것인지 다시 본다(`addBrowserCommand`). 아니면 `missing` 이다.
 * ⚠ 기다리다 때가 지나면 명령을 끝난 것으로 적어 확장이 늦게 꺼내지 못하게 한다.
 */
export const issueBrowserCommand = async (
    command: { readonly tenantId: string; readonly sessionId: string; readonly link: BrowserLink; readonly kind: string; readonly input: Readonly<Record<string, unknown>> },
    store: Store,
    options: { readonly clock?: Clock; readonly timeoutMs?: number } = {},
): Promise<IssuedCommand> =>
{
    const clock = options.clock ?? realClock;
    const timeoutMs = options.timeoutMs ?? COMMAND_TIMEOUT_MS;
    const started = clock.now();
    const row: BrowserCommand = {
        id: randomUUID(),
        tenantId: command.tenantId,
        sessionId: command.sessionId,
        userId: command.link.userId,
        linkId: command.link.id,
        kind: command.kind,
        input: command.input,
        status: "pending",
        createdAt: iso(started),
        expiresAt: iso(started + timeoutMs),
    };

    if (!await store.addBrowserCommand(row))
    {
        return { kind: "missing" };
    }

    for (;;)
    {
        const now = await store.getBrowserCommand(command.tenantId, row.id);

        if (now?.status === "done")
        {
            return { kind: "done", result: now.result ?? {} };
        }

        if (now === undefined || now.status === "expired" || clock.now() - started >= timeoutMs)
        {
            // ⚠ 끝내기 직전에 답이 왔을 수 있다. 끝내지 못했으면 다시 읽어 그 답을 돌려준다
            if (!await store.expireBrowserCommand(command.tenantId, row.id, iso(clock.now())))
            {
                const late = await store.getBrowserCommand(command.tenantId, row.id);

                if (late?.status === "done")
                {
                    return { kind: "done", result: late.result ?? {} };
                }
            }

            return { kind: "timeout" };
        }

        await clock.sleep(POLL_EVERY_MS);
    }
};
