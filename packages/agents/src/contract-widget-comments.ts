import { expect, it } from "vitest";

import type { RecordingHeader } from "@os-playground/session";

import type { Store } from "./store";
import type { NewWidgetThread } from "./store-widget-comments";

/**
 * DB 계약 가운데 앱 화면에 단 댓글(2026-11-09, 2a). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 그 조직의 세션인지만 지킨다. 누가 그 세션을 보는지, 누가 고치고 삭제하는지는 커널의 `widget-comments.ts` 가 판정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 9, 1, minute)).toISOString();

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: at(0), sdkVersion: "0.3.318", mode: "replay" });

const opening = (sessionId: string, minute: number, extra: Partial<NewWidgetThread> = {}): NewWidgetThread => ({
    id: id(),
    sessionId,
    toolUseId: "toolu_board",
    appId: "sample-todo",
    anchor: { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)" },
    createdBy: id(),
    commentId: id(),
    body: "이 카드 이름을 바꿔 주세요",
    now: at(minute),
    ...extra,
});

export const widgetCommentContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    const sessionIn = async (store: Store, tenantId: string): Promise<string> =>
        (await store.createSession({ id: id(), tenantId, header: header("할 일 카드를 보여 줘"), createdAt: at(0) })).id;

    it("스레드는 첫 댓글과 함께 열리고, 답 · 고치기 · 해결 · 다시 열기가 그 스레드에 남는다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const opened = await store.openWidgetThread(A, opening(sessionId, 1));

        expect(opened?.comments.map((comment) => comment.body)).toEqual(["이 카드 이름을 바꿔 주세요"]);

        const threadId = opened?.id ?? "";
        const reply = await store.addWidgetComment(A, { id: id(), threadId, authorKind: "person", authorId: id(), body: "「우유 두 통」은 어때요?", now: at(2) });
        const edited = await store.editWidgetComment(A, { threadId, commentId: reply?.id ?? "", body: "「우유 두 통 사기」는 어때요?", now: at(3) });

        expect(edited).toMatchObject({ body: "「우유 두 통 사기」는 어때요?", editedAt: at(3) });

        const resolver = id();

        expect(await store.setWidgetThreadResolved(A, threadId, { by: resolver, at: at(4) })).toMatchObject({ resolvedAt: at(4), resolvedBy: resolver });

        const reopened = await store.setWidgetThreadResolved(A, threadId, undefined);

        expect(reopened?.resolvedAt).toBeUndefined();
        expect(reopened?.resolvedBy).toBeUndefined();
        expect((await store.getWidgetThread(A, threadId))?.comments.map((comment) => comment.body)).toEqual(["이 카드 이름을 바꿔 주세요", "「우유 두 통 사기」는 어때요?"]);
    });

    it("목록은 새 스레드부터 돌려주고, 화면과 해결 여부로 거를 수 있다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const old = await store.openWidgetThread(A, opening(sessionId, 1));
        const other = await store.openWidgetThread(A, opening(sessionId, 2, { toolUseId: "toolu_list" }));
        const fresh = await store.openWidgetThread(A, opening(sessionId, 3));

        await store.setWidgetThreadResolved(A, fresh?.id ?? "", { by: id(), at: at(4) });

        expect((await store.listWidgetThreads(A, { sessionId })).map((thread) => thread.id)).toEqual([fresh?.id, other?.id, old?.id]);
        expect((await store.listWidgetThreads(A, { sessionId, toolUseId: "toolu_board" })).map((thread) => thread.id)).toEqual([fresh?.id, old?.id]);
        expect((await store.listWidgetThreads(A, { sessionId, resolved: false })).map((thread) => thread.id)).toEqual([other?.id, old?.id]);
        expect((await store.listWidgetThreads(A, { sessionId, resolved: true })).map((thread) => thread.id)).toEqual([fresh?.id]);
    });

    it("스레드를 삭제하면 그 댓글이 함께 삭제되고, 세션을 삭제하면 그 세션의 스레드가 함께 삭제된다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const first = await store.openWidgetThread(A, opening(sessionId, 1));
        const second = await store.openWidgetThread(A, opening(sessionId, 2));

        expect(await store.deleteWidgetThread(A, first?.id ?? "")).toBe(true);
        expect(await store.deleteWidgetThread(A, first?.id ?? "")).toBe(false);
        expect(await store.getWidgetThread(A, first?.id ?? "")).toBeUndefined();
        expect(await store.addWidgetComment(A, { id: id(), threadId: first?.id ?? "", authorKind: "person", authorId: id(), body: "늦은 답", now: at(3) })).toBeUndefined();

        await store.deleteSession(A, sessionId);

        expect(await store.getWidgetThread(A, second?.id ?? "")).toBeUndefined();
        expect(await store.listWidgetThreads(A, { sessionId })).toEqual([]);
    });

    it("두 조직: WidgetCommentStore.openWidgetThread · WidgetCommentStore.listWidgetThreads · WidgetCommentStore.getWidgetThread · WidgetCommentStore.addWidgetComment · WidgetCommentStore.editWidgetComment · WidgetCommentStore.setWidgetThreadResolved · WidgetCommentStore.deleteWidgetThread 는 다른 조직의 세션에 스레드를 열지 않고, 다른 조직의 스레드를 목록에 싣지도 읽지도 답하지도 고치지도 해결하지도 삭제하지도 않는다", async () =>
    {
        const store = await ready();
        const sessionId = await sessionIn(store, A);
        const opened = await store.openWidgetThread(A, opening(sessionId, 1));
        const threadId = opened?.id ?? "";
        const commentId = opened?.comments[0]?.id ?? "";

        expect(await store.openWidgetThread(B, opening(sessionId, 2))).toBeUndefined();
        expect(await store.listWidgetThreads(B, { sessionId })).toEqual([]);
        expect(await store.getWidgetThread(B, threadId)).toBeUndefined();
        expect(await store.addWidgetComment(B, { id: id(), threadId, authorKind: "person", authorId: id(), body: "남의 조직", now: at(2) })).toBeUndefined();
        expect(await store.editWidgetComment(B, { threadId, commentId, body: "덮어쓰기", now: at(3) })).toBeUndefined();
        expect(await store.setWidgetThreadResolved(B, threadId, { by: id(), at: at(4) })).toBeUndefined();
        expect(await store.deleteWidgetThread(B, threadId)).toBe(false);
        expect(await store.getWidgetThread(A, threadId)).toMatchObject({ comments: [{ body: "이 카드 이름을 바꿔 주세요" }] });
        expect((await store.getWidgetThread(A, threadId))?.resolvedAt).toBeUndefined();
    });
};
