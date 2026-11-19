import { describe, expect, it } from "vitest";

import type { SessionEvent } from "./events";
import { fold, isBusy, pendingApproval } from "./view";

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

    it("이어서 호출한 도구는 한 패키지에 들어가고, 말이 끼면 새 묶음이 선다", () =>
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

    it("승인 질문은 그 턴을 시작한 사람을 들고, 사람 없이 시작한 턴이면 들지 않는다(12b)", () =>
    {
        const minji = { userId: "u-minji", name: "민지" };
        const first = fold([started, { ...said, by: minji }, read, edit, asked]);
        const relayed = fold([started, said, read, edit, asked]);

        expect(pendingApproval(first)?.startedBy).toEqual(minji);
        expect(first.turns.find((turn) => turn.kind === "said")).toMatchObject({ by: minji });
        expect(pendingApproval(relayed)?.startedBy).toBeUndefined();
    });

    it("사람이 채널에 남겨 코디네이터의 채널 세션에 온 말로 시작한 턴의 승인 질문은 남긴 사람을 시작한 사람으로 든다", () =>
    {
        const minji = { userId: "u-minji", name: "민지" };
        const view = fold([started, { ...said, inbound: { threadId: "m1", person: minji } }, read, edit, asked]);

        expect(pendingApproval(view)?.startedBy).toEqual(minji);
    });

    it("승인하면 도구가 다시 실행되고, 결과가 오면 마친다", () =>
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

    it("끝난 세션에 이어 말하면 다시 실행되고, 결과는 마지막 턴의 것으로 바뀐다", () =>
    {
        const first = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.1, durationMs: 1000, turns: 2, usage } as const;
        const view = fold([started, said, first, { kind: "user.said", text: "커밋해 줘" }]);

        expect(view.status).toBe("running");
        expect(view.turns.filter((turn) => turn.kind === "said")).toHaveLength(2);

        const again = fold([started, said, first, { kind: "user.said", text: "커밋해 줘" }, { ...first, turns: 3, costUsd: 0.05 }]);

        expect(again.status).toBe("finished");
        expect(again.result?.turns).toBe(3);
    });

    it("실패한 턴 뒤에 이어 말하면 지난 실패의 이유를 삭제한다", () =>
    {
        const view = fold([said, { kind: "session.failed", message: "녹화와 다른 말이에요" }, { kind: "user.said", text: "다시" }]);

        expect(view.status).toBe("running");
        expect(view.error).toBeUndefined();
    });

    it("결과 없이 끝나면 실패이고 이유를 남긴다", () =>
    {
        const view = fold([said, { kind: "session.failed", message: "녹화가 없어요" }]);

        expect(view.status).toBe("failed");
        expect(view.error).toBe("녹화가 없어요");
    });

    it("훅은 화면의 대화에 서지 않고 호출된 턴만 남긴다", () =>
    {
        const view = fold([started, { kind: "hook", name: "SessionStart", input: {} }, said, { kind: "hook", name: "UserPromptSubmit", input: {} }]);

        expect(view.hooks).toEqual(["SessionStart", "UserPromptSubmit"]);
        expect(view.turns.map((turn) => turn.kind)).toEqual(["said"]);
    });

    it("실행되는 동안 보낸 메시지는 대기열에 서고, 그 말을 보내면 대기열에서 빠지며, 사람이 빼면 사라진다", () =>
    {
        const queued = fold([started, said, { kind: "user.queued", queueId: "q1", text: "커밋해 줘" }, { kind: "user.queued", queueId: "q2", text: "푸시해 줘" }]);

        expect(queued.queue.map((item) => item.text)).toEqual(["커밋해 줘", "푸시해 줘"]);

        const sent = fold([started, said, { kind: "user.queued", queueId: "q1", text: "커밋해 줘" }, { kind: "user.said", text: "커밋해 줘", queueId: "q1" }]);

        expect(sent.queue).toEqual([]);
        expect(sent.turns.filter((turn) => turn.kind === "said")).toHaveLength(2);

        const removed = fold([started, said, { kind: "user.queued", queueId: "q1", text: "커밋해 줘" }, { kind: "user.unqueued", queueId: "q1" }]);

        expect(removed.queue).toEqual([]);
    });

    it("멈추면 쉬는 상태가 되고, 기다리던 승인을 거두며, 실행되던 도구는 실패로 남고 「멈췄어요」 한 줄이 선다", () =>
    {
        const view = fold([started, said, edit, asked, { kind: "turn.interrupted" }]);

        expect(view.status).toBe("finished");
        expect(pendingApproval(view)).toBeUndefined();
        expect(view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))[0]?.status).toBe("failed");
        expect(view.turns.at(-1)).toEqual({ kind: "notice", id: "notice:3", text: "멈췄어요" });
    });

    it("조각이 끊겨도 턴은 끝나지 않는다. 마감에 닿았으면 실행 중이고, 사람의 답을 기다리느라 멈췄으면 기다리는 중이다", () =>
    {
        const sliced = (reason: "deadline" | "approval") => fold([started, said, edit, { kind: "turn.sliced", reason, retry: [], cut: [], costUsd: 0.1 }]);

        expect(sliced("deadline").status).toBe("running");
        expect(isBusy(sliced("deadline"))).toBe(true);
        expect(sliced("approval").status).toBe("waiting");
    });

    it("DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 것이면 그 자리를 승인 카드에 싣는다", () =>
    {
        const widening = { place: "space", name: "마케팅", file: "brief.md" } as const;
        const view = fold([started, said, edit, { ...asked, widening }]);

        expect(pendingApproval(view)?.widening).toEqual(widening);
        expect(pendingApproval(fold([started, said, edit, asked]))).not.toHaveProperty("widening");
    });

    it("항상 허용으로 답하면 승인처럼 도구가 다시 실행된다", () =>
    {
        const view = fold([started, said, edit, { ...asked, canAlwaysAllow: true }, { kind: "permission.answered", requestId: "p1", decision: "always" }]);

        expect(view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))[0]?.status).toBe("running");
        expect(view.turns.find((turn) => turn.kind === "approval")).toMatchObject({ canAlwaysAllow: true, decision: "always" });
    });

    it("질문에 실린 받을 규칙은 승인 카드로 옮기고, 규칙이 없는 옛 질문은 규칙 없이 선다", () =>
    {
        const rules = [{ toolName: "Bash", ruleContent: "node src/index.js" }];

        expect(pendingApproval(fold([started, said, edit, { ...asked, canAlwaysAllow: true, rules }]))?.rules).toEqual(rules);
        expect(pendingApproval(fold([started, said, edit, asked]))).not.toHaveProperty("rules");
    });

    it("턴이 끝나며 바뀐 파일이 있으면 바뀐 파일 카드가 서고, 없으면 서지 않는다", () =>
    {
        const files = [{ path: "README.md", added: 3, removed: 1 }];
        const view = fold([started, said, { kind: "files.changed", files, patch: "diff" }]);

        expect(view.turns.at(-1)).toEqual({ kind: "changes", id: "changes:1", files, patch: "diff" });
        expect(fold([started, said, { kind: "files.changed", files: [], patch: "" }]).turns.map((turn) => turn.kind)).toEqual(["said"]);
    });

    it("문맥의 크기는 마지막 모델 호출의 것이고, 할 일은 TodoWrite 의 마지막 입력이다", () =>
    {
        const todos = { todos: [{ content: "README 고치기", status: "in_progress", activeForm: "README 고치는 중" }, { content: 3 }] };
        const view = fold([
            started,
            { kind: "context.measured", tokens: 1200 },
            { kind: "context.measured", tokens: 5400 },
            { kind: "tool.called", toolUseId: "t9", name: "TodoWrite", input: todos },
        ]);

        expect(view.contextTokens).toBe(5400);
        expect(view.todos).toEqual([{ content: "README 고치기", status: "in_progress", activeForm: "README 고치는 중" }]);
    });

    it("백그라운드 작업은 SDK 가 보낸 목록으로 통째로 바뀐다", () =>
    {
        const shell = { id: "b1", type: "local_bash", description: "Start dev server" };
        const agent = { id: "b2", type: "local_agent", description: "Explore repo", subagentType: "Explore" };
        const running = fold([started, said, { kind: "tasks.background", tasks: [shell, agent] }, { kind: "tasks.background", tasks: [agent] }]);

        expect(running.background).toEqual([agent]);
    });

    // 2026-11-05 녹화: 백그라운드 작업이 남으면 SDK 는 답을 끝낸 뒤에도 흐름을 닫지 않고, 작업이 끝나면 빈 목록을 보내고 다시 깨어 답한다
    it("답이 끝나도 백그라운드 작업은 남고, 멈추거나 실패하면 비운다", () =>
    {
        const shell = { id: "b1", type: "local_bash", description: "Sleep 20 seconds" };
        const finished = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage, result: "끝" } as const;

        expect(fold([started, said, { kind: "tasks.background", tasks: [shell] }, finished]).background).toEqual([shell]);
        expect(fold([started, said, { kind: "tasks.background", tasks: [shell] }, { kind: "turn.interrupted" }]).background).toEqual([]);
        expect(fold([started, said, { kind: "tasks.background", tasks: [shell] }, { kind: "session.failed", message: "끊겼어요" }]).background).toEqual([]);
    });

    it("문맥의 항목별 크기는 마지막으로 온 것으로 바뀐다", () =>
    {
        const usage = (totalTokens: number) => ({
            kind: "context.usage" as const,
            totalTokens,
            maxTokens: 1_000_000,
            percentage: Math.round(totalTokens / 10_000),
            categories: [{ id: "messages", name: "Messages", tokens: totalTokens, color: "blue", kind: "used" as const }],
            mcpTools: [],
            memoryFiles: [],
            agents: [],
        });
        const view = fold([started, said, usage(18_000), usage(23_000)]);

        expect(view.contextUsage?.totalTokens).toBe(23_000);
        expect(view.contextUsage).not.toHaveProperty("kind");
    });

    it("인스턴스가 메모리에 적으면 대화에 무엇을 적었는지 알림이 선다", () =>
    {
        const view = fold([started, said, { kind: "memory.written", paths: ["MEMORY.md", "notes/user.md", "memory/todo.md"] }]);

        expect(view.turns.at(-1)).toEqual({ kind: "notice", id: "memory:1", text: "메모리에 적었어요 · 핵심 메모리, notes/user, todo" });
    });

    it("메모리 도구로 메모리에 쓰면(만들기 · 바꾸기 · 끼워 넣기 · 이름 바꾸기) 그 자리에서 알림이 서고, 실패하거나 삭제하거나 읽기만 하면 서지 않는다", () =>
    {
        const memoryCall = (id: string, name: string, input: Record<string, unknown>): ReadonlyArray<SessionEvent> => [
            { kind: "tool.called", toolUseId: id, name: `mcp__os__memory_${name}`, input },
        ];
        const view = fold([
            started,
            said,
            ...memoryCall("m1", "create", { path: "/memories/dm/MEMORY.md", file_text: "# 선호" }),
            { kind: "tool.returned", toolUseId: "m1", output: "만들었어요", isError: false },
            ...memoryCall("m2", "str_replace", { path: "/memories/team/마케팅-a1b2c3/tone.md", old_str: "a", new_str: "b" }),
            { kind: "tool.returned", toolUseId: "m2", output: "바꿨어요", isError: false },
            ...memoryCall("m3", "rename", { old_path: "/memories/agent/a.md", new_path: "/memories/agent/b.md" }),
            { kind: "tool.returned", toolUseId: "m3", output: "옮겼어요", isError: false },
            ...memoryCall("m4", "create", { path: "/memories/dm/x.md", file_text: "x" }),
            { kind: "tool.returned", toolUseId: "m4", output: "frontmatter 가 없어요", isError: true },
            ...memoryCall("m5", "delete", { path: "/memories/dm/y.md" }),
            { kind: "tool.returned", toolUseId: "m5", output: "삭제했어요", isError: false },
            ...memoryCall("m6", "view", { path: "/memories/dm/" }),
            { kind: "tool.returned", toolUseId: "m6", output: "MEMORY.md", isError: false },
        ]);

        expect(view.turns.filter((turn) => turn.kind === "notice")).toEqual([
            { kind: "notice", id: "memory:m1", text: "메모리에 적었어요 · 핵심 메모리" },
            { kind: "notice", id: "memory:m2", text: "메모리에 적었어요 · tone" },
            { kind: "notice", id: "memory:m3", text: "메모리에 적었어요 · b" },
        ]);
    });

    it("턴 끝에 드라이브에 업로드한 파일 · 사본 · 올리지 않은 파일이 이유마다 알림으로 서고, 폴더는 공간의 이름으로 바뀐다", () =>
    {
        const view = fold([started, said, {
            kind: "drive.synced",
            uploaded: ["project/보고서.md", "dm/메모.txt"],
            copied: [{ file: "project/표.xlsx", copy: "project/표 (리서처 고침).xlsx" }],
            held: [{ file: "agent/노트.md", reason: "readonly" }, { file: "team/마케팅-333333/a.md", reason: "wider" }, { file: "shared/org/새.md", reason: "outside" }, { file: "project/큰.mov", reason: "invalid" }, { file: "project/표2.md", reason: "conflict" }],
            spaces: [{ folder: "project", name: "캠페인 공간" }, { folder: "team/마케팅-333333", name: "마케팅 공간" }, { folder: "dm", name: "DM 공간" }, { folder: "shared/org", name: "공용 공간(공유)" }],
        }]);

        expect(view.turns.slice(1)).toEqual([
            { kind: "notice", id: "drive:1:uploaded", text: "드라이브에 업로드했어요 · 캠페인 공간/보고서.md, DM 공간/메모.txt" },
            { kind: "notice", id: "drive:1:copied", text: "다른 사람이 먼저 고쳐서 사본으로 업로드했어요 · 캠페인 공간/표 (리서처 고침).xlsx" },
            { kind: "notice", id: "drive:1:wider", text: "더 많은 사람이 보는 공간이라 올리지 않았어요 · 마케팅 공간/a.md" },
            { kind: "notice", id: "drive:1:readonly", text: "읽기만 하는 공간이라 올리지 않았어요 · agent/노트.md" },
            { kind: "notice", id: "drive:1:conflict", text: "다른 사람이 먼저 고쳤는데 사본도 업로드하지 못했어요 · 캠페인 공간/표2.md" },
            { kind: "notice", id: "drive:1:invalid", text: "크기나 이름 · 형식이 맞지 않아 업로드하지 못했어요 · 캠페인 공간/큰.mov" },
            { kind: "notice", id: "drive:1:outside", text: "새 파일을 둘 수 없는 폴더라 업로드하지 못했어요 · 공용 공간(공유)/새.md" },
        ]);
    });

    it("한 패키지에 파일이 넷 이상이면 셋만 적고 나머지는 「외 N개」로 줄인다", () =>
    {
        const view = fold([started, said, { kind: "drive.synced", uploaded: ["project/a.md", "project/b.md", "project/c.md", "project/d.md", "project/e.md"], copied: [], held: [] }]);

        expect(view.turns.at(-1)).toEqual({ kind: "notice", id: "drive:1:uploaded", text: "드라이브에 업로드했어요 · project/a.md, project/b.md, project/c.md 외 2개" });
    });

    it("드라이브에 업로드한 것이 없으면 알림이 서지 않는다", () =>
    {
        expect(fold([started, said, { kind: "drive.synced", uploaded: [], copied: [], held: [] }]).turns).toHaveLength(1);
    });

    it("실행 주체가 추가하지 않아 싣지 않은 앱은 「추가하지 않은 앱」 알림 한 줄로 서고, 빈 목록이면 서지 않는다", () =>
    {
        expect(fold([started, said, { kind: "apps.missing", apps: ["linear", "notion"] }]).turns.at(-1)).toEqual({ kind: "notice", id: "apps-missing:1", text: "추가하지 않은 앱은 쓰지 않았어요: linear, notion" });
        expect(fold([started, said, { kind: "apps.missing", apps: [] }]).turns).toHaveLength(1);
    });

    it("채널 스레드의 턴에 커널이 브리핑을 붙이면 사용자 메시지 뒤에 알림이 서고, 사용자 메시지는 그대로다", () =>
    {
        const first = fold([started, said, { kind: "channel.briefed", mode: "first", text: "<channel-briefing>…</channel-briefing>", tokens: 900, cut: [] }]);
        const delta = fold([started, said, { kind: "channel.briefed", mode: "delta", text: "<channel-briefing>…</channel-briefing>", tokens: 40, cut: [] }]);

        expect(first.turns.map((turn) => turn.kind)).toEqual(["said", "notice"]);
        expect(first.turns.at(-1)).toEqual({ kind: "notice", id: "briefed:1", text: "채널 브리핑을 함께 보냈어요" });
        expect(delta.turns.at(-1)).toMatchObject({ text: "스레드에 새로 온 말을 함께 보냈어요" });
    });

    it("코디네이터의 채널 세션에 커널이 브리핑을 붙여도 사용자 메시지 뒤에 채널 브리핑 알림이 선다. 지난 녹화의 하루 브리핑(day)도 같다", () =>
    {
        const now = fold([started, said, { kind: "channel.briefed", mode: "channel", text: "<channel-briefing>…</channel-briefing>", tokens: 700, cut: [] }]);
        const past = fold([started, said, { kind: "channel.briefed", mode: "day", text: "<channel-briefing>…</channel-briefing>", tokens: 700, cut: [] }]);

        expect(now.turns.at(-1)).toEqual({ kind: "notice", id: "briefed:1", text: "채널 브리핑을 함께 보냈어요" });
        expect(past.turns.at(-1)).toEqual(now.turns.at(-1));
    });

    it("사람이 채널에 남겨 코디네이터의 채널 세션에 온 말은 남긴 사람의 이름과 함께 서고, 대기열에 서도 그 이름이 남는다", () =>
    {
        const inbound = { threadId: "m1", person: { userId: "u1", name: "민지" } };
        const view = fold([started, { kind: "user.said", text: "이번 주 할 일을 정리해 줘", inbound }, { kind: "user.queued", queueId: "q1", text: "근거도 붙여 줘", inbound }]);

        expect(view.turns[0]).toMatchObject({ kind: "said", text: "이번 주 할 일을 정리해 줘", person: "민지" });
        expect(view.queue).toEqual([expect.objectContaining({ queueId: "q1", person: "민지" })]);
        expect(fold([started, said]).turns[0]).not.toHaveProperty("person");
    });

    it("스레드가 끝났다는 알림은 그 자체로 턴이 아니라 상태를 바꾸지 않고, 누가 어느 스레드를 완료했는지 한 줄만 세운다. 사람이 완료로 끝냈으면 「{이름} 님이」이고, 에이전트면 조사가 이름의 받침을 따른다", () =>
    {
        const finished: SessionEvent = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 1, turns: 1, usage };
        const note = (id: string, agent: string, title: string, extra: { readonly reply?: string; readonly error?: string; readonly by?: string }): SessionEvent =>
            ({ kind: "channel.noted", id, at: "2026-11-05T05:00:00.000Z", threadId: "m1", title, agent, line: `- 14:00 [${title}](/teams/t1?thread=m1) · ${agent}`, ...extra });
        const view = fold([
            started,
            said,
            finished,
            note("n1", "카피", "가을 카피 초안", { reply: "세 줄 썼어요" }),
            note("n2", "리서처", "시장 조사", { error: "녹화가 없어요" }),
            note("n3", "리서처", "근거", { by: "주환", reply: "근거 셋이에요" }),
        ]);

        expect(view.status).toBe("finished");
        expect(view.turns.slice(-3)).toEqual([
            { kind: "notice", id: "noted:n1", text: "카피가 스레드를 완료했어요: 가을 카피 초안" },
            { kind: "notice", id: "noted:n2", text: "리서처가 스레드를 완료했어요: 시장 조사" },
            { kind: "notice", id: "noted:n3", text: "주환 님이 스레드를 완료했어요: 근거" },
        ]);
    });

    it("끝난 스레드의 알림으로 실행한 말(wake)은 말풍선이 아니라 「끝난 스레드를 보고 다시 실행했어요」 한 줄로 서고, 턴은 실행되는 중이다", () =>
    {
        const view = fold([started, said, { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 1, turns: 1, usage }, { kind: "user.said", text: "스레드의 차례가 끝났다는 알림이 왔다.", wake: true }]);

        expect(view.status).toBe("running");
        expect(view.turns.at(-1)).toEqual({ kind: "notice", id: "wake:1", text: "끝난 스레드를 보고 다시 실행했어요" });
    });

    it("스레드를 끝내는 도구(thread_done)가 성공하면 그 묶음 뒤에 「완료했어요: 결과」 한 줄이 서고, 실패하면 서지 않는다", () =>
    {
        const done = (toolUseId: string): SessionEvent => ({ kind: "tool.called", toolUseId, name: "mcp__os__thread_done", input: { result: "카피 세 줄을\n정리했어요" } });
        const view = fold([
            started,
            said,
            done("d1"),
            { kind: "tool.returned", toolUseId: "d1", output: "채널 스레드의 에이전트만 끝낼 수 있어요.", isError: true },
            done("d2"),
            { kind: "tool.returned", toolUseId: "d2", output: "{}", isError: false },
        ]);

        expect(view.turns.filter((turn) => turn.kind === "notice").map((turn) => (turn.kind === "notice" ? turn.text : ""))).toEqual(["완료했어요: 카피 세 줄을 정리했어요"]);
    });

    it("에이전트가 전한 메시지는 보낸 에이전트의 이름과 함께 서고, 대기열에 서도 그 이름이 남는다. 사용자 메시지에는 이름이 없다", () =>
    {
        const relay = { via: "thread.send", from: { instanceId: "i1", name: "팀장" }, sessionId: "s0", origin: "s9#0", hops: 2 } as const;
        const view = fold([
            started,
            said,
            { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 1, turns: 1, usage },
            { kind: "user.said", text: "근거를 찾아 줘", relay },
            { kind: "user.queued", queueId: "q1", text: "출처도 붙여 줘", relay },
        ]);

        expect(view.turns[0]).not.toHaveProperty("relay");
        expect(view.turns.at(-1)).toMatchObject({ kind: "said", text: "근거를 찾아 줘", relay: { name: "팀장", via: "thread.send" } });
        expect(view.queue).toEqual([expect.objectContaining({ queueId: "q1", relay: { name: "팀장", via: "thread.send" } })]);
    });

    it("말을 전하는 도구(coordinator_send · thread_send)가 성공하면 그 묶음 뒤에 받는 이에게 전했다는 한 줄이 서고, 실패하거나 다른 도구면 서지 않는다", () =>
    {
        const send = (toolUseId: string, name: string): SessionEvent => ({ kind: "tool.called", toolUseId, name, input: { text: "근거가 필요해요" } });
        const view = fold([
            started,
            said,
            send("r1", "mcp__os__coordinator_send"),
            { kind: "tool.returned", toolUseId: "r1", output: JSON.stringify({ to: "팀장", sessionId: "s2" }), isError: false },
            send("r2", "mcp__os__thread_send"),
            { kind: "tool.returned", toolUseId: "r2", output: "이 채널의 코디네이터만 쓸 수 있는 도구예요.", isError: true },
            send("r3", "mcp__os__thread_send"),
            { kind: "tool.returned", toolUseId: "r3", output: "{}", isError: false },
            read,
            { kind: "tool.returned", toolUseId: "t1", output: "{\"to\":\"아무개\"}", isError: false },
        ]);

        expect(view.turns.filter((turn) => turn.kind === "notice").map((turn) => (turn.kind === "notice" ? turn.text : ""))).toEqual(["팀장에게 전했어요", "말을 전했어요"]);
        expect(view.turns.map((turn) => turn.kind)).toEqual(["said", "calls", "notice", "calls", "notice", "calls"]);
    });

    it("보낸 메시지에 붙인 것(선택한 모델 · 발췌 · 첨부)은 그 말의 줄과 다음 입력칸의 기본값에 남는다", () =>
    {
        const attachment = { kind: "image", name: "a.png", mediaType: "image/png", size: 10, path: ".attachments/a.png" } as const;
        const view = fold([started, { kind: "user.said", text: "이것 봐 줘", options: { model: "haiku-5.5", effort: "low" }, excerpts: ["앞선 답"], attachments: [attachment] }]);

        expect(view.turns[0]).toMatchObject({ kind: "said", excerpts: ["앞선 답"], attachments: [attachment] });
        expect(view.lastOptions).toEqual({ model: "haiku-5.5", effort: "low" });
    });
});

