import type { SessionEvent } from "@os-playground/session";
import { describe, expect, it } from "vitest";

import type { AppManifest } from "./manifest";
import { endedWebhooks, webhookOf, webhooksFor } from "./webhooks";

const todo: AppManifest = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: "http://127.0.0.1:3820/mcp" },
    webhook: { url: "http://127.0.0.1:3820/webhooks", events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: [],
};

const quiet: AppManifest = { id: "notes", name: "메모", server: { url: "http://127.0.0.1:3830/mcp" }, webhook: { url: "http://127.0.0.1:3830/hooks", events: ["session.turn_finished"] }, permissions: [] };

const silent: AppManifest = { id: "viewer", name: "보기", server: { url: "http://127.0.0.1:3840/mcp" }, permissions: [] };

const started: SessionEvent = { kind: "session.started", sessionId: "sdk-1", model: "m", cwd: "/w", tools: [], permissionMode: "auto" };
const finished: SessionEvent = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const ownCall: SessionEvent = { kind: "tool.called", toolUseId: "t1", name: "mcp__sample-todo__add_card", input: { title: "우유 사기" } };
const otherCall: SessionEvent = { kind: "tool.called", toolUseId: "t2", name: "mcp__notes__save", input: {} };
const hook: SessionEvent = { kind: "hook", name: "PreToolUse", input: { tool_name: "mcp__sample-todo__add_card" } };

const at = "2026-11-05T00:00:00.000Z";

describe("앱에 보내는 웹훅", () =>
{
    it("훅은 웹훅이 되지 않는다. 훅은 커널 안의 동기 제어에만 쓴다", () =>
    {
        expect(webhookOf(hook, "sample-todo", false)).toBeUndefined();
        expect(webhooksFor([todo, quiet], hook, { sessionId: "s1", firstStart: false, at })).toEqual([]);
    });

    it("세션의 첫 session.started 만 session.started 가 되고, 차례마다 다시 오는 것은 보내지 않는다", () =>
    {
        expect(webhookOf(started, "sample-todo", true)).toEqual({ type: "session.started" });
        expect(webhookOf(started, "sample-todo", false)).toBeUndefined();
    });

    it("차례가 끝나거나 실패하거나 멈추면 session.turn_finished 가 된다", () =>
    {
        expect(webhookOf(finished, "sample-todo", false)).toEqual({ type: "session.turn_finished" });
        expect(webhookOf({ kind: "session.failed", message: "x" }, "sample-todo", false)).toEqual({ type: "session.turn_finished" });
        expect(webhookOf({ kind: "turn.interrupted" }, "sample-todo", false)).toEqual({ type: "session.turn_finished" });
    });

    it("app.tool_called 는 그 앱의 도구가 불렸을 때 그 앱에만 간다", () =>
    {
        expect(webhookOf(ownCall, "sample-todo", false)).toEqual({ type: "app.tool_called", toolUseId: "t1" });
        expect(webhookOf(otherCall, "sample-todo", false)).toBeUndefined();
    });

    it("구독한 종류만 받고, 웹훅이 없는 앱은 받지 않는다", () =>
    {
        const sent = webhooksFor([todo, quiet, silent], finished, { sessionId: "s1", firstStart: false, at });

        expect(sent.map((delivery) => delivery.app.id)).toEqual(["sample-todo", "notes"]);
        expect(webhooksFor([todo, quiet, silent], ownCall, { sessionId: "s1", firstStart: false, at }).map((delivery) => delivery.app.id)).toEqual(["sample-todo"]);
    });

    it("웹훅에는 종류와 번호만 싣고 대화의 내용은 싣지 않는다", () =>
    {
        const [delivery] = webhooksFor([todo], ownCall, { sessionId: "s1", firstStart: false, at });

        expect(delivery?.payload).toEqual({ type: "app.tool_called", app_id: "sample-todo", session_id: "s1", tool_use_id: "t1", occurred_at: at });
        expect(JSON.stringify(delivery?.payload)).not.toContain("우유 사기");
    });

    it("세션을 보관하거나 지우면 구독한 앱에 session.ended 가 간다", () =>
    {
        expect(endedWebhooks([todo, quiet], "s1", at).map((delivery) => delivery.payload)).toEqual([{ type: "session.ended", app_id: "sample-todo", session_id: "s1", occurred_at: at }]);
    });
});
