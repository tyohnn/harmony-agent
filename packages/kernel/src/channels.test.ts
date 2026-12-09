import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { channelFeed, channelMessages, coordinatedBy, postToChannel, UNSTAFFED_NAME } from "./channels";
import { localConfig, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { inviteToProject, openProject, tellCoordinator } from "./projects";
import { harmonyOf } from "./harmony";
import { forgetSessions } from "./registry";
import { ledProjectInLedger } from "./testing/fixtures";
import { sendMessage, startSession } from "./turns";

/**
 * 채널. 본문에 남긴 말을 누가 받는지와, 멘션받은 구성원의 스레드(일하는 세션, 2026-12-09 부터 뿌리 메시지 없이)가 어떻게 서는지를 잰다.
 *
 * ⚠ 녹화가 없는 임시 저장소라 열린 세션은 곧 「녹화가 없어요」로 멈춘다. 여기서는 어느 고용한 에이전트의 세션이 어떤 스레드로 섰는지만 본다.
 */
let root = "";
let config: KernelConfig;
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-channels-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

const deploy = async (name: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig(name), config);

    return (await hire(agent.id, { name }, config))?.id ?? "";
};

/**
 * 고용한 에이전트 둘을 둔 프로젝트. 작가가 코디네이터를 맡고 리서처를 더한다. 하모니가 아닌 코디네이터가 받는 길을 재는 받침이다
 * (`openProject` 는 늘 하모니에게 맡긴다). 팀이 맡던 자리는 2026-11-20 부터 이것이 대신한다
 */
const ledProject = async (name: string): Promise<{ readonly projectId: string; readonly writer: string; readonly researcher: string }> =>
{
    const writer = await deploy(`${name} 작가`);
    const researcher = await deploy(`${name} 리서처`);
    const projectId = await ledProjectInLedger(config, name, { coordinator: writer, invitees: [researcher] });

    return { projectId, writer, researcher };
};

/** 하모니가 맡는 프로젝트를 열고 리서처를 더한다 */
const harmonyProject = async (name: string, now?: Date): Promise<{ readonly projectId: string; readonly researcher: string }> =>
{
    const researcher = await deploy(`${name} 리서처`);
    const opened = await openProject({ name }, config, now);
    const projectId = opened.kind === "opened" ? opened.project.id : "";

    await inviteToProject(projectId, { type: "instance", instanceId: researcher }, config);

    return { projectId, researcher };
};

