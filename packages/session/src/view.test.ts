import { describe, expect, it } from "vitest";

import type { SessionEvent } from "./events";
import { fold, pendingApproval } from "./view";

const started: SessionEvent = { kind: "session.started", sessionId: "s1", model: "m", cwd: "/w", tools: ["Read", "Edit"], permissionMode: "default" };
const said: SessionEvent = { kind: "user.said", text: "README 고쳐 줘" };
const read: SessionEvent = { kind: "tool.called", toolUseId: "t1", name: "Read", input: { file_path: "/w/README.md" } };
const edit: SessionEvent = { kind: "tool.called", toolUseId: "t2", name: "Edit", input: { file_path: "/w/README.md" } };
const asked: SessionEvent = { kind: "permission.asked", requestId: "p1", toolUseId: "t2", toolName: "Edit", input: { file_path: "/w/README.md" } };
const usage = { input: 10, output: 5, cacheRead: 100, cacheWrite: 20 };

describe("세션 화면 상태", () =>
{
    it("흘러나온 글 조각은 같은 메시지의 답 하나에 이어 붙고, 완성된 글이 오면 그것으로 바뀐다", () =>
    {
        const view = fold([
            started,
            said,
            { kind: "assistant.delta", messageId: "m1", index: 0, text: "고칠" },
            { kind: "assistant.delta", messageId: "m1", index: 0, text: "게요" },
        ]);

        expect(view.turns.at(-1)).toEqual({ kind: "replied", id: "m1:0", text: "고칠게요", streaming: true });

        const done = fold([started, said, { kind: "assistant.delta", messageId: "m1", index: 0, text: "고칠" }, { kind: "assistant.text", messageId: "m1", index: 0, text: "고칠게요." }]);

        expect(done.turns.at(-1)).toEqual({ kind: "replied", id: "m1:0", text: "고칠게요.", streaming: false });
    });

    it("완성된 메시지가 블록 하나씩 끊어 와 번호가 어긋나도 흘러나오던 답 하나로 맞춘다", () =>
    {
        const view = fold([
            started,
            said,
            { kind: "assistant.delta", messageId: "m1", index: 1, text: "고칠" },
            { kind: "assistant.text", messageId: "m1", index: 0, text: "고칠게요." },
        ]);

        expect(view.turns.filter((turn) => turn.kind === "replied")).toEqual([{ kind: "replied", id: "m1:1", text: "고칠게요.", streaming: false }]);
    });

    it("이어서 부른 도구는 한 묶음에 들어가고, 말이 끼면 새 묶음이 선다", () =>
    {
        const view = fold([started, said, read, edit]);

        expect(view.turns.map((turn) => turn.kind)).toEqual(["said", "calls"]);

        const split = fold([started, said, read, { kind: "assistant.text", messageId: "m2", index: 0, text: "읽었어요" }, edit]);

        expect(split.turns.map((turn) => turn.kind)).toEqual(["said", "calls", "replied", "calls"]);
    });

    it("승인을 물으면 그 도구가 기다림이 되고 세션도 기다린다", () =>
    {
        const view = fold([started, said, read, edit, asked]);

        expect(view.status).toBe("waiting");
        expect(pendingApproval(view)?.requestId).toBe("p1");
        expect(view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : [])).find((call) => call.id === "t2")?.status).toBe("awaiting_approval");
    });

    it("승인하면 도구가 다시 돌고, 결과가 오면 마친다", () =>
    {
        const view = fold([
            started, said, edit, asked,
            { kind: "permission.answered", requestId: "p1", decision: "allow" },
            { kind: "tool.returned", toolUseId: "t2", output: "고쳤어요", isError: false },
        ]);

        expect(view.status).toBe("running");
        expect(pendingApproval(view)).toBeUndefined();
        expect(view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))[0]).toMatchObject({ status: "succeeded", output: "고쳤어요" });
    });

    it("거부한 도구는 SDK 가 오류로 돌려줘도 거부로 남는다", () =>
    {
        const view = fold([
            started, said, edit, asked,
            { kind: "permission.answered", requestId: "p1", decision: "deny" },
            { kind: "tool.returned", toolUseId: "t2", output: "사용자가 거부했어요", isError: true },
        ]);

        expect(view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))[0]?.status).toBe("rejected");
    });

    it("끝나면 비용과 토큰을 남기고, 입력 토큰에는 캐시에서 읽은 것과 캐시에 쓴 것을 더한다", () =>
    {
        const view = fold([started, said, { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.12, durationMs: 9000, turns: 3, usage }]);

        expect(view.status).toBe("finished");
        expect(view.result).toEqual({ isError: false, costUsd: 0.12, durationMs: 9000, turns: 3, inputTokens: 130, outputTokens: 5 });
    });

    it("끝난 세션에 이어 말하면 다시 돌고, 결과는 마지막 차례의 것으로 바뀐다", () =>
    {
        const first = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.1, durationMs: 1000, turns: 2, usage } as const;
        const view = fold([started, said, first, { kind: "user.said", text: "커밋해 줘" }]);

        expect(view.status).toBe("running");
        expect(view.turns.filter((turn) => turn.kind === "said")).toHaveLength(2);

        const again = fold([started, said, first, { kind: "user.said", text: "커밋해 줘" }, { ...first, turns: 3, costUsd: 0.05 }]);

        expect(again.status).toBe("finished");
        expect(again.result?.turns).toBe(3);
    });

    it("실패한 차례 뒤에 이어 말하면 지난 실패의 까닭을 지운다", () =>
    {
        const view = fold([said, { kind: "session.failed", message: "녹취와 다른 말이에요" }, { kind: "user.said", text: "다시" }]);

        expect(view.status).toBe("running");
        expect(view.error).toBeUndefined();
    });

    it("결과 없이 끝나면 실패이고 까닭을 남긴다", () =>
    {
        const view = fold([said, { kind: "session.failed", message: "녹취가 없어요" }]);

        expect(view.status).toBe("failed");
        expect(view.error).toBe("녹취가 없어요");
    });

    it("훅은 화면의 대화에 서지 않고 불린 차례만 남긴다", () =>
    {
        const view = fold([started, { kind: "hook", name: "SessionStart", input: {} }, said, { kind: "hook", name: "UserPromptSubmit", input: {} }]);

        expect(view.hooks).toEqual(["SessionStart", "UserPromptSubmit"]);
        expect(view.turns.map((turn) => turn.kind)).toEqual(["said"]);
    });
});
