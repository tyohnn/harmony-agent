import type { SessionEvent } from "@os-playground/session";
import { describe, expect, it } from "vitest";

import { conversationFor } from "./conversation";
import type { AppManifest } from "./manifest";

const app = (permissions: AppManifest["permissions"]): AppManifest => ({ id: "sample-todo", name: "할 일 카드", server: { url: "http://127.0.0.1:3820/mcp" }, permissions });

const timed = (events: ReadonlyArray<SessionEvent>) => events.map((event, index) => ({ at: index * 10, event }));

const firstTurn: ReadonlyArray<SessionEvent> = [
    { kind: "user.said", text: "README 를 읽어 줘" },
    { kind: "tool.called", toolUseId: "r1", name: "Read", input: { file_path: "/w/README.md" } },
    { kind: "tool.returned", toolUseId: "r1", output: "비밀 내용", isError: false },
    { kind: "assistant.text", messageId: "m1", index: 0, text: "읽었어요." },
    { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
];

const secondTurn: ReadonlyArray<SessionEvent> = [
    { kind: "user.said", text: "할 일 카드에 「우유 사기」를 만들어 줘" },
    { kind: "hook", name: "UserPromptSubmit", input: { prompt: "할 일 카드에 「우유 사기」를 만들어 줘" } },
    { kind: "assistant.delta", messageId: "m2", index: 0, text: "만들" },
    { kind: "assistant.text", messageId: "m2", index: 0, text: "만들게요." },
    { kind: "tool.called", toolUseId: "t1", name: "mcp__sample-todo__add_card", input: { title: "우유 사기" } },
    { kind: "tool.called", toolUseId: "b1", name: "Bash", input: { command: "ls" } },
    { kind: "tool.returned", toolUseId: "t1", output: "카드를 만들었어요.", isError: false },
    { kind: "tool.returned", toolUseId: "b1", output: "README.md", isError: false },
    { kind: "assistant.text", messageId: "m3", index: 0, text: "「우유 사기」 카드를 만들었어요." },
];

const events = timed([...firstTurn, ...secondTurn]);

describe("앱이 읽는 대화", () =>
{
    it("conversation.read 가 없으면 그 앱의 도구 호출과 답만 돌려준다", () =>
    {
        const read = conversationFor(app([]), events);

        expect(read.scope).toBe("own_calls");
        expect(read.messages).toEqual([{ role: "tool", tool_use_id: "t1", tool: "add_card", input: { title: "우유 사기" }, output: "카드를 만들었어요.", is_error: false, at: 90 }]);
    });

    it("conversation.read 가 있으면 그 앱의 도구가 불린 차례의 사람 말과 답을 함께 돌려준다", () =>
    {
        const read = conversationFor(app(["conversation.read"]), events);

        expect(read.scope).toBe("turns");
        expect(read.messages.map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant"]);
        expect(read.messages[0]).toEqual({ role: "user", text: "할 일 카드에 「우유 사기」를 만들어 줘", at: 50 });
    });

    it("앱의 도구가 불리지 않은 차례는 conversation.read 가 있어도 돌려주지 않는다", () =>
    {
        const read = conversationFor(app(["conversation.read"]), events);

        expect(JSON.stringify(read)).not.toContain("README 를 읽어 줘");
        expect(JSON.stringify(read)).not.toContain("비밀 내용");
    });

    it("다른 도구의 호출과 훅과 흘러나오는 조각은 돌려주지 않는다", () =>
    {
        const read = conversationFor(app(["conversation.read"]), events);

        expect(read.messages.some((message) => message.role === "tool" && message.tool_use_id === "b1")).toBe(false);
        expect(JSON.stringify(read)).not.toContain("UserPromptSubmit");
        expect(read.messages.filter((message) => message.role === "assistant").map((message) => message.text)).toEqual(["만들게요.", "「우유 사기」 카드를 만들었어요."]);
    });

    it("아직 답하지 않은 도구 호출은 답 없이 선다", () =>
    {
        const read = conversationFor(app([]), timed([secondTurn[0], secondTurn[4]]));

        expect(read.messages).toEqual([{ role: "tool", tool_use_id: "t1", tool: "add_card", input: { title: "우유 사기" }, at: 10 }]);
    });
});
