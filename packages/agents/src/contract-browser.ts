import type { RecordingHeader } from "@os-playground/session";
import { expect, it } from "vitest";

import type { Store } from "./store";
import type { BrowserCommand, BrowserLink } from "./store-browser";

/**
 * 장부 계약 가운데 사람의 브라우저(2026-11-09). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 열쇠의 해시가 하나뿐인지 · 명령이 그 조직의 세션 아래에 서는지 · 명령 하나를 한 번만 꺼내고 한 번만 답하는지만 지킨다.
 *    누가 어느 브라우저를 쓰는지와 열쇠를 확인하는 일은 도메인 · 커널이 한다.
 */
const id = (): string => crypto.randomUUID();

const header: RecordingHeader = { kind: "header", version: 1, prompt: "메일 확인해 줘", model: "claude-sonnet-5-5", recordedAt: "2026-11-09T09:00:00.000Z", sdkVersion: "0.3.318" };

const at = (second: number): string => new Date(Date.UTC(2026, 10, 9, 9, 0, second)).toISOString();

/** 명령의 때. Postgres 장부도 실제 시계를 보지 않고 넘긴 때로만 견주지만, 멀리 둔다 */
const LATER = "2099-01-01T00:00:00.000Z";

const opened = async (store: Store, tenantId: string): Promise<string> =>
    (await store.createSession({ id: id(), tenantId, header, createdAt: at(0) })).id;

const linkOf = (userId: string, extra: Partial<BrowserLink> = {}): BrowserLink =>
    ({ id: id(), userId, label: "회사 노트북", tokenHash: `${id()}${id()}`.replaceAll("-", ""), createdAt: at(1), ...extra });

const commandOf = (tenantId: string, sessionId: string, link: BrowserLink, extra: Partial<BrowserCommand> = {}): BrowserCommand =>
    ({ id: id(), tenantId, sessionId, userId: link.userId, linkId: link.id, kind: "open", input: { url: "https://mail.example.com/" }, status: "pending", createdAt: at(2), expiresAt: LATER, ...extra });