describe("채널 본문", () =>
{
    it("아무도 호출하지 않은 말은 그 메시지 아래 스레드 세션을 열지 않고 코디네이터의 채널 세션이 받으며, 그 스레드에는 코디네이터의 줄이 선다. 본문에는 사람의 메시지만 선다", async () =>
    {
        const { projectId, writer } = await ledProject("콘텐츠");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "이번 주 글감을 정리해 줘" }, config);
        const feed = await channelFeed({ kind: "project", projectId }, config);
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator", sessionId: feed?.channelSession?.sessionId });
        expect(session).toMatchObject({ instanceId: writer, header: { channel: { key: `project:${projectId}` } } });
        expect(session?.threadId).toBeUndefined();
        expect(await config.store.listSessions(config.tenantId, { threadIds: [posted.kind === "posted" ? posted.id : ""] })).toEqual([]);
        expect(feed?.coordinator?.instanceId).toBe(writer);
        expect(feed?.posts.map((post) => [post.text, post.author.name, post.threads.map((thread) => [thread.instanceId, thread.sessionId, thread.lines?.map((line) => line.text)])])).toEqual([
            ["이번 주 글감을 정리해 줘", "김지수", [[writer, session?.id, ["이번 주 글감을 정리해 줘"]]]],
        ]);
    });

    it("본문에서 코디네이터를 호출하면 멘션 없는 말처럼 코디네이터의 채널 세션이 받고, 넘기는 글에서 멘션을 뺀다", async () =>
    {
        const { projectId } = await ledProject("편집");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "@편집 작가 이번 주 글감을 정리해 줘" }, config);
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator" });
        expect(session?.header).toMatchObject({ prompt: "이번 주 글감을 정리해 줘", channel: { key: `project:${projectId}` } });
    });

    it("본문에서 @멘션한 에이전트가 코디네이터보다 앞서 받아 그 에이전트의 스레드가 뿌리 메시지 없이 선다. 첫 메시지와 제목에서는 멘션이 빠진다", async () =>
    {
        const { projectId, researcher } = await ledProject("리서치");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "@리서치 리서처 경쟁사를 조사해 줘" }, config);
        const feed = await channelFeed({ kind: "project", projectId }, config);
        const sessionId = posted.kind === "posted" ? (posted.sessionId ?? "") : "";
        const session = await config.store.getSession(config.tenantId, sessionId);

        expect(posted).toMatchObject({ kind: "posted", route: "mentioned" });
        expect(session).toMatchObject({ instanceId: researcher, projectId, title: "경쟁사를 조사해 줘", header: { prompt: "경쟁사를 조사해 줘" } });
        expect(session?.threadId).toBeUndefined();
        expect(session?.header.channel).toBeUndefined();
        expect(feed?.sessions.map((line) => [line.sessionId, line.instanceId, line.title])).toEqual([[sessionId, researcher, "경쟁사를 조사해 줘"]]);
    });

    it("프로젝트 채널은 코디네이터(하모니)의 채널 세션이 받고, 멘션한 구성원의 스레드 세션은 프로젝트의 세션이기도 하다", async () =>
    {
        const { projectId, researcher } = await harmonyProject("11월 캠페인");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "기획안 초안을 써 줘" }, config);
        const mentioned = await postToChannel({ kind: "project", projectId }, { text: "@11월 캠페인 리서처 자료를 찾아 줘" }, config);
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");
        const thread = await config.store.getSession(config.tenantId, mentioned.kind === "posted" ? (mentioned.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator" });
        expect(session).toMatchObject({ instanceId: (await harmonyOf(config))?.id, title: "11월 캠페인 · 코디네이터", header: { channel: { key: `project:${projectId}` } } });
        expect(thread).toMatchObject({ instanceId: researcher, projectId });
    });

    it("코디네이터에게 한 말(tellCoordinator)은 멘션이 있어도 본문의 사람의 메시지로 서고 코디네이터(하모니)의 채널 세션이 받으며, 그 스레드에 코디네이터의 줄이 선다", async () =>
    {
        const { projectId } = await harmonyProject("가을 행사", new Date("2026-11-04T00:00:00Z"));
        const harmony = (await harmonyOf(config))?.id;
        const messageId = await tellCoordinator(projectId, { text: "@행사 리서처 장소 후보를 정리해 줘" }, config, new Date("2026-11-04T00:00:00Z"));
        const feed = await channelFeed({ kind: "project", projectId }, config);
        const session = await config.store.getSession(config.tenantId, feed?.channelSession?.sessionId ?? "");

        expect(session).toMatchObject({ instanceId: harmony, title: "가을 행사 · 코디네이터", header: { prompt: "@행사 리서처 장소 후보를 정리해 줘", channel: { key: `project:${projectId}` } } });
        expect(await config.store.listSessions(config.tenantId, { threadIds: [messageId ?? ""] })).toEqual([]);
        expect(feed?.posts.map((post) => [post.id, post.text, post.author.name, post.legacy, post.threads.map((thread) => [thread.instanceId, thread.sessionId])])).toEqual([
            [messageId, "@행사 리서처 장소 후보를 정리해 줘", "김지수", false, [[harmony, session?.id]]],
        ]);
        expect((await config.store.getProject(config.tenantId, projectId))?.messages).toEqual([]);
    });

    it("2026-11-06 전에 코디네이터에게 한 말(project.messages)은 고용한 에이전트 없는 세션의 옛 메시지로 서고, 아무도 호출하지 않은 새 말은 코디네이터(하모니)가 받는다", async () =>
    {
        const { projectId } = await harmonyProject("가을 전시", new Date("2026-11-04T00:00:00Z"));
        const old = await startSession({ text: "README 의 오타를 고쳐 줘" }, config, { projectId });

        await config.store.addProjectMessage(config.tenantId, projectId, { text: "README 의 오타를 고쳐 줘", threadId: old.id, at: "2026-11-04T00:00:00.000Z" });

        const posted = await postToChannel({ kind: "project", projectId }, { text: "새 일을 맡아 줘" }, config);
        const feed = await channelFeed({ kind: "project", projectId }, config);
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator" });
        expect(session).toMatchObject({ instanceId: (await harmonyOf(config))?.id });
        expect(feed?.posts.map((post) => [post.text, post.legacy, post.threads.map((thread) => thread.name)])[0]).toEqual(["README 의 오타를 고쳐 줘", true, [UNSTAFFED_NAME]]);
        expect(feed?.posts[0]?.threads[0]?.sessionId).toBe(old.id);
    });

    it("없는 채널에는 남기지 않고, 빈 말은 받지 않는다", async () =>
    {
        const { projectId } = await ledProject("운영");

        expect(await postToChannel({ kind: "project", projectId: "00000000-0000-4000-8000-000000000000" }, { text: "안녕" }, config)).toEqual({ kind: "missing" });
        expect(await postToChannel({ kind: "project", projectId }, { text: "   " }, config)).toEqual({ kind: "invalid" });
        expect(await channelFeed({ kind: "project", projectId: "00000000-0000-4000-8000-000000000000" }, config)).toBeUndefined();
    });
});

