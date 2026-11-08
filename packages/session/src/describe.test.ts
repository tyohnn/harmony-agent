import { describe, expect, it } from "vitest";

import { approvalItems, approvalTitle, callsSummary, describeCall, eventDetail } from "./describe";

describe("도구 호출의 한 줄", () =>
{
    it("파일을 다루는 도구는 파일 이름만 보인다", () =>
    {
        expect(describeCall("Read", { file_path: "/home/u/.sessions/abc/README.md" })).toBe("Read(README.md)");
    });

    it("명령은 첫 줄만 보이고 길면 줄인다", () =>
    {
        expect(describeCall("Bash", { command: "npm test\nnpm run build" })).toBe("Bash(npm test)");
        expect(describeCall("Bash", { command: "x".repeat(80) })).toHaveLength("Bash()".length + 60);
    });

    it("대상을 모르는 도구는 이름만 보인다", () =>
    {
        expect(describeCall("TodoWrite", { todos: [] })).toBe("TodoWrite");
    });

    it("파일을 고치는 도구는 그 파일을 고쳐도 되는지 묻는다", () =>
    {
        expect(approvalTitle("Edit", { file_path: "/w/README.md" })).toBe("README.md 파일을 고쳐도 될까요?");
        expect(approvalTitle("Bash", { command: "rm -rf x" })).toBe("이 명령을 실행해도 될까요?");
    });
});

describe("승인의 칸", () =>
{
    it("고칠 파일과 바꿀 글을 보이고, 모르는 칸은 보이지 않는다", () =>
    {
        expect(approvalItems({ file_path: "/w/README.md", old_string: "instal", new_string: "install", replace_all: false })).toEqual([
            { label: "파일", value: "README.md" },
            { label: "지울 글", value: "instal" },
            { label: "넣을 글", value: "install" },
        ]);
    });

    it("full 이면 긴 명령과 파일의 경로를 자르지 않는다", () =>
    {
        const command = "x".repeat(300);

        expect(approvalItems({ command }, { full: true })).toEqual([{ label: "명령", value: command }]);
        expect(approvalItems({ file_path: "/w/src/index.js" }, { full: true })).toEqual([{ label: "파일", value: "/w/src/index.js" }]);
        expect(approvalItems({ command })[0]?.value).toHaveLength(200);
    });
});

describe("DM 에서 더 넓은 자리에 쓰는 물음(2026-11-06)", () =>
{
    it("DM 의 에이전트가 더 넓은 자리에 쓰려 하면 도구가 아니라 그 자리의 이름으로 묻는다", () =>
    {
        const input = { space: "team:t1", path: "drafts/brief.md", content: "가을 캠페인" };

        expect(approvalTitle("mcp__os__drive_write", input, { place: "space", name: "마케팅", file: "drafts/brief.md" })).toBe("마케팅 공간에 써도 될까요?");
        expect(approvalTitle("mcp__os__thread_open", {}, { place: "channel", name: "마케팅", message: "가을 캠페인" })).toBe("마케팅 채널에 써도 될까요?");
        expect(approvalTitle("Write", {}, { place: "org-memory", name: "", file: "MEMORY.md" })).toBe("조직 공개 기억에 써도 될까요?");
        expect(approvalTitle("mcp__os__skill_propose", {}, { place: "org-skill", name: "korean-commit" })).toBe("korean-commit 스킬에 새 버전을 제안해도 될까요?");
        expect(approvalTitle("Write", {}, { place: "channel-memory", name: "기밀", file: "MEMORY.md" })).toBe("기밀 채널의 기억에 써도 될까요?");
    });

    it("더 넓은 자리에 쓰는 물음은 쓸 파일이나 남길 말을 먼저 보이고, 겹치는 파일 칸은 빼고 내용을 보인다", () =>
    {
        expect(approvalItems({ space: "team:t1", path: "drafts/brief.md", content: "가을 캠페인" }, { full: true }, { place: "space", name: "마케팅", file: "drafts/brief.md" })).toEqual([
            { label: "파일", value: "drafts/brief.md" },
            { label: "내용", value: "가을 캠페인" },
        ]);
        expect(approvalItems({ file_path: "/h/.memory/s/org/MEMORY.md", content: "- 10월에 연다" }, { full: true }, { place: "org-memory", name: "", file: "MEMORY.md" })).toEqual([
            { label: "파일", value: "MEMORY.md" },
            { label: "내용", value: "- 10월에 연다" },
        ]);
        expect(approvalItems({ channel: "team:t1", member: "조사", title: "가을", brief: "조사해 줘" }, { full: true }, { place: "channel", name: "마케팅", message: "가을 · 조사해 줘" })).toEqual([{ label: "말", value: "가을 · 조사해 줘" }]);
    });
});

