import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type ChannelScope, type Principal } from "@os-playground/agents";
import { encodeLine, type SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { sessionSummary } from "./catalog";
import { channelStanding, joinChannel } from "./channel-access";
import { channelInfo } from "./channel-context";
import { completeThread } from "./channel-wake";
import { sendToChannel } from "./channel-session";
import { channelFeed, postToChannel, replyInThread } from "./channels";
import { kernelFor, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { getProject, openProject } from "./projects";
import { answer, loadSession, subscribe } from "./registry";
import { addTeamMember } from "./teams";
import { ledTeamInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { sendMessage } from "./turns";

/**
 * 프로젝트를 다루는 사람(2026-11-18). 프로젝트는 만든 사람 하나만 다루고(말 보내기 · 멘션 · 승인 · 댓글), 다른 조직원은 보기만 한다.
 * 규칙은 도메인의 `canControlProject` 이고 여기서는 창구가 부르는 커널의 관문을 잰다.
 *
 * 나(소유자)가 프로젝트를 만들고, 동료(구성원)는 그 프로젝트 채널에 들어와 있다. 들어와도 보기만 한다.
 */
const FIX = "README 의 오타를 고쳐 줘";

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;
let channel: ChannelScope = { kind: "project", projectId: "" };

const event = (at: number, payload: SessionEvent): { readonly kind: "event"; readonly at: number; readonly event: SessionEvent } => ({ kind: "event", at, event: payload });

/** 그 세션의 이벤트를 모으고, 기다리는 이벤트가 올 때까지 기다리는 손잡이 */
const watch = async (sessionId: string, config: KernelConfig): Promise<{ readonly events: Array<SessionEvent>; readonly until: (kind: SessionEvent["kind"]) => Promise<void> }> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(sessionId, 0, (timed) => events.push(timed.event), config);

    return {
        events,
        until: async (kind) =>
        {
            for (let tries = 0; tries < 200 && !events.some((each) => each.kind === kind); tries += 1)
            {
                await new Promise((resolve) => setTimeout(resolve, 10));
            }
        },
    };
};

const requestOf = (events: ReadonlyArray<SessionEvent>): string =>
{
    const asked = events.find((each) => each.kind === "permission.asked");

    return asked?.kind === "permission.asked" ? asked.requestId : "";
};

/** 만든 사람이 승인해 그 턴을 끝까지 실행한다 */
const finish = async (sessionId: string): Promise<void> =>
{
    const run = await watch(sessionId, me);

    await run.until("permission.asked");
    await answer(sessionId, requestOf(run.events), "allow", me);
    await run.until("session.finished");
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-project-control-");

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: FIX, model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            event(1, { kind: "user.said", text: FIX }),
            event(2, { kind: "tool.called", toolUseId: "t1", name: "Edit", input: { file_path: "/recorded/cwd/README.md" } }),
            event(3, { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Edit", input: {} }),
            event(4, { kind: "permission.answered", requestId: "p1", decision: "allow" }),
            event(5, { kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false }),
            event(6, { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.001, durationMs: 4, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: "고쳤어요" }),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(temp.root, "recordings", "20261105-120000.jsonl"), `${lines.join("\n")}\n`);
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);

    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

    const { teamId } = await ledTeamInLedger(me, "캠페인 팀");
    const researcher = (await hire((await createAgent(blankConfig("리서처"), me)).id, { name: "리서처" }, me))?.id ?? "";

    await addTeamMember(teamId, { type: "instance", instanceId: researcher }, me);

    const opened = await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: teamId }, me);

    channel = { kind: "project", projectId: opened.kind === "opened" ? opened.project.id : "" };
    // ⚠ 동료는 프로젝트 채널에 들어와 구성원이 되어도 보기만 한다
    await joinChannel(channel, colleague);
});

afterAll(() => temp.cleanup());