describe("앱의 화면", () =>
{
    const call: SessionEvent = { kind: "tool.called", toolUseId: "t9", name: "mcp__sample-todo__add_card", input: { title: "우유 사기" } };
    const widget: SessionEvent = {
        kind: "app.widget",
        appId: "sample-todo",
        toolUseId: "t9",
        tool: "add_card",
        resourceUri: "ui://sample-todo/board.html",
        flavor: "mcp-app",
        input: { title: "우유 사기" },
        result: { structuredContent: { cards: [] } },
    };
    const callOf = (events: ReadonlyArray<SessionEvent>) => fold(events).turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : [])).find((found) => found.id === "t9");

    it("앱의 화면 이벤트는 그 도구 호출에 화면을 붙이고 대화의 줄을 늘리지 않는다. 도구가 답하기 전에 와도 붙는다", () =>
    {
        const early = fold([started, said, call, widget, { kind: "tool.returned", toolUseId: "t9", output: "만들었어요", isError: false }]);

        expect(early.turns.map((turn) => turn.kind)).toEqual(["said", "calls"]);
        expect(callOf([started, said, call, widget])?.widget).toMatchObject({ appId: "sample-todo", resourceUri: "ui://sample-todo/board.html", flavor: "mcp-app" });
        expect(early.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))[0]).toMatchObject({ status: "succeeded", widget: { tool: "add_card" } });
    });

    it("화면이 저장한 상태는 그 화면에 붙고 마지막 것이 남으며, 화면이 없는 호출에는 붙지 않는다", () =>
    {
        expect(callOf([started, said, call, widget, { kind: "app.state", toolUseId: "t9", state: { done: ["c1"] } }, { kind: "app.state", toolUseId: "t9", state: { done: ["c1", "c2"] } }])?.widget?.state).toEqual({ done: ["c1", "c2"] });
        expect(callOf([started, said, call, { kind: "app.state", toolUseId: "t9", state: { done: [] } }])?.widget).toBeUndefined();
    });

    it("화면이 붙인 문맥은 화면마다 마지막 것만 남고, 빈 글이면 삭제하고, 사람이 다음 메시지를 보내면 비운다", () =>
    {
        const context = (text: string): SessionEvent => ({ kind: "app.context", appId: "sample-todo", toolUseId: "t9", text });

        expect(fold([started, said, call, widget, context("우유 사기를 선택했어요"), context("빵 사기를 선택했어요")]).appContext).toEqual([{ appId: "sample-todo", toolUseId: "t9", text: "빵 사기를 선택했어요" }]);
        expect(fold([started, said, call, widget, context("우유 사기를 선택했어요"), context("")]).appContext).toEqual([]);
        expect(fold([started, said, call, widget, context("우유 사기를 선택했어요"), { kind: "user.said", text: "다음은?" }]).appContext).toEqual([]);
    });
});
