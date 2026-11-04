import { describe, expect, it } from "vitest";

import { approvalItems, approvalTitle, describeCall } from "./describe";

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
});
