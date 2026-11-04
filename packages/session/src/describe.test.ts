import { describe, expect, it } from "vitest";

import { approvalItems, approvalTitle, describeCall, eventDetail } from "./describe";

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
});