describe("사건 곁칸의 한 줄", () =>
{
    it("훅은 그 훅의 이름을, 도구는 도구의 한 줄을 붙인다", () =>
    {
        expect(eventDetail({ kind: "hook", name: "PreToolUse", input: {} })).toBe("PreToolUse");
        expect(eventDetail({ kind: "tool.called", toolUseId: "t", name: "Read", input: { file_path: "/w/README.md" } })).toBe("Read(README.md)");
    });

    it("긴 글은 줄바꿈을 접고 줄인다", () =>
    {
        expect(eventDetail({ kind: "assistant.text", messageId: "m", index: 0, text: "가\n나" })).toBe("가 나");
        expect(eventDetail({ kind: "user.said", text: "가".repeat(60) })).toHaveLength(48);
    });

    it("채널 브리핑은 첫 차례인지 새 말인지 채널 세션인지와 어림 크기, 줄인 것의 수를 붙인다", () =>
    {
        expect(eventDetail({ kind: "channel.briefed", mode: "first", text: "…", tokens: 1234, cut: [] })).toBe("첫 차례 · 약 1,234 토큰");
        expect(eventDetail({ kind: "channel.briefed", mode: "delta", text: "…", tokens: 80, cut: ["스레드의 앞선 말 2개"] })).toBe("새 말 · 약 80 토큰 · 줄임 1");
        expect(eventDetail({ kind: "channel.briefed", mode: "channel", text: "…", tokens: 700, cut: [] })).toBe("채널 세션 · 약 700 토큰");
    });

    it("스레드가 끝났다는 알림은 스레드 제목과 답한 에이전트다", () =>
    {
        expect(eventDetail({ kind: "channel.noted", id: "n1", at: "2026-11-05T05:00:00.000Z", threadId: "m1", title: "가을 카피 초안", agent: "카피", line: "- 14:00 …" })).toBe("가을 카피 초안 · 카피");
    });
});

