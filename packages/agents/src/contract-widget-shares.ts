import { expect, it } from "vitest";

import type { WidgetSnapshot } from "@os-playground/apps";
import type { RecordingHeader } from "@os-playground/session";

import type { Store } from "./store";
import type { NewWidgetShare } from "./store-widget-shares";

/**
 * 장부 계약 가운데 앱 화면의 공유(2026-11-10, 3a). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 그 조직의 세션에서 만든 공유인지만 지킨다. 누가 공유하고 보고 거두는지는 커널의 `widget-shares.ts` 가 판정한다.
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

    it("세션을 지워도 공유는 남는다. 공유는 복사본이다. 거두면 그 공유만 지워진다", async () =>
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

    it("두 조직: WidgetShareStore.saveWidgetShare · WidgetShareStore.getWidgetShare · WidgetShareStore.findWidgetShare · WidgetShareStore.deleteWidgetShare 는 다른 조직의 세션에 공유를 두지 않고, 다른 조직의 공유를 읽지도 찾지도 지우지도 않는다", async () =>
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
};
