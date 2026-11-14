import { describe, expect, it } from "vitest";

import type { SessionEvent } from "./events";
import { subagentEvents } from "./subagent";
import { fold } from "./view";

const started: SessionEvent = { kind: "session.started", sessionId: "s1", model: "claude-haiku-5-5", cwd: "/w", tools: [], permissionMode: "auto" };
const said: SessionEvent = { kind: "user.said", text: "하위 에이전트에게 맡겨 줘" };
const delegated: SessionEvent = { kind: "tool.called", toolUseId: "agent-1", name: "Agent", input: { description: "src 훑기", subagent_type: "Explore" } };
const childCall: SessionEvent = { kind: "tool.called", toolUseId: "bash-1", name: "Bash", input: { command: "ls" }, parentToolUseId: "agent-1" };
const childText: SessionEvent = { kind: "assistant.text", messageId: "m2", index: 0, text: "파일 셋을 찾았어요.", parentToolUseId: "agent-1" };
const otherChild: SessionEvent = { kind: "assistant.text", messageId: "m3", index: 0, text: "다른 에이전트", parentToolUseId: "agent-2" };

describe("하위 에이전트", () =>
{
    it("하위 에이전트의 이벤트는 세션의 대화에 들어가지 않는다", () =>
    {
        const withChildren = fold([started, said, delegated, childCall, childText]);
        const without = fold([started, said, delegated]);

        expect(withChildren.turns).toEqual(without.turns);
    });

    it("하위 에이전트 하나의 이벤트만 선택해 칸을 떼면, 그 에이전트가 주인인 대화로 접힌다", () =>
    {
        const own = subagentEvents([started, said, delegated, childCall, childText, otherChild], "agent-1");

        expect(own).toEqual([
            { kind: "tool.called", toolUseId: "bash-1", name: "Bash", input: { command: "ls" } },
            { kind: "assistant.text", messageId: "m2", index: 0, text: "파일 셋을 찾았어요." },
        ]);
        expect(fold(own).turns.length).toBeGreaterThan(0);
    });
});
