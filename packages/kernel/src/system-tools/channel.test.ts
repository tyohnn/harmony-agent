import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, roughTokens } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelFeed, postToChannel } from "../channels";
import { LOCAL_USER, type KernelConfig } from "../config";
import { readDriveFile } from "../drive";
import { createAgent, hire } from "../instances";
import { inviteToProject, openProject } from "../projects";
import { ledProjectInLedger, sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { PROJECT_TOOLS, notCoordinator, roleWith } from "./channel";
import type { ToolCaller, ToolOutcome } from "./registry";
import { threadOpen } from "./thread-open";

/**
 * 채널의 시스템 도구 넷. 읽기 · 찾기는 구성원인 채널만, 스레드 열기 · 요약 고치기는 그 채널의 코디네이터만 받는다.
 *
 * 마케팅 프로젝트: 팀장(코디네이터) · 카피 · 조사. 영업 프로젝트: 영업팀장(코디네이터). 가을 캠페인은 하모니가 코디네이터이고 팀장 · 카피 · 조사를 더했다.
 * 바깥 고용한 에이전트는 어느 채널에도 들지 않는다.
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "", sales: "", outsider: "" };
const ids = { marketing: "", sales: "", project: "" };
const channels = { marketing: "", sales: "", project: "" };

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const as = async (instanceId: string): Promise<ToolCaller> => ({ sessionId: await sessionInLedger(config, instanceId), instanceId });

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = [...PROJECT_TOOLS, threadOpen].find((candidate) => candidate.name === name);

    if (tool === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return tool.call(input, caller, config);
};

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : {});

/**
 * 가을 캠페인의 스레드(일하는 세션) 하나를 DB 에 바로 적는다(2026-12-09 부터 뿌리 메시지 없이). 사람의 메시지와 턴의 답이 번갈아 서고, 연 사람은 창의 사람이다
 */
const workThread = async (instanceId: string, title: string, turns: ReadonlyArray<{ readonly said: string; readonly result: string }>): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({ id, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: turns[0]?.said ?? "", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-05T05:00:00.000Z", projectId: ids.project, title, instanceId, openedBy: LOCAL_USER.id });

    for (const [index, turn] of turns.entries())
    {
        const events: ReadonlyArray<SessionEvent> = [
            { kind: "user.said", text: turn.said },
            { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, result: turn.result },
        ];

        for (const [offset, event] of events.entries())
        {
            await config.store.appendEvent(id, { kind: "event", at: index * 60_000 + offset * 30_000, event }, "2026-11-05T05:00:00.000Z");
        }
    }

    return id;
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-tools-");
    config = temp.config;

    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.research = await deploy("조사");
    cast.sales = await deploy("영업팀장");
    cast.outsider = await deploy("바깥");

    // ⚠ 가을 캠페인을 먼저 연다. `openProject` 는 하모니를 맞추며 옛 프로젝트의 코디네이터를 하모니로 옮긴다(`ensureHarmony`)
    const opened = await openProject({ name: "가을 캠페인" }, config);

    ids.project = opened.kind === "opened" ? opened.project.id : "";

    for (const member of [cast.lead, cast.copy, cast.research])
    {
        await inviteToProject(ids.project, { type: "instance", instanceId: member }, config);
    }

    ids.marketing = await ledProjectInLedger(config, "마케팅", { coordinator: cast.lead, invitees: [cast.copy, cast.research] });
    ids.sales = await ledProjectInLedger(config, "영업", { coordinator: cast.sales });
    channels.marketing = `project:${ids.marketing}`;
    channels.sales = `project:${ids.sales}`;
    channels.project = `project:${ids.project}`;
});

afterAll(() => temp.cleanup());

describe("거절 글의 역할 이름", () =>
{
    it("프로젝트 채널은 코디네이터로 호출하고 받침에 맞는 조사를 붙인다", () =>
    {
        const project = { kind: "project", projectId: "p" } as const;

        expect([roleWith(project, "이"), roleWith(project, "은")]).toEqual(["코디네이터가", "코디네이터는"]);
        expect(notCoordinator(project)).toBe("이 채널의 코디네이터만 쓸 수 있는 도구예요.");
    });
});

describe("채널 읽기", () =>
{
    it("채널 없이 읽으면 그 고용한 에이전트가 구성원인 채널과 그 채널에서의 역할을 받고, 어느 채널에도 들지 않은 고용한 에이전트는 빈 목록이다", async () =>
    {
        const copy = data(await call("project.read", {}, await as(cast.copy))).channels;
        const lead = data(await call("project.read", {}, await as(cast.lead))).channels;

        // ⚠ 프로젝트의 목록은 연 때의 차례라, 같은 때에 선 두 프로젝트의 차례는 견주지 않는다
        expect(copy).toHaveLength(2);
        expect(copy).toEqual(expect.arrayContaining([
            { channel: channels.marketing, name: "마케팅", kind: "project", coordinator: "팀장", role: "member" },
            { channel: channels.project, name: "가을 캠페인", kind: "project", coordinator: "하모니", role: "member" },
        ]));
        // ⚠ 팀장은 마케팅의 코디네이터이고, 하모니가 맡은 가을 캠페인에서는 구성원이다
        expect(lead).toEqual(expect.arrayContaining([expect.objectContaining({ channel: channels.marketing, role: "coordinator" }), expect.objectContaining({ channel: channels.project, role: "member" })]));
        expect(data(await call("project.read", {}, await as(cast.outsider)))).toEqual({ channels: [] });
    });

    it("본문은 오래된 것부터 한 쪽씩 읽고, 쪽을 선택하지 않으면 가장 최근 쪽이며 earlier 로 앞쪽을 읽는다. 코디네이터가 받은 말에는 답한 코디네이터가 함께 서고, 멘션으로 연 스레드는 뿌리 없이 서서 본문의 말에 달리지 않는다", async () =>
    {
        for (const text of ["첫째 말", "둘째 말", "셋째 말", "@조사 넷째 말"])
        {
            await postToChannel({ kind: "project", projectId: ids.project }, { text }, config);
        }

        const copy = await as(cast.copy);
        const latest = data(await call("project.read", { channel: channels.project, limit: 2 }, copy));
        const earlier = data(await call("project.read", { channel: channels.project, limit: 2, from: Number(latest.earlier) }, copy));

        expect(latest).toMatchObject({ channel: channels.project, name: "가을 캠페인", total: 4, from: 2, earlier: 0 });
        expect(latest.messages).toMatchObject([
            { text: "셋째 말", author: "김지수", threads: [{ agent: "하모니" }] },
            { text: "@조사 넷째 말", author: "김지수", threads: [] },
        ]);
        expect(earlier).toMatchObject({ from: 0, later: 2, messages: [{ text: "첫째 말" }, { text: "둘째 말" }] });
    });

    it("thread 에 스레드 번호를 주면 그 일하는 세션의 사람의 메시지와 에이전트의 답을 시각 차례로 읽고, 본문 읽기는 프로젝트의 스레드를 threads 로 함께 싣는다", async () =>
    {
        const thread = await workThread(cast.copy, "가을 카피 붙이기", [{ said: "카피도 붙여 줘", result: "카피 세 줄을 썼어요." }]);
        const read = data(await call("project.read", { channel: channels.project, thread }, await as(cast.lead)));

        expect(read).toMatchObject({ channel: channels.project, thread, title: "가을 카피 붙이기", total: 2 });
        expect(read.lines).toMatchObject([
            { who: "김지수", role: "human", text: "카피도 붙여 줘" },
            { who: "카피", role: "agent", text: "카피 세 줄을 썼어요." },
        ]);
        expect(data(await call("project.read", { channel: channels.project }, await as(cast.lead))).threads).toEqual(expect.arrayContaining([expect.objectContaining({ thread, title: "가을 카피 붙이기", agent: "카피" })]));
    });

    it("다른 프로젝트의 스레드 번호와 채널 세션의 번호는 찾지 못했다고 답한다 — 스레드는 그 프로젝트의 일하는 세션뿐이다", async () =>
    {
        const thread = await workThread(cast.copy, "남의 스레드", [{ said: "안녕", result: "네" }]);
        const channelSessionId = await as(cast.lead);

        expect(await call("project.read", { channel: channels.marketing, thread }, await as(cast.lead))).toMatchObject({ ok: false });
        expect(await call("project.read", { channel: channels.project, thread: channelSessionId.sessionId }, await as(cast.lead))).toMatchObject({ ok: false });
    });

    it("구성원이 아닌 채널과 그 채널의 스레드는 거절이 아니라 찾지 못했다고 답한다", async () =>
    {
        const missing = { ok: false, message: expect.stringContaining("찾지 못했어요") };
        const feed = await channelFeed({ kind: "project", projectId: ids.project }, config);

        expect(await call("project.read", { channel: channels.sales }, await as(cast.copy))).toEqual(missing);
        expect(await call("project.read", { channel: channels.marketing }, await as(cast.outsider))).toEqual(missing);
        expect(await call("project.read", { channel: channels.marketing, thread: feed?.posts[0]?.id }, await as(cast.copy))).toEqual(missing);
        expect(await call("project.search", { query: "말", channel: channels.sales }, await as(cast.copy))).toEqual(missing);
    });

    it("채널 번호의 꼴이 틀리면 처리기를 호출하기 전에 막는다", async () =>
    {
        expect(await call("project.read", { channel: "org" }, await as(cast.copy))).toEqual({ ok: false, message: expect.stringContaining("입력이 맞지 않아요") });
    });
});

describe("채널 찾기", () =>
{
    it("구성원인 채널에서 본문의 글과 스레드 제목을 대소문자 없이 찾아 최근 것부터 돌려주고, 남의 채널은 찾지 않는다. 코디네이터가 채널 세션에서 받은 말은 스레드 세션이 없어 본문의 글로만 찾는다", async () =>
    {
        await postToChannel({ kind: "project", projectId: ids.sales }, { text: "영업도 Autumn 캠페인" }, config);
        await postToChannel({ kind: "project", projectId: ids.marketing }, { text: "AUTUMN 카피 회의" }, config);

        const hits = data(await call("project.search", { query: "autumn" }, await as(cast.copy))).hits;
        const rows = Array.isArray(hits) ? hits.map((hit: Readonly<Record<string, unknown>>) => [hit.match, hit.channel, hit.author, hit.text]) : [];

        expect(rows.sort()).toEqual([["message", channels.marketing, "김지수", "AUTUMN 카피 회의"]]);
        expect(JSON.stringify(hits)).not.toContain("영업도");
    });

    it("스레드의 제목에서 찾은 것은 그 스레드 번호(thread)를 가리켜 project_read 에 그대로 준다", async () =>
    {
        const thread = await workThread(cast.copy, "겨울 카피를 붙여 둔 자리", [{ said: "겨울도 붙여 줘", result: "붙였어요." }]);
        const hits = data(await call("project.search", { query: "겨울 카피를 붙여", channel: channels.project }, await as(cast.research))).hits;

        expect(hits).toMatchObject([{ match: "thread", channel: channels.project, thread, author: "카피" }]);
    });
});

describe("스레드 열기(코디네이터)", () =>
{
    it("코디네이터가 호출하면 본문에는 아무것도 남지 않고, 그 구성원의 스레드(일하는 세션)가 제목과 함께 위임장을 첫 메시지로 열린다. 받은 thread 는 그 세션의 번호다", async () =>
    {
        const before = (await channelFeed({ kind: "project", projectId: ids.marketing }, config))?.posts.length;
        const opened = await call("thread.open", { channel: channels.marketing, member: "카피", title: "가을 카피 초안", brief: "가을 캠페인 카피를 세 줄로 써 줘" }, await as(cast.lead));
        const feed = await channelFeed({ kind: "project", projectId: ids.marketing }, config);
        const sessionId = String(data(opened).thread);

        expect(opened).toMatchObject({ ok: true, data: { channel: channels.marketing, member: "카피" } });
        expect(feed?.posts.length).toBe(before);
        expect(feed?.sessions.map((line) => [line.sessionId, line.instanceId, line.title])).toContainEqual([sessionId, cast.copy, "가을 카피 초안"]);
        const record = await config.store.getSession(config.tenantId, sessionId);

        expect(record).toMatchObject({ projectId: ids.marketing, header: { prompt: "가을 캠페인 카피를 세 줄로 써 줘" } });
        expect(record?.threadId).toBeUndefined();
    });

    it("코디네이터가 아닌 구성원 · 맡지 않은 채널 · 없는 구성원 · 자기 자신은 거절하고 고칠 길을 알린다", async () =>
    {
        const brief = { title: "일", brief: "해 줘" };

        expect(await call("thread.open", { channel: channels.marketing, member: "조사", ...brief }, await as(cast.copy))).toEqual({ ok: false, message: "이 채널의 코디네이터만 쓸 수 있는 도구예요." });
        expect(await call("thread.open", { channel: channels.sales, member: "영업팀장", ...brief }, await as(cast.lead))).toEqual({ ok: false, message: expect.stringContaining("찾지 못했어요") });
        expect(await call("thread.open", { channel: channels.marketing, member: "디자이너", ...brief }, await as(cast.lead))).toEqual({ ok: false, message: expect.stringContaining("카피 · 조사 · 팀장") });
        expect(await call("thread.open", { channel: channels.marketing, member: "팀장", ...brief }, await as(cast.lead))).toEqual({ ok: false, message: expect.stringContaining("자기에게는") });
    });
});

describe("채널 요약의 도구(걷었다)", () =>
{
    it("채널 요약을 고치던 summary.update 는 없다. 채널의 핵심 메모리(memory/MEMORY.md)는 코디네이터가 메모리 도구로 고친다(2026-11-06)", () =>
    {
        expect([...PROJECT_TOOLS, threadOpen].map((tool) => tool.name)).toEqual(["project.read", "project.search", "thread.open"]);
    });
});
