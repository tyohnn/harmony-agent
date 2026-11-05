import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { SessionSummary } from "./catalog";
import { readConfig, type KernelConfig } from "./config";
import { coordinatorLines, createProject, getProject, listProjects, projectThreads, tellCoordinator, updateProject, type Project } from "./projects";
import { forgetSessions } from "./registry";

let root = "";
let config: KernelConfig;
const previous = process.env.KERNEL_WORKSPACES;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-projects-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    config = readConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    if (previous === undefined)
    {
        delete process.env.KERNEL_WORKSPACES;
    }
    else
    {
        process.env.KERNEL_WORKSPACES = previous;
    }
});

const summary = (over: Partial<SessionSummary>): SessionSummary => ({
    id: "t", title: "스레드", startedAt: "2026-11-04T00:00:00.000Z", updatedAt: "2026-11-04T00:00:00.000Z", status: "finished", summary: "", pinned: false, archived: false, ...over,
});

describe("프로젝트", () =>
{
    it("새 프로젝트는 고정된 채로 서고 목록은 늦게 만든 것부터다", async () =>
    {
        await createProject("첫째", config, new Date("2026-11-04T00:00:00Z"));
        await createProject("둘째", config, new Date("2026-11-04T01:00:00Z"));

        expect((await listProjects(config)).map((project) => [project.name, project.pinned])).toEqual([["둘째", true], ["첫째", true]]);
    });

    it("이름을 바꾸고 고정을 풀 수 있고, 없는 프로젝트는 바꾸지 않는다", async () =>
    {
        const project = await createProject("셋째", config);

        expect(await updateProject(project.id, { name: " 넷째 ", pinned: false }, config)).toMatchObject({ name: "넷째", pinned: false });
        expect(await updateProject("00000000-0000-0000-0000-000000000000", { pinned: true }, config)).toBeUndefined();
    });

    it("코디네이터에게 말하면 그 말로 프로젝트의 스레드가 열리고, 말과 스레드가 프로젝트에 남는다", async () =>
    {
        const project = await createProject("README 손보기", config);
        const threadId = await tellCoordinator(project.id, { text: "README 의 오타를 고쳐 줘" }, config);

        expect(threadId).toBeDefined();
        expect((await getProject(project.id, config))?.messages).toMatchObject([{ text: "README 의 오타를 고쳐 줘", threadId }]);
        expect((await projectThreads(project.id, config)).map((thread) => thread.id)).toEqual([threadId]);
    });
});

describe("코디네이터의 대화", () =>
{
    const project: Project = { id: "p", tenantId: "t", name: "p", createdAt: "2026-11-04T00:00:00.000Z", pinned: true, messages: [{ text: "고쳐 줘", threadId: "a", at: "2026-11-04T00:00:01.000Z" }], teamIds: [], invitees: [] };

    it("사람의 말과 스레드의 소식을 시각 차례로 늘어놓고, 도는 중인 스레드는 소식이 없다", () =>
    {
        const lines = coordinatorLines(project, [
            summary({ id: "a", title: "오타", status: "waiting", updatedAt: "2026-11-04T00:00:05.000Z" }),
            summary({ id: "b", title: "커밋", status: "running", updatedAt: "2026-11-04T00:00:03.000Z" }),
            summary({ id: "c", title: "정리", status: "finished", summary: "README 를 고쳤어요.", updatedAt: "2026-11-04T00:00:04.000Z" }),
        ]);

        expect(lines.map((line) => (line.kind === "said" ? `나: ${line.text}` : `${line.title}${line.text}`))).toEqual([
            "나: 고쳐 줘",
            "정리 스레드가 끝났어요. README 를 고쳤어요.",
            "오타 스레드가 승인을 기다려요. 스레드에서 「허용」이 보이면 눌러 주세요.",
        ]);
    });
});