export const browserContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("열쇠의 해시는 하나뿐이고 같은 해시를 두 번 적지 못한다", async () =>
    {
        const store = await ready();
        const person = id();
        const link = linkOf(person);

        expect(await store.addBrowserLink(link)).toEqual(link);
        expect(await store.addBrowserLink({ ...linkOf(id()), tokenHash: link.tokenHash })).toBeUndefined();
        expect(await store.browserLinkByHash(link.tokenHash)).toEqual(link);
        expect(await store.browserLinkByHash("없는 해시")).toBeUndefined();
        expect(await store.listBrowserLinks(person)).toEqual([link]);
    });

    it("열쇠는 그 사람만 거두고, 거둔 열쇠도 해시로 찾히며 다시 거두지 못한다", async () =>
    {
        const store = await ready();
        const person = id();
        const link = linkOf(person);

        await store.addBrowserLink(link);
        await store.touchBrowserLink(link.id, at(5));

        expect(await store.revokeBrowserLink(id(), link.id, at(6))).toBe(false);
        expect(await store.revokeBrowserLink(person, link.id, at(6))).toBe(true);
        expect(await store.revokeBrowserLink(person, link.id, at(7))).toBe(false);
        expect(await store.browserLinkByHash(link.tokenHash)).toEqual({ ...link, lastSeenAt: at(5), revokedAt: at(6) });
    });

    it("명령은 그 열쇠로만 꺼내고, 가장 오래된 것부터 한 번만 나가며, 때가 지난 명령은 나가지 않는다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const mine = linkOf(id());
        const other = linkOf(id());

        await store.addBrowserLink(mine);
        await store.addBrowserLink(other);

        const first = commandOf(A, sessionId, mine, { createdAt: at(2) });
        const second = commandOf(A, sessionId, mine, { createdAt: at(3) });
        const stale = commandOf(A, sessionId, mine, { createdAt: at(1), expiresAt: at(4) });

        await store.addBrowserCommand(second);
        await store.addBrowserCommand(first);
        await store.addBrowserCommand(stale);

        expect(await store.takeBrowserCommand(other.id, at(10))).toBeUndefined();
        expect(await store.takeBrowserCommand(mine.id, at(10))).toEqual({ ...first, status: "taken", takenAt: at(10) });
        expect((await Promise.all([store.takeBrowserCommand(mine.id, at(11)), store.takeBrowserCommand(mine.id, at(11))])).filter((row) => row !== undefined).map((row) => row?.id)).toEqual([second.id]);
        expect(await store.takeBrowserCommand(mine.id, at(12))).toBeUndefined();
    });

    it("답은 그 명령을 꺼낸 열쇠로 꺼낸 명령에만 한 번 적히고, 끝난 명령은 다시 끝내지 못한다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const mine = linkOf(id());
        const command = commandOf(A, sessionId, mine);

        await store.addBrowserLink(mine);
        await store.addBrowserCommand(command);

        expect(await store.finishBrowserCommand(mine.id, command.id, { ok: true }, at(9))).toBe(false);
        await store.takeBrowserCommand(mine.id, at(10));
        expect(await store.finishBrowserCommand(id(), command.id, { ok: true }, at(11))).toBe(false);
        expect(await store.finishBrowserCommand(mine.id, command.id, { ok: true, title: "받은편지함" }, at(11))).toBe(true);
        expect(await store.finishBrowserCommand(mine.id, command.id, { ok: false }, at(12))).toBe(false);
        expect(await store.expireBrowserCommand(A, command.id, at(13))).toBe(false);
        expect(await store.getBrowserCommand(A, command.id)).toEqual({ ...command, status: "done", takenAt: at(10), result: { ok: true, title: "받은편지함" }, finishedAt: at(11) });
    });

    it("답이 없는 명령을 끝난 것으로 적으면 꺼내지도 답하지도 못한다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const mine = linkOf(id());
        const command = commandOf(A, sessionId, mine);

        await store.addBrowserLink(mine);
        await store.addBrowserCommand(command);

        expect(await store.expireBrowserCommand(A, command.id, at(40))).toBe(true);
        expect(await store.takeBrowserCommand(mine.id, at(41))).toBeUndefined();
        expect(await store.finishBrowserCommand(mine.id, command.id, { ok: true }, at(42))).toBe(false);
        expect((await store.getBrowserCommand(A, command.id))?.status).toBe("expired");
    });

    it("두 조직: BrowserStore.addBrowserCommand 는 다른 조직의 세션 아래에 명령을 적지 않는다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const mine = linkOf(id());
        const foreign = commandOf(B, sessionId, mine);

        await store.addBrowserLink(mine);

        expect(await store.addBrowserCommand(foreign)).toBe(false);
        expect(await store.getBrowserCommand(B, foreign.id)).toBeUndefined();
        expect(await store.getBrowserCommand(A, foreign.id)).toBeUndefined();
        expect(await store.takeBrowserCommand(mine.id, at(10))).toBeUndefined();
        expect(await store.addBrowserCommand(commandOf(A, sessionId, mine))).toBe(true);
    });

    it("두 조직: BrowserStore.getBrowserCommand · BrowserStore.expireBrowserCommand 는 다른 조직의 명령을 없는 것으로 답하고 끝내지 못한다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const mine = linkOf(id());
        const command = commandOf(A, sessionId, mine);

        await store.addBrowserLink(mine);
        await store.addBrowserCommand(command);

        expect(await store.getBrowserCommand(B, command.id)).toBeUndefined();
        expect(await store.expireBrowserCommand(B, command.id, at(30))).toBe(false);
        expect((await store.getBrowserCommand(A, command.id))?.status).toBe("pending");
    });

    it("「항상 허용」한 호스트는 사람마다 한 줄이고 대소문자를 가리지 않는다", async () =>
    {
        const store = await ready();
        const person = id();

        await store.rememberBrowserHost(person, "Mail.Example.com", at(1));
        await store.rememberBrowserHost(person, "mail.example.com", at(2));
        await store.rememberBrowserHost(id(), "docs.example.com", at(3));

        expect(await store.listBrowserHosts(person)).toEqual([{ userId: person, host: "mail.example.com", createdAt: at(1) }]);
    });
};