describe("프로젝트를 다루는 사람", () =>
{
    it("프로젝트를 만든 사람만 그 프로젝트에 메시지를 보내고 멘션할 수 있고, 다른 조직원이 보내면 거절한다", async () =>
    {
        // 다른 조직원: 본문에 남기기 · 멘션 · 스레드에 답하기 · 세션에 이어 말하기를 모두 거절한다
        expect(await postToChannel(channel, { text: "저도 한마디" }, colleague)).toEqual({ kind: "view-only" });
        expect(await postToChannel(channel, { text: `@리서처 ${FIX}` }, colleague)).toEqual({ kind: "view-only" });

        // 만든 사람: 멘션하면 그 메시지 아래 스레드에 받는 이의 세션이 선다
        const posted = await postToChannel(channel, { text: `@리서처 ${FIX}`, options: { mode: "default" } }, me);
        const rootId = posted.kind === "posted" ? posted.id : "";
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        expect(posted).toMatchObject({ kind: "posted", route: "mentioned" });
        await finish(sessionId);

        expect(await replyInThread(rootId, { text: "끼어들기" }, colleague)).toEqual({ kind: "view-only" });
        expect(await completeThread(rootId, colleague)).toEqual({ kind: "view-only" });
        expect(await sendMessage(sessionId, { text: "끼어들기" }, colleague)).toBe("view-only");
        expect((await me.store.listChannelMessages(me.tenantId, channel)).map((message) => message.author)).toEqual([{ type: "user", userId: me.principal.kind === "person" ? me.principal.userId : "" }]);
    });

    it("프로젝트의 승인(도구 허용 · 앱 동의)은 만든 사람만 누를 수 있다", async () =>
    {
        // 만든 사람이 시작한 턴
        const posted = await postToChannel(channel, { text: `@리서처 ${FIX}`, options: { mode: "default" } }, me);
        const started = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(started, colleague);

        await run.until("permission.asked");

        expect(await answer(started, requestOf(run.events), "allow", colleague)).toBe("view-only");
        expect(run.events.some((each) => each.kind === "permission.answered")).toBe(false);
        expect(await answer(started, requestOf(run.events), "allow", me)).toBe("answered");
        await run.until("session.finished");

        // 사람 없이 시작한 턴(에이전트가 전한 말 · 일정 · 웹훅)도 그 세션을 보는 다른 조직원이 아니라 만든 사람이 승인한다
        const info = await channelInfo(channel, me);
        const sent = info === undefined ? undefined : await sendToChannel(info, { text: FIX, options: { mode: "default" } }, me);
        const relayed = sent === undefined || sent.kind === "missing" ? "" : sent.sessionId;
        const quiet = await watch(relayed, colleague);

        await quiet.until("permission.asked");

        expect(await answer(relayed, requestOf(quiet.events), "allow", colleague)).toBe("view-only");
        expect(await answer(relayed, requestOf(quiet.events), "allow", me)).toBe("answered");
        await quiet.until("session.finished");
    });

    it("다른 조직원은 프로젝트의 대화와 결과를 볼 수 있다", async () =>
    {
        const posted = await postToChannel(channel, { text: `@리서처 ${FIX}`, options: { mode: "default" } }, me);
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await finish(sessionId);

        // 프로젝트와 채널 본문 · 스레드를 보고, 보기만 한다는 처지를 받는다
        expect(await getProject(channel.kind === "project" ? channel.projectId : "", colleague)).toBeDefined();
        expect(await channelStanding(channel, colleague)).toMatchObject({ member: false });

        const feed = await channelFeed(channel, colleague);

        expect(feed?.posts.find((post) => post.id === (posted.kind === "posted" ? posted.id : ""))?.threads.map((thread) => thread.sessionId)).toEqual([sessionId]);

        // 스레드 세션의 대화와 결과(턴 끝의 답)를 읽는다
        expect(await sessionSummary(sessionId, colleague)).toMatchObject({ id: sessionId, viewOnly: true });
        expect(await sessionSummary(sessionId, me)).not.toHaveProperty("viewOnly");
        expect((await loadSession(sessionId, colleague))?.events.map((timed) => timed.event).find((each) => each.kind === "session.finished")).toMatchObject({ result: "고쳤어요" });
    });
});