describe("스레드의 답", () =>
{
    it("사람이 끝난 스레드에 이어 말하면 그 스레드가 다시 열리고 같은 세션이 그 말을 받는다 — 끝난 일에 다시 말하면 이어서 하는 것이다(10c-5)", async () =>
    {
        const { projectId } = await ledProject("홍보");
        const asked = await postToChannel({ kind: "project", projectId }, { text: "@홍보 리서처 보도 자료를 써 줘" }, config);
        const sessionId = asked.kind === "posted" ? (asked.sessionId ?? "") : "";

        await config.store.closeSession(config.tenantId, sessionId, { at: new Date().toISOString(), by: { type: "user", userId: "u" }, result: "" });

        expect(await sendMessage(sessionId, { text: "더 짧게 해 줘" }, config)).not.toBe("missing");
        expect((await config.store.getSession(config.tenantId, sessionId))?.closure).toBeUndefined();
    });
});

describe("채널을 읽는 도구가 쓸 것", () =>
{
    it("본문은 남긴 차례로 읽히고, 고용한 에이전트가 코디네이터인 채널을 찾는다", async () =>
    {
        // ⚠ 하모니의 프로젝트를 먼저 연다. `openProject` 는 하모니를 맞추며 옛 프로젝트의 코디네이터를 하모니로 옮긴다(`ensureHarmony`)
        const opened = await openProject({ name: "편집 프로젝트" }, config);
        const { projectId, writer } = await ledProject("편집 둘");

        await postToChannel({ kind: "project", projectId }, { text: "하나" }, config);
        await postToChannel({ kind: "project", projectId }, { text: "둘" }, config);

        expect((await channelMessages({ kind: "project", projectId }, config)).map((message) => message.text)).toEqual(["하나", "둘"]);
        expect(await coordinatedBy(writer, config)).toEqual([{ kind: "project", projectId }]);
        expect(await coordinatedBy((await harmonyOf(config))?.id ?? "", config)).toContainEqual({ kind: "project", projectId: opened.kind === "opened" ? opened.project.id : "" });
    });
});
