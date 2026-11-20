import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { callIntoThread, channelFeed, channelMessages, coordinatedBy, postToChannel, replyInThread, UNSTAFFED_NAME } from "./channels";
import { localConfig, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { inviteToProject, openProject, tellCoordinator } from "./projects";
import { harmonyOf } from "./harmony";
import { flushSession, forgetSessions } from "./registry";
import { ledProjectInLedger } from "./testing/fixtures";
import { startSession } from "./turns";

/**
 * 채널. 본문에 남긴 말을 누가 스레드에서 받는지와, 스레드의 답이 어느 세션으로 가는지를 잰다.
 *
 * ⚠ 녹화가 없는 임시 저장소라 열린 세션은 곧 「녹화가 없어요」로 멈춘다. 여기서는 어느 고용한 에이전트의 세션이 어느 스레드에 섰는지만 본다.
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

    it("본문에서 @멘션한 에이전트가 코디네이터보다 앞서 스레드로 받고, 그 에이전트의 첫 메시지에는 멘션이 빠진다", async () =>
    {
        const { projectId, researcher } = await ledProject("리서치");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "@리서치 리서처 경쟁사를 조사해 줘" }, config);
        const thread = (await channelFeed({ kind: "project", projectId }, config))?.posts[0]?.threads[0];
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "mentioned" });
        expect(thread).toMatchObject({ instanceId: researcher, name: "리서치 리서처" });
        expect(session?.header.prompt).toBe("경쟁사를 조사해 줘");
        expect(session?.threadId).toBe(posted.kind === "posted" ? posted.id : "");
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
    it("다른 에이전트를 멘션하면 그 에이전트의 세션이 같은 스레드에 새로 서고, 다시 호출하면 그 세션을 잇는다", async () =>
    {
        const { projectId, writer, researcher } = await ledProject("영상");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "다음 영상 대본을 써 줘" }, config);
        const messageId = posted.kind === "posted" ? posted.id : "";
        const started = await replyInThread(messageId, { text: "@영상 리서처 자료도 찾아 줘" }, config);
        const again = await replyInThread(messageId, { text: "@영상 리서처 하나 더" }, config);
        const threads = (await channelFeed({ kind: "project", projectId }, config))?.posts[0]?.threads ?? [];

        expect(started.kind).toBe("started");
        expect(again).toEqual({ kind: "continued", sessionId: started.kind === "started" ? started.sessionId : "" });
        expect(threads.map((thread) => thread.instanceId)).toEqual([writer, researcher]);
    });

    it("아무도 호출하지 않은 답은 마지막으로 호출한 세션이 받고, 없는 메시지에는 답하지 못한다", async () =>
    {
        const { projectId } = await ledProject("홍보");

        expect(await replyInThread("00000000-0000-4000-8000-000000000000", { text: "안녕" }, config)).toEqual({ kind: "missing" });

        const asked = await postToChannel({ kind: "project", projectId }, { text: "@홍보 작가 보도 자료를 써 줘" }, config);
        const continued = await replyInThread(asked.kind === "posted" ? asked.id : "", { text: "더 짧게 해 줘" }, config);

        expect(continued).toEqual({ kind: "continued", sessionId: asked.kind === "posted" ? asked.sessionId : "" });
    });

    it("멘션 없이 고용한 에이전트를 스레드에 호출하면 그 고용한 에이전트의 세션을 열거나 잇고, 채널의 구성원이 아니면 호출하지 못한다", async () =>
    {
        const { projectId, researcher } = await ledProject("기획");
        const outsider = await deploy("바깥 배포");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "기획안을 써 줘" }, config);
        const messageId = posted.kind === "posted" ? posted.id : "";
        const started = await callIntoThread(messageId, researcher, { text: "자료를 모아 줘" }, config);
        const again = await callIntoThread(messageId, researcher, { text: "초안도 다듬어 줘" }, config);

        expect(started.kind).toBe("started");
        expect(again).toEqual({ kind: "continued", sessionId: started.kind === "started" ? started.sessionId : "" });
        expect(await callIntoThread(messageId, outsider, { text: "안녕" }, config)).toEqual({ kind: "missing" });
    });

    it("코디네이터가 마지막으로 받은 스레드에 멘션 없이 답하거나 스레드에서 코디네이터를 호출하면 코디네이터의 채널 세션이 그 스레드와 남긴 사람을 싣고 받는다", async () =>
    {
        const { projectId, researcher } = await ledProject("홍보 둘");
        const posted = await postToChannel({ kind: "project", projectId }, { text: "보도 자료를 써 줘" }, config);
        const messageId = posted.kind === "posted" ? posted.id : "";
        const channelSessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const plain = await replyInThread(messageId, { text: "더 짧게 해 줘" }, config);
        const asked = await replyInThread(messageId, { text: "@홍보 둘 리서처 근거도 찾아 줘" }, config);
        const toResearcher = await replyInThread(messageId, { text: "고마워요" }, config);
        const called = await replyInThread(messageId, { text: "@홍보 둘 작가 정리해 줘" }, config);

        await flushSession(channelSessionId);

        const events = await config.store.readEvents(channelSessionId);

        expect(plain).toEqual({ kind: "continued", sessionId: channelSessionId });
        expect(asked.kind).toBe("started");
        expect(toResearcher).toEqual({ kind: "continued", sessionId: asked.kind === "started" ? asked.sessionId : "" });
        expect(called).toEqual({ kind: "continued", sessionId: channelSessionId });
        expect((await config.store.getSession(config.tenantId, asked.kind === "started" ? asked.sessionId : ""))?.instanceId).toBe(researcher);
        expect(events.flatMap(({ event }) => (event.kind === "user.said" || event.kind === "user.queued" ? [[event.text, event.inbound?.threadId]] : []))).toEqual(expect.arrayContaining([["더 짧게 해 줘", messageId], ["정리해 줘", messageId]]));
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
