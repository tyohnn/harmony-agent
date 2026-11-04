import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, describe, expect, it } from "vitest";

import { composePrompt, imageBlocks, saveAttachments } from "./attachments";
import { parseNumstat, workspaceChanges } from "./changes";
import { readConfig } from "./config";
import { insideWorkspace, readWorkspaceFile } from "./files";
import { createNormalizer } from "./normalize";
import { sdkOptions } from "./real";

const scratch = mkdtempSync(join(tmpdir(), "kernel-helpers-"));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("말에 붙인 것", () =>
{
    it("발췌는 인용으로 앞에 서고, 그림이 아닌 첨부는 자리를 뒤에 알린다. 사람이 적은 글은 그대로다", () =>
    {
        const prompt = composePrompt("이 부분 고쳐 줘", ["첫 줄\n둘째 줄"], [
            { kind: "image", name: "a.png", mediaType: "image/png", size: 1, path: ".attachments/1-a.png" },
            { kind: "file", name: "notes.txt", mediaType: "text/plain", size: 1, path: ".attachments/1-notes.txt" },
        ]);

        expect(prompt).toBe("> 첫 줄\n> 둘째 줄\n\n이 부분 고쳐 줘\n\n첨부한 파일:\n- .attachments/1-notes.txt (notes.txt)");
    });

    it("첨부는 작업 폴더의 .attachments 에 두고, 그림은 모델에 보낼 그림 블록으로 다시 읽는다", () =>
    {
        const cwd = join(scratch, "attach");
        const saved = saveAttachments(cwd, [{ name: "../../evil.png", mediaType: "image/png", data: PNG }, { name: "a.txt", mediaType: "text/plain", data: Buffer.from("안녕").toString("base64") }], 7);

        expect(saved.map((attachment) => [attachment.kind, attachment.path])).toEqual([["image", ".attachments/7-1-evil.png"], ["file", ".attachments/7-2-a.txt"]]);
        expect(readFileSync(join(cwd, ".attachments/7-2-a.txt"), "utf8")).toBe("안녕");
        expect(imageBlocks(cwd, saved)).toEqual([{ type: "image", source: { type: "base64", media_type: "image/png", data: PNG } }]);
    });
});

describe("바뀐 파일", () =>
{
    it("numstat 의 줄을 읽고, 바이너리(-)는 0 으로 센다", () =>
    {
        expect(parseNumstat("3\t1\tREADME.md\n-\t-\tlogo.png\n")).toEqual([{ path: "README.md", added: 3, removed: 1 }, { path: "logo.png", added: 0, removed: 0 }]);
    });

    it("첫 커밋과 견주어 고친 파일과 새 파일을 세고, 에이전트가 커밋해도 바뀐 것으로 남는다", () =>
    {
        const cwd = join(scratch, "repo");
        const git = (...args: ReadonlyArray<string>): void => void execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "ignore" });

        mkdirSync(cwd, { recursive: true });
        writeFileSync(join(cwd, "README.md"), "한 줄\n");
        git("init", "-q", "-b", "main");
        git("add", "-A");
        git("commit", "-q", "-m", "본보기");
        writeFileSync(join(cwd, "README.md"), "한 줄\n두 줄\n");
        git("commit", "-q", "-am", "에이전트의 커밋");
        writeFileSync(join(cwd, "new.txt"), "새 파일\n");

        const changes = workspaceChanges(cwd);

        expect(changes.files).toEqual([{ path: "README.md", added: 1, removed: 0 }, { path: "new.txt", added: 1, removed: 0 }]);
        expect(changes.patch).toContain("+두 줄");
    });
});

describe("작업 폴더의 파일", () =>
{
    it("작업 폴더 밖으로 나가는 경로는 읽지 않는다", () =>
    {
        expect(insideWorkspace("/w/s1", "src/index.js")).toBe("/w/s1/src/index.js");
        expect(insideWorkspace("/w/s1", "../s2/README.md")).toBeUndefined();
        expect(insideWorkspace("/w/s1", "/etc/passwd")).toBeUndefined();
        expect(readWorkspaceFile(scratch, "../../etc/passwd")).toEqual({ ok: false, reason: "outside" });
    });
});

describe("입력칸에서 고른 것", () =>
{
    const direct = readConfig({ PATH: "", CLAUDE_API_KEY: "k" }, "/");
    const gateway = readConfig({ PATH: "", AI_GATEWAY_API_KEY: "g" }, "/");

    it("고른 모델은 열쇠의 길에 맞는 이름으로 넘기고, 고르지 않으면 설정의 모델을 쓴다", () =>
    {
        expect(sdkOptions(direct, { model: "haiku-5.5" }).model).toBe("claude-haiku-5-5");
        expect(sdkOptions(gateway, { model: "haiku-5.5" }).model).toBe("anthropic/claude-haiku-5.5");
        expect(sdkOptions(direct, undefined).model).toBe("claude-opus-5-5");
    });

    it("권한 방식의 기본은 자동이고 노력의 기본은 중간이며, Ultracode 는 세션 설정으로 켠다", () =>
    {
        expect(sdkOptions(direct, undefined)).toEqual({ model: "claude-opus-5-5", effort: "medium", permissionMode: "auto" });
        expect(sdkOptions(direct, { mode: "default", effort: "max", ultracode: true })).toMatchObject({ permissionMode: "default", effort: "max", settings: { ultracode: true } });
    });
});

describe("SDK 메시지 옮기기", () =>
{
    it("background_tasks_changed 는 활동이 아닌 작업(ambient)을 뺀 목록 전체로 옮긴다", () =>
    {
        const normalize = createNormalizer();
        const message = {
            type: "system",
            subtype: "background_tasks_changed",
            tasks: [
                { task_id: "b1", task_type: "local_bash", description: "Start dev server" },
                { task_id: "b2", task_type: "local_agent", description: "Explore repo", subagent_type: "Explore" },
                { task_id: "b3", task_type: "monitor", description: "watch", ambient: true },
            ],
            uuid: "00000000-0000-0000-0000-000000000000",
            session_id: "s1",
        } satisfies SDKMessage;

        expect(normalize(message)).toEqual([{
            kind: "tasks.background",
            tasks: [
                { id: "b1", type: "local_bash", description: "Start dev server" },
                { id: "b2", type: "local_agent", description: "Explore repo", subagentType: "Explore" },
            ],
        }]);
    });
});
