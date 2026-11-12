import { describe, expect, it } from "vitest";

import { memoryStore } from "@os-playground/agents";

import { CHANGE_EVENTS, memoryChangeBus, signalingStore } from "./changes";

/**
 * 「바뀌었음」 버스. 채널에 닿는 장부의 쓰기가 끝나면 그 조직 번호로 알리고, 채널의 신호 창구가 그 알림을 받을 때만 지문을 다시 짓는다.
 */
const A = "00000000-0000-4000-8000-0000000000aa";
const B = "00000000-0000-4000-8000-0000000000bb";
const NOW = "2026-11-11T00:00:00.000Z";

const watched = (tenantId: string): { readonly bus: ReturnType<typeof memoryChangeBus>; readonly seen: Array<string> } =>
{
    const bus = memoryChangeBus();
    const seen: Array<string> = [];

    bus.subscribe(tenantId, () => seen.push(tenantId));

    return { bus, seen };
};

describe("「바뀌었음」 버스", () =>
{
    it("채널 본문에 글이 서면 그 조직으로 알린다", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.addChannelMessage(A, { id: "m1", channel: { kind: "team", teamId: "t1" }, author: { type: "user", userId: "u1" }, text: "안녕", at: NOW });

        expect(seen).toEqual([A]);
    });

    it("계획 · 스레드 끝내기 · 드라이브 쓰기 같은 채널에 닿는 쓰기도 알린다", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.removePlanItem(A, "없는 작업");
        await store.reopenThread(A, "없는 스레드");
        await store.setDriveFileMeta(A, "없는 공간", "a.md", 1, {});

        expect(seen).toEqual([A, A, A]);
    });

    it("팀 · 프로젝트 · 배포를 세우거나 고치는 것과 알림이 오고 읽히는 것도 알린다(사이드바 목록과 「내 활동」 배지가 맞춰진다)", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.createTeam(A, { id: "t1", name: "팀", createdAt: NOW });
        await store.updateInstance(A, "없는 배포", {}, NOW);
        await store.addNotification(A, { title: "알림", source: { type: "app_actor", appId: "a", appName: "앱" }, createdAt: NOW } as Parameters<typeof store.addNotification>[1]);
        await store.markNotificationRead(A, "없는 알림", NOW, "u1");

        expect(seen).toEqual([A, A, A, A]);
    });

    it("앱 화면의 댓글을 열고 · 달고 · 고치고 · 해결하고 · 지우는 쓰기는 그 조직으로 알린다(에이전트의 답이 달릴 때도 같다)", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.openWidgetThread(A, { id: "th1", sessionId: "s1", toolUseId: "tu1", appId: "app", anchor: { kind: "point", x: 1, y: 1 }, createdBy: "u1", commentId: "c1", body: "고쳐 주세요", now: NOW });
        await store.addWidgetComment(A, { id: "c2", threadId: "th1", authorKind: "agent", authorId: "inst", viaPerson: "u1", body: "고쳤어요", now: NOW });
        await store.editWidgetComment(A, { threadId: "th1", commentId: "c1", body: "다시 고쳐 주세요", now: NOW });
        await store.setWidgetThreadResolved(A, "th1", { by: "u1", at: NOW });
        await store.deleteWidgetThread(A, "th1");

        expect(seen).toEqual([A, A, A, A, A]);
    });

    it("세션을 만들면 그 세션 줄의 조직으로 알린다", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore({ ...memoryStore(), createSession: async () => { throw new Error("시험의 가짜 장부"); } }, bus.publish);

        await store.createSession({ tenantId: A } as Parameters<typeof store.createSession>[0]).catch(() => undefined);

        expect(seen).toEqual([A]);
    });

    it("배포의 실행을 잡거나 끝내면 알린다(배포 상세 › 실행 기록)", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.startRun(A, { id: "r1", deploymentId: "d1", trigger: "manual", startedAt: NOW });
        await store.settleRun(A, "r1", { sessionId: "s1" }, NOW);

        expect(seen).toEqual([A, A]);
    });

    it("두 조직: 한 조직의 쓰기는 다른 조직의 구독자에게 알리지 않는다", async () =>
    {
        const { bus, seen } = watched(B);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.addChannelMessage(A, { id: "m1", channel: { kind: "team", teamId: "t1" }, author: { type: "user", userId: "u1" }, text: "안녕", at: NOW });

        expect(seen).toEqual([]);
    });

    it("두 조직: 한 조직의 실행을 끝내도 다른 조직의 구독자(그 조직의 실행 기록)에게 알리지 않는다", async () =>
    {
        const { bus, seen } = watched(B);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.settleRun(A, "없는 실행", { sessionId: "s1" }, NOW);

        expect(seen).toEqual([]);
    });

    it("읽기와 채널에 닿지 않는 쓰기는 알리지 않는다", async () =>
    {
        const { bus, seen } = watched(A);
        const store = signalingStore(memoryStore(), bus.publish);

        await store.listChannelMessages(A, { kind: "team", teamId: "t1" });
        await store.ensureTenant({ id: A, name: "가" }, NOW);

        expect(seen).toEqual([]);
    });

    it("구독을 끊으면 더 알리지 않는다", async () =>
    {
        const bus = memoryChangeBus();
        const seen: Array<string> = [];
        const stop = bus.subscribe(A, () => seen.push(A));
        const store = signalingStore(memoryStore(), bus.publish);

        stop();
        await store.removePlanItem(A, "없는 작업");

        expect(seen).toEqual([]);
    });
});

describe("채널에 보이는 세션의 사건", () =>
{
    it("답의 글 · 사람의 말 · 세션 상태 · 끝난 스레드는 알리고, 흐르는 조각과 도구의 오감은 알리지 않는다", () =>
    {
        expect(["assistant.text", "user.said", "session.finished", "thread.completed", "channel.noted"].every((kind) => CHANGE_EVENTS.has(kind))).toBe(true);
        expect(["assistant.delta", "tool.called", "tool.returned", "hook", "context.usage"].some((kind) => CHANGE_EVENTS.has(kind))).toBe(false);
    });
});
