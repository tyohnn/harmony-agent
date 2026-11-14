import { expect, it } from "vitest";

import type { WidgetSnapshot } from "@os-playground/apps";
import type { RecordingHeader } from "@os-playground/session";

import type { Store } from "./store";
import type { NewWidgetShare } from "./store-widget-shares";

/**
 * DB 계약 가운데 앱 화면의 공유(2026-11-10, 3a). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 그 조직의 세션에서 만든 공유인지만 지킨다. 누가 공유하고 보고 거두는지는 커널의 `widget-shares.ts` 가 판정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 10, 1, minute)).toISOString();

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: at(0), sdkVersion: "0.3.318", mode: "replay" });

const snapshot = (title: string): WidgetSnapshot => ({
    appId: "sample-todo",
    appName: "할 일 카드",
    tool: "list_cards",
    resourceUri: "ui://sample-todo/board.html",
    flavor: "mcp-app",
    input: {},
    result: { structuredContent: { cards: [{ id: "milk", title }] } },
    state: { selected: "milk" },
    resource: { html: "<p>보드</p>", meta: { ui: { domain: "https://sample-todo.example.com" } } },
});

const sharing = (sessionId: string, createdBy: string, minute: number, title = "우유 사기"): NewWidgetShare => ({ id: id(), sessionId, toolUseId: "toolu_board", createdBy, snapshot: snapshot(title), now: at(minute) });

export const widgetShareContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    const sessionIn = async (store: Store, tenantId: string): Promise<string> =>
        (await store.createSession({ id: id(), tenantId, header: header("할 일 카드를 보여 줘"), createdAt: at(0) })).id;

    it("공유는 (세션, 화면, 만든 사람)마다 한 줄이고, 같은 사람이 다시 저장하면 번호와 만든 때는 그대로 두고 복사본과 고친 때만 바뀐다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const jisu = id();
        const first = await store.saveWidgetShare(A, sharing(sessionId, jisu, 1));
        const again = await store.saveWidgetShare(A, sharing(sessionId, jisu, 2, "우유 두 통"));
        const other = await store.saveWidgetShare(A, sharing(sessionId, id(), 3));

        expect(again).toMatchObject({ id: first?.id, createdAt: at(1), updatedAt: at(2), snapshot: { result: { structuredContent: { cards: [{ title: "우유 두 통" }] } }, state: { selected: "milk" } } });
        expect(other?.id).not.toBe(first?.id);
        expect(await store.getWidgetShare(A, first?.id ?? "")).toEqual(again);
        expect(await store.findWidgetShare(A, { sessionId, toolUseId: "toolu_board", createdBy: jisu })).toEqual(again);
        expect(await store.findWidgetShare(A, { sessionId, toolUseId: "toolu_list", createdBy: jisu })).toBeUndefined();
    });

    it("세션을 삭제해도 공유는 남는다. 공유는 복사본이다. 거두면 그 공유만 삭제된다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const shared = await store.saveWidgetShare(A, sharing(sessionId, id(), 1));

        await store.deleteSession(A, sessionId);

        expect(await store.getWidgetShare(A, shared?.id ?? "")).toMatchObject({ id: shared?.id, sessionId });
        expect(await store.deleteWidgetShare(A, shared?.id ?? "")).toBe(true);
        expect(await store.getWidgetShare(A, shared?.id ?? "")).toBeUndefined();
        expect(await store.deleteWidgetShare(A, shared?.id ?? "")).toBe(false);
    });

    it("두 조직: WidgetShareStore.saveWidgetShare · WidgetShareStore.getWidgetShare · WidgetShareStore.findWidgetShare · WidgetShareStore.deleteWidgetShare 는 다른 조직의 세션에 공유를 두지 않고, 다른 조직의 공유를 읽지도 찾지도 삭제하지도 않는다", async () =>
    {
        const store = await ready();
        const sessionA = await sessionIn(store, A);
        const jisu = id();
        const shared = await store.saveWidgetShare(A, sharing(sessionA, jisu, 1));
        const shareId = shared?.id ?? "";

        expect(await store.saveWidgetShare(B, sharing(sessionA, jisu, 2, "남의 조직"))).toBeUndefined();
        expect(await store.getWidgetShare(B, shareId)).toBeUndefined();
        expect(await store.findWidgetShare(B, { sessionId: sessionA, toolUseId: "toolu_board", createdBy: jisu })).toBeUndefined();
        expect(await store.deleteWidgetShare(B, shareId)).toBe(false);
        expect(await store.getWidgetShare(A, shareId)).toMatchObject({ snapshot: { result: { structuredContent: { cards: [{ title: "우유 사기" }] } } } });
    });

    it("해시로 공유 하나와 그 조직을 찾고, 공개를 끄면 그 해시로 찾지 못한다. 같은 사람이 다시 공유해도 공개는 그대로다. 빈 해시는 두지도 찾지도 않는다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const jisu = id();
        const shared = await store.saveWidgetShare(A, sharing(sessionId, jisu, 1));
        const hash = `hash-${id()}`;

        expect(shared?.publicSince).toBeUndefined();
        expect(await store.setWidgetSharePublic(A, shared?.id ?? "", hash, at(2))).toMatchObject({ id: shared?.id, publicSince: at(2) });
        expect(await store.findWidgetShareByPublicHash(hash)).toMatchObject({ tenantId: A, share: { id: shared?.id, publicSince: at(2) } });

        await store.saveWidgetShare(A, sharing(sessionId, jisu, 3, "우유 두 통"));

        expect(await store.findWidgetShareByPublicHash(hash)).toMatchObject({ share: { updatedAt: at(3), publicSince: at(2) } });
        expect(await store.setWidgetSharePublic(A, shared?.id ?? "", null, at(4))).not.toHaveProperty("publicSince");
        expect(await store.findWidgetShareByPublicHash(hash)).toBeUndefined();
        expect(await store.findWidgetShareByPublicHash("")).toBeUndefined();
        expect(await store.setWidgetSharePublic(A, shared?.id ?? "", "", at(5))).toBeUndefined();
    });

    it("같은 해시는 두 공유에 서지 못한다. 이미 쓰인 해시로 공개하면 두지 않는다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const first = await store.saveWidgetShare(A, sharing(sessionId, id(), 1));
        const second = await store.saveWidgetShare(A, sharing(sessionId, id(), 2));
        const hash = `hash-${id()}`;

        await store.setWidgetSharePublic(A, first?.id ?? "", hash, at(3));

        expect(await store.setWidgetSharePublic(A, second?.id ?? "", hash, at(4))).toBeUndefined();
        expect(await store.findWidgetShareByPublicHash(hash)).toMatchObject({ share: { id: first?.id } });
        expect(await store.getWidgetShare(A, second?.id ?? "")).not.toHaveProperty("publicSince");
    });

    it("두 조직: WidgetShareStore.setWidgetSharePublic 은 다른 조직의 공유를 공개하거나 끄지 못하고, 해시로 찾은 공유는 그 공유의 조직을 함께 돌려준다", async () =>
    {
        const store = await ready();
        const sessionA = await sessionIn(store, A);
        const shared = await store.saveWidgetShare(A, sharing(sessionA, id(), 1));
        const shareId = shared?.id ?? "";
        const hash = `hash-${id()}`;

        expect(await store.setWidgetSharePublic(B, shareId, hash, at(2))).toBeUndefined();
        expect(await store.findWidgetShareByPublicHash(hash)).toBeUndefined();

        await store.setWidgetSharePublic(A, shareId, hash, at(3));

        expect(await store.setWidgetSharePublic(B, shareId, null, at(4))).toBeUndefined();
        expect(await store.findWidgetShareByPublicHash(hash)).toMatchObject({ tenantId: A, share: { id: shareId } });
    });

    it("공유 목록은 그 조직의 공유를 고친 때가 늦은 것부터 100줄까지 돌려주고, 같은 때면 번호 차례다", async () =>
    {
        const store = await ready();
        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "목록 조직" }, at(0));

        const sessionId = await sessionIn(store, tenant);
        const older = await store.saveWidgetShare(tenant, sharing(sessionId, id(), 1, "오래된 것"));
        const newer = await store.saveWidgetShare(tenant, sharing(sessionId, id(), 3, "새것"));
        const middle = await store.saveWidgetShare(tenant, sharing(sessionId, id(), 2, "가운데"));

        expect((await store.listWidgetShares(tenant)).map((share) => share.id)).toEqual([newer?.id, middle?.id, older?.id]);

        const tied = [await store.saveWidgetShare(tenant, sharing(sessionId, id(), 200)), await store.saveWidgetShare(tenant, sharing(sessionId, id(), 200))].map((share) => share?.id ?? "");

        expect((await store.listWidgetShares(tenant)).slice(0, 2).map((share) => share.id)).toEqual([...tied].sort());

        for (let minute = 4; minute < 104; minute += 1)
        {
            await store.saveWidgetShare(tenant, sharing(sessionId, id(), minute));
        }

        const listed = await store.listWidgetShares(tenant);

        expect(listed).toHaveLength(100);
        expect(listed.map((share) => share.id)).not.toContain(older?.id);
    });

    it("두 조직: WidgetShareStore.listWidgetShares 는 다른 조직의 공유를 돌려주지 않는다", async () =>
    {
        const store = await ready();
        const sessionA = await sessionIn(store, A);
        const shared = await store.saveWidgetShare(A, sharing(sessionA, id(), 1));

        expect((await store.listWidgetShares(B)).map((share) => share.id)).not.toContain(shared?.id);
        expect((await store.listWidgetShares(A)).map((share) => share.id)).toContain(shared?.id);
    });

    it("조직의 공유 설정은 정한 적이 없으면 공개 링크를 허용하고, 막으면 그 조직의 모든 공개 링크의 해시를 걷는다 — 다시 허용해도 옛 링크는 살아나지 않는다", async () =>
    {
        const store = await ready();
        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "설정 조직" }, at(0));

        const sessionId = await sessionIn(store, tenant);
        const shared = await store.saveWidgetShare(tenant, sharing(sessionId, id(), 1));
        const hash = `hash-${id()}`;
        const owner = id();

        expect(await store.getSharePolicy(tenant)).toEqual({ publicLinks: true });
        await store.setWidgetSharePublic(tenant, shared?.id ?? "", hash, at(2));

        expect(await store.setSharePolicy(tenant, { publicLinks: false, updatedBy: owner, now: at(3) })).toEqual({ publicLinks: false, updatedBy: owner, updatedAt: at(3) });
        expect(await store.findWidgetShareByPublicHash(hash)).toBeUndefined();
        expect(await store.getWidgetShare(tenant, shared?.id ?? "")).not.toHaveProperty("publicSince");

        await store.setSharePolicy(tenant, { publicLinks: true, updatedBy: owner, now: at(4) });

        expect(await store.getSharePolicy(tenant)).toMatchObject({ publicLinks: true, updatedAt: at(4) });
        expect(await store.findWidgetShareByPublicHash(hash)).toBeUndefined();
    });

    it("막은 조직에서는 setWidgetSharePublic 이 공개 링크를 켜지 않고(undefined) 끄기만 한다 — 막는 사이에 켠 링크가 다시 허용할 때 살아나지 않는다", async () =>
    {
        const store = await ready();
        const session = await sessionIn(store, A);
        const shared = await store.saveWidgetShare(A, sharing(session, id(), 1));
        const hash = `hash-${id()}`;

        await store.setSharePolicy(A, { publicLinks: false, updatedBy: id(), now: at(2) });

        expect(await store.setWidgetSharePublic(A, shared?.id ?? "", hash, at(3))).toBeUndefined();
        expect(await store.findWidgetShareByPublicHash(hash)).toBeUndefined();
        expect(await store.setWidgetSharePublic(A, shared?.id ?? "", null, at(3))).toMatchObject({ id: shared?.id });

        await store.setSharePolicy(A, { publicLinks: true, updatedBy: id(), now: at(4) });

        expect(await store.findWidgetShareByPublicHash(hash)).toBeUndefined();
    });

    it("두 조직: WidgetShareStore.getSharePolicy · WidgetShareStore.setSharePolicy 는 다른 조직의 설정을 읽지도 바꾸지도 않고, 한 조직이 막아도 다른 조직의 공개 링크는 그대로다", async () =>
    {
        const store = await ready();
        const sessionB = await sessionIn(store, B);
        const sharedB = await store.saveWidgetShare(B, sharing(sessionB, id(), 1));
        const hash = `hash-${id()}`;

        await store.setWidgetSharePublic(B, sharedB?.id ?? "", hash, at(2));
        await store.setSharePolicy(A, { publicLinks: false, updatedBy: id(), now: at(3) });

        expect(await store.getSharePolicy(A)).toMatchObject({ publicLinks: false });
        expect((await store.getSharePolicy(B)).publicLinks).toBe(true);
        expect(await store.findWidgetShareByPublicHash(hash)).toMatchObject({ tenantId: B });

        await store.setSharePolicy(A, { publicLinks: true, updatedBy: id(), now: at(4) });
    });
};