describe("접힌 도구 호출 묶음의 한 줄", () =>
{
    type Status = "running" | "awaiting_approval" | "succeeded" | "rejected" | "failed";

    const lines = (count: number, tag = "l"): string => Array.from({ length: count }, (_, index) => `${tag}${index}`).join("\n") + "\n";
    const bash = (status: Status = "succeeded") => ({ name: "Bash", input: { command: "npm test" }, status });
    const write = (path: string, count: number, status: Status = "succeeded") => ({ name: "Write", input: { file_path: path, content: lines(count, path) }, status });
    const edit = (path: string, oldString: string, newString: string, status: Status = "succeeded") => ({ name: "Edit", input: { file_path: path, old_string: oldString, new_string: newString }, status });
    const read = (path: string) => ({ name: "Read", input: { file_path: path }, status: "succeeded" as const });

    it("종류는 처음 나온 차례대로 세고, 명령은 개수로, 여러 파일은 파일 개수로 세며, 실패는 끝에 붙인다(「생성됨 파일 8개, 실행됨 명령 11개, 3개 실패 +1230 −0」)", () =>
    {
        const files = ["a", "b", "c", "d", "e", "f", "g"].map((name) => write(`/w/src/${name}.ts`, 150));
        const calls = [
            ...files.slice(0, 3),
            bash(), bash("failed"), bash(),
            ...files.slice(3),
            write("/w/src/h.ts", 180),
            bash(), bash("failed"), bash(), bash(), bash(), bash("failed"), bash(),
            bash(),
        ];

        expect(callsSummary(calls)).toEqual({ text: "생성됨 파일 8개, 실행됨 명령 11개, 3개 실패", added: 1230, removed: 0 });
    });

    it("종류가 둘 이하이고 그 종류의 파일이 하나면 파일 이름을 쓴다(「실행됨 명령 3개, 생성됨 app-turn.test.ts +67 −0」)", () =>
    {
        const calls = [bash(), bash(), bash(), write("/w/packages/kernel/src/app-turn.test.ts", 67)];

        expect(callsSummary(calls)).toEqual({ text: "실행됨 명령 3개, 생성됨 app-turn.test.ts", added: 67, removed: 0 });
    });

    it("만든 파일과 고친 파일이 같으면 「생성됨 및 편집함」 하나로 묶고 먼저 나온 자리에 둔다(「생성됨 및 편집함 apps.test.ts, 실행됨 명령 3개 +284 −9」)", () =>
    {
        const context = "describe(\"apps\", () =>\n{\n";
        const calls = [
            write("/w/apps.test.ts", 260),
            bash(),
            bash(),
            edit("/w/apps.test.ts", `${context}${lines(9, "old")}});\n`, `${context}${lines(24, "new")}});\n`),
            bash(),
        ];

        expect(callsSummary(calls)).toEqual({ text: "생성됨 및 편집함 apps.test.ts, 실행됨 명령 3개", added: 284, removed: 9 });
    });

    it("종류가 셋 이상이면 파일이 하나여도 개수로 센다(「실행됨 명령 27개, 생성됨 파일 15개, 읽음 파일 1개, 편집함 파일 2개, 1개 실패 +1020 −2」)", () =>
    {
        const created = Array.from({ length: 15 }, (_, index) => write(`/w/src/f${index}.ts`, index === 14 ? 34 : 70));
        const commands = Array.from({ length: 27 }, (_, index) => bash(index === 20 ? "failed" : "succeeded"));
        const calls = [
            ...commands.slice(0, 5),
            ...created.slice(0, 10),
            read("/w/README.md"),
            ...commands.slice(5, 20),
            edit("/w/src/index.ts", "x1\n", "y1\ny2\ny3\n"),
            ...created.slice(10),
            edit("/w/src/cli.ts", "x1\n", "y1\ny2\ny3\n"),
            ...commands.slice(20),
        ];

        expect(callsSummary(calls)).toEqual({ text: "실행됨 명령 27개, 생성됨 파일 15개, 읽음 파일 1개, 편집함 파일 2개, 1개 실패", added: 1020, removed: 2 });
    });

    it("종류가 하나면 실패를 괄호에 넣는다(「실행됨 명령 4개 (1개 실패)」)", () =>
    {
        expect(callsSummary([bash(), bash("failed"), bash(), bash()]).text).toBe("실행됨 명령 4개 (1개 실패)");
        expect(callsSummary([read("/w/src/index.js")]).text).toBe("읽음 index.js");
    });

    it("같은 파일을 두 번 읽거나 만들어도 파일 하나로 센다", () =>
    {
        expect(callsSummary([read("/w/a.ts"), read("/w/a.ts"), read("/w/b.ts")]).text).toBe("읽음 파일 2개");
        expect(callsSummary([write("/w/a.ts", 1), write("/w/a.ts", 2)]).text).toBe("생성됨 a.ts");
    });

    it("편집의 줄 수는 지울 글과 넣을 글에서 같은 줄을 빼고 센다. MultiEdit 은 고친 것마다 더한다", () =>
    {
        expect(callsSummary([edit("/w/a.ts", "import a;\nfoo();\n", "import a;\nimport b;\nfoo();\n")])).toEqual({ text: "편집함 a.ts", added: 1, removed: 0 });
        expect(callsSummary([edit("/w/a.ts", "a\nb\nc\nd", "a\nB\nc\nD")])).toMatchObject({ added: 2, removed: 2 });
        expect(callsSummary([{ name: "MultiEdit", input: { file_path: "/w/a.ts", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c\nd", new_string: "e" }] }, status: "succeeded" }]))
            .toEqual({ text: "편집함 a.ts", added: 2, removed: 3 });
    });

    it("실패하거나 거절된 호출은 종류의 개수에는 세지만 줄 수에는 넣지 않는다", () =>
    {
        expect(callsSummary([write("/w/a.ts", 10, "failed"), write("/w/b.ts", 5, "rejected"), write("/w/c.ts", 3)])).toEqual({ text: "생성됨 파일 3개 (1개 실패)", added: 3, removed: 0 });
    });

    it("그 밖의 도구는 검색 · 하위 에이전트로 묶어 세고, 모르는 도구는 이름과 횟수를 쓴다(실물에서 보지 못한 추측)", () =>
    {
        const calls = [
            { name: "Grep", input: { pattern: "foo" }, status: "succeeded" },
            { name: "Glob", input: { pattern: "**/*.ts" }, status: "succeeded" },
            { name: "Task", input: { description: "Explore" }, status: "succeeded" },
            { name: "TodoWrite", input: { todos: [] }, status: "succeeded" },
            { name: "TodoWrite", input: { todos: [] }, status: "succeeded" },
        ];

        expect(callsSummary(calls).text).toBe("검색함 패턴 2개, 실행됨 하위 에이전트 1개, 사용함 TodoWrite 2번");
    });

    it("호출이 없으면 빈 줄이다", () =>
    {
        expect(callsSummary([])).toEqual({ text: "", added: 0, removed: 0 });
    });
});
