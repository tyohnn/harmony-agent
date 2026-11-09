import { describe, expect, it } from "vitest";

import { readAction } from "./bridge";
import { pinsOf, readAnchor, readCommentBody, threadsInView, type WidgetThreadView } from "./comment";

const notify = (method: string, params: unknown) => ({ jsonrpc: "2.0", method, params });

const rect = { left: 10, top: 20, width: 100, height: 30 };

const thread = (id: string, at: string, extra: Partial<WidgetThreadView> = {}): WidgetThreadView => ({
    id,
    sessionId: "s1",
    toolUseId: "t1",
    appId: "sample-todo",
    anchor: { kind: "point", x: 10, y: 20 },
    createdBy: "u1",
    createdAt: at,
    comments: [{ id: `${id}-c1`, threadId: id, authorKind: "person", authorId: "u1", authorName: "김지수", body: "고쳐 주세요", createdAt: at }],
    ...extra,
});

describe("화면 댓글의 고정점", () =>
{
    it("화면이 고른 자리는 os/anchor 알림으로 오고 글 · 요소 · 점 가운데 하나와 화면 안의 사각형을 읽는다. 모르는 종류는 동작이 아니다", () =>
    {
        expect(readAction(notify("os/anchor", { anchor: { kind: "text", text: "우유 사기" }, rect }))).toEqual({ kind: "anchor", anchor: { kind: "text", text: "우유 사기", truncated: false }, rect });
        expect(readAction(notify("os/anchor", { anchor: { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)", point: { x: 12.5, y: 50 } }, rect }))).toEqual({
            kind: "anchor",
            anchor: { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)", point: { x: 12.5, y: 50 } },
            rect,
        });
        expect(readAction(notify("os/anchor", { anchor: { kind: "point", x: 65, y: 50 }, rect }))).toEqual({ kind: "anchor", anchor: { kind: "point", x: 65, y: 50 }, rect });
        expect(readAction(notify("os/anchor", { anchor: { kind: "region" }, rect }))).toEqual({ kind: "unknown", method: "os/anchor" });
        expect(readAction(notify("os/anchor", { anchor: { kind: "point", x: 1, y: 1 } }))).toEqual({ kind: "unknown", method: "os/anchor" });
    });

    it("점은 가로 · 세로 0 이상 100 이하의 % 이고, 그 밖이거나 수가 아니면 버린다 — 어디를 눌렀는지만 말하고 화면의 크기는 말하지 않는다", () =>
    {
        expect(readAnchor({ kind: "point", x: 0, y: 100 })).toEqual({ kind: "point", x: 0, y: 100 });
        expect(readAnchor({ kind: "point", x: -0.1, y: 50 })).toBeUndefined();
        expect(readAnchor({ kind: "point", x: 50, y: 100.1 })).toBeUndefined();
        expect(readAnchor({ kind: "point", x: "50", y: 50 })).toBeUndefined();
        expect(readAnchor({ kind: "point", x: Number.NaN, y: 50 })).toBeUndefined();
        expect(readAnchor({ kind: "point", x: 50, y: 50, width: 1024 })).toEqual({ kind: "point", x: 50, y: 50 });
    });

    it("고른 글은 4,000자까지 받고 4,001자부터는 잘랐다고 적는다", () =>
    {
        expect(readAnchor({ kind: "text", text: "가".repeat(4000) })).toEqual({ kind: "text", text: "가".repeat(4000), truncated: false });
        expect(readAnchor({ kind: "text", text: "가".repeat(4001) })).toEqual({ kind: "text", text: "가".repeat(4000), truncated: true });
        expect(readAnchor({ kind: "text", text: "   " })).toBeUndefined();
    });

    it("요소의 이름표는 80자, 참조는 200자에서 자르고, 둘 다 비면 버린다", () =>
    {
        expect(readAnchor({ kind: "element", label: "가".repeat(81), ref: "a".repeat(201) })).toEqual({ kind: "element", label: "가".repeat(80), ref: "a".repeat(200) });
        expect(readAnchor({ kind: "element", label: "", ref: "#card" })).toEqual({ kind: "element", label: "", ref: "#card" });
        expect(readAnchor({ kind: "element", label: " ", ref: "" })).toBeUndefined();
        expect(readAnchor({ kind: "element", label: "카드", ref: "#card", point: { x: 101, y: 1 } })).toEqual({ kind: "element", label: "카드", ref: "#card" });
    });

    it("화면이 ui/initialize 에서 os-playground/comments 를 적었으면 스스로 고르는 화면이다", () =>
    {
        const initialize = (capabilities: unknown) => readAction({ jsonrpc: "2.0", id: 1, method: "ui/initialize", params: { appCapabilities: capabilities } });

        expect(initialize({ experimental: { "os-playground/comments": {} } })).toMatchObject({ kind: "initialize", selfAnchoring: true });
        expect(initialize({ availableDisplayModes: ["inline"] })).toMatchObject({ kind: "initialize", selfAnchoring: false });
    });

    it("핀을 눌렀다는 알림(핀의 사각형과 함께) · 보이는 자리 밖 핀의 수 · 스크립트가 준비됐다는 알림을 읽는다", () =>
    {
        expect(readAction(notify("os/pin-open", { threadId: "th1" }))).toEqual({ kind: "pin-open", threadId: "th1" });
        expect(readAction(notify("os/pin-open", { threadId: "th1", rect }))).toEqual({ kind: "pin-open", threadId: "th1", rect });
        expect(readAction(notify("os/comments-ready", {}))).toEqual({ kind: "comments-ready" });
        expect(readAction(notify("os/pins-offscreen", { count: 2 }))).toEqual({ kind: "pins-offscreen", count: 2 });
        expect(readAction(notify("os/pins-offscreen", { count: -1 }))).toEqual({ kind: "unknown", method: "os/pins-offscreen" });
    });
});

describe("화면 댓글의 스레드", () =>
{
    it("댓글은 2,000자까지 받고 2,001자부터와 빈 글은 받지 않는다", () =>
    {
        expect(readCommentBody(` ${"가".repeat(2000)} `)).toEqual({ ok: true, body: "가".repeat(2000) });
        expect(readCommentBody("가".repeat(2001))).toMatchObject({ ok: false });
        expect(readCommentBody("  ")).toMatchObject({ ok: false });
        expect(readCommentBody(3)).toMatchObject({ ok: false });
    });

    it("목록은 새 스레드부터 서고, 해결한 스레드는 「해결됨 표시」를 켰을 때만 선다", () =>
    {
        const threads = [thread("old", "2026-11-09T01:00:00Z"), thread("done", "2026-11-09T03:00:00Z", { resolvedAt: "2026-11-09T04:00:00Z", resolvedBy: "u1" }), thread("new", "2026-11-09T02:00:00Z")];

        expect(threadsInView(threads, { scope: { kind: "session" }, showResolved: false }).map((one) => one.id)).toEqual(["new", "old"]);
        expect(threadsInView(threads, { scope: { kind: "session" }, showResolved: true }).map((one) => one.id)).toEqual(["done", "new", "old"]);
    });

    it("「현재 화면」은 그 화면의 스레드만, 「모든 화면」은 그 대화에 뜬 모든 화면의 스레드를 보인다", () =>
    {
        const threads = [thread("a", "2026-11-09T01:00:00Z"), thread("b", "2026-11-09T02:00:00Z", { toolUseId: "t2" })];

        expect(threadsInView(threads, { scope: { kind: "widget", toolUseId: "t1" }, showResolved: false }).map((one) => one.id)).toEqual(["a"]);
        expect(threadsInView(threads, { scope: { kind: "session" }, showResolved: false }).map((one) => one.id)).toEqual(["b", "a"]);
    });

    it("핀은 해결하지 않은 스레드만 서고, 얼굴은 스레드에 댓글을 단 사람 차례로 둘까지다", () =>
    {
        const busy = thread("busy", "2026-11-09T01:00:00Z", {
            comments: [
                { id: "c1", threadId: "busy", authorKind: "person", authorId: "u1", authorName: "김지수", body: "하나", createdAt: "2026-11-09T01:00:00Z" },
                { id: "c2", threadId: "busy", authorKind: "person", authorId: "u2", authorName: "이서연", body: "둘", createdAt: "2026-11-09T01:01:00Z" },
                { id: "c3", threadId: "busy", authorKind: "person", authorId: "u1", authorName: "김지수", body: "셋", createdAt: "2026-11-09T01:02:00Z" },
                { id: "c4", threadId: "busy", authorKind: "person", authorId: "u3", authorName: "박민서", body: "넷", createdAt: "2026-11-09T01:03:00Z" },
            ],
        });
        const done = thread("done", "2026-11-09T02:00:00Z", { resolvedAt: "2026-11-09T03:00:00Z", resolvedBy: "u1" });

        expect(pinsOf([busy, done])).toEqual([{ threadId: "busy", anchor: busy.anchor, faces: ["김", "이"] }]);
    });
});
