import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, roughTokens } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelFeed, postToChannel } from "../channels";
import { LOCAL_USER, type KernelConfig } from "../config";
import { readDriveFile } from "../drive";
import { createAgent, hire } from "../instances";
import { openProject } from "../projects";
import { flushSession } from "../registry";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { PROJECT_TOOLS, notCoordinator, roleWith } from "./channel";
import type { ToolCaller, ToolOutcome } from "./registry";
import { threadOpen } from "./thread-open";

/**
 * 채널의 시스템 도구 넷. 읽기 · 찾기는 구성원인 채널만, 스레드 열기 · 요약 고치기는 그 채널의 코디네이터만 받는다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피 · 조사. 영업팀: 영업팀장. 가을 캠페인은 마케팅팀이 연 프로젝트라 팀장이 그 프로젝트의 코디네이터다.
 * 바깥 고용한 에이전트는 어느 채널에도 들지 않는다.
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "", sales: "", outsider: "" };
const ids = { team: "", salesTeam: "", project: "" };
const channels = { team: "", sales: "", project: "" };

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

/** 스레드 세션 하나를 DB 에 바로 적는다. 사람의 메시지와 턴의 답이 번갈아 서고, 연 사람은 창의 사람이다 */
const threadSession = async (threadId: string, instanceId: string, turns: ReadonlyArray<{ readonly said: string; readonly result: string }>): Promise<string> =>
{
    const id = randomUUID();

    await config.store.createSession({ id, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: turns[0]?.said ?? "", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-05T05:00:00.000Z", threadId, instanceId, openedBy: LOCAL_USER.id });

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

    const team = await createTeam("마케팅", config);
    const sales = await createTeam("영업", config);

    ids.team = team?.id ?? "";
    ids.salesTeam = sales?.id ?? "";
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.research = await deploy("조사");
    cast.sales = await deploy("영업팀장");
    cast.outsider = await deploy("바깥");

    for (const member of [cast.lead, cast.copy, cast.research])
    {
        await addTeamMember(ids.team, { type: "instance", instanceId: member }, config);
    }

    await addTeamMember(ids.salesTeam, { type: "instance", instanceId: cast.sales }, config);
    await setTeamLead(ids.team, cast.lead, config);
    await setTeamLead(ids.salesTeam, cast.sales, config);

    const opened = await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: ids.team }, config);

    ids.project = opened.kind === "opened" ? opened.project.id : "";
    channels.team = `team:${ids.team}`;
    channels.sales = `team:${ids.salesTeam}`;
    channels.project = `project:${ids.project}`;
});

afterAll(() => temp.cleanup());

describe("거절 글의 역할 이름", () =>
{
    it("팀 채널은 팀 코디네이터, 프로젝트 채널은 코디네이터로 호출하고 받침에 맞는 조사를 붙인다", () =>
    {
        const team = { kind: "team", teamId: "t" } as const;
        const project = { kind: "project", projectId: "p" } as const;

        expect([roleWith(team, "이"), roleWith(team, "은"), roleWith(project, "이"), roleWith(project, "은")]).toEqual(["팀 코디네이터가", "팀 코디네이터는", "코디네이터가", "코디네이터는"]);
        expect(notCoordinator(team)).toBe("이 채널의 팀 코디네이터만 쓸 수 있는 도구예요.");
        expect(notCoordinator(project)).toBe("이 채널의 코디네이터만 쓸 수 있는 도구예요.");
    });
});

describe("채널 읽기", () =>
{
    it("채널 없이 읽으면 그 고용한 에이전트가 구성원인 채널과 그 채널에서의 역할을 받고, 어느 채널에도 들지 않은 고용한 에이전트는 빈 목록이다", async () =>
    {
        expect(data(await call("project.read", {}, await as(cast.copy)))).toEqual({
            channels: [
                { channel: channels.team, name: "마케팅", kind: "team", coordinator: "팀장", role: "member" },
                { channel: channels.project, name: "가을 캠페인", kind: "project", coordinator: "하모니", role: "member" },
            ],
        });
        // ⚠ 프로젝트의 코디네이터는 하모니다(2026-11-17). 팀장은 팀 채널의 코디네이터이고 그 팀으로 연 프로젝트에서는 구성원이다
        expect(data(await call("project.read", {}, await as(cast.lead)))).toMatchObject({ channels: [{ role: "coordinator" }, { role: "member" }] });
        expect(data(await call("project.read", {}, await as(cast.outsider)))).toEqual({ channels: [] });
    });

    it("본문은 오래된 것부터 한 쪽씩 읽고, 쪽을 선택하지 않으면 가장 최근 쪽이며 earlier 로 앞쪽을 읽는다. 스레드에서 답한 에이전트가 함께 선다", async () =>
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
            { text: "@조사 넷째 말", author: "김지수", threads: [{ agent: "조사" }] },
        ]);
        expect(earlier).toMatchObject({ from: 0, later: 2, messages: [{ text: "첫째 말" }, { text: "둘째 말" }] });
    });

    it("thread 를 주면 처음 말 다음에 그 스레드의 사람의 메시지와 에이전트의 답을 시각 차례로 읽는다. 본문에서 연 세션의 첫 메시지는 처음 말과 겹치지 않는다", async () =>
    {
        const feed = await channelFeed({ kind: "project", projectId: ids.project }, config);
        const root = feed?.posts.find((post) => post.text === "@조사 넷째 말");
        const opened = root?.threads[0]?.sessionId ?? "";

        await flushSession(opened);
        await threadSession(root?.id ?? "", cast.copy, [{ said: "@카피 카피도 붙여 줘", result: "카피 세 줄을 썼어요." }]);

        const read = data(await call("project.read", { channel: channels.project, thread: root?.id }, await as(cast.lead)));

        expect(read).toMatchObject({ channel: channels.project, thread: root?.id, total: 3 });
        expect(read.lines).toMatchObject([
            { who: "김지수", role: "root", text: "@조사 넷째 말" },
            { who: "김지수", role: "human", text: "@카피 카피도 붙여 줘" },
            { who: "카피", role: "agent", text: "카피 세 줄을 썼어요." },
        ]);
    });

    it("구성원이 아닌 채널과 그 채널의 스레드는 거절이 아니라 찾지 못했다고 답한다", async () =>
    {
        const missing = { ok: false, message: expect.stringContaining("찾지 못했어요") };
        const feed = await channelFeed({ kind: "project", projectId: ids.project }, config);

        expect(await call("project.read", { channel: channels.sales }, await as(cast.copy))).toEqual(missing);
        expect(await call("project.read", { channel: channels.team }, await as(cast.outsider))).toEqual(missing);
        expect(await call("project.read", { channel: channels.team, thread: feed?.posts[0]?.id }, await as(cast.copy))).toEqual(missing);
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
        await postToChannel({ kind: "team", teamId: ids.salesTeam }, { text: "영업도 Autumn 캠페인" }, config);
        await postToChannel({ kind: "team", teamId: ids.team }, { text: "AUTUMN 카피 회의" }, config);

        const hits = data(await call("project.search", { query: "autumn" }, await as(cast.copy))).hits;
        const rows = Array.isArray(hits) ? hits.map((hit: Readonly<Record<string, unknown>>) => [hit.match, hit.channel, hit.author, hit.text]) : [];

        expect(rows.sort()).toEqual([["message", channels.team, "김지수", "AUTUMN 카피 회의"]]);
        expect(JSON.stringify(hits)).not.toContain("영업도");
    });

    it("스레드 세션의 제목에서 찾은 것은 그 스레드의 뿌리 메시지를 가리킨다", async () =>
    {
        const hits = data(await call("project.search", { query: "카피도 붙여", channel: channels.project }, await as(cast.research))).hits;

        expect(hits).toMatchObject([{ match: "thread", channel: channels.project, author: "카피" }]);
    });
});

describe("스레드 열기(코디네이터)", () =>
{
    it("코디네이터가 호출하면 본문에 코디네이터 이름의 `@구성원 제목` 메시지가 서고, 그 아래 스레드에서 그 구성원의 세션이 위임장을 첫 메시지로 연다", async () =>
    {
        const opened = await call("thread.open", { channel: channels.team, member: "카피", title: "가을 카피 초안", brief: "가을 캠페인 카피를 세 줄로 써 줘" }, await as(cast.lead));
        const feed = await channelFeed({ kind: "team", teamId: ids.team }, config);
        const post = feed?.posts.find((each) => each.id === data(opened).messageId);

        expect(opened).toMatchObject({ ok: true, data: { channel: channels.team, member: "카피" } });
        expect(post).toMatchObject({ text: "@카피 가을 카피 초안", author: { type: "instance", name: "팀장" } });
        expect(post?.threads.map((thread) => [thread.name, thread.sessionId])).toEqual([["카피", data(opened).sessionId]]);
        expect((await config.store.getSession(config.tenantId, String(data(opened).sessionId)))?.header.prompt).toBe("가을 캠페인 카피를 세 줄로 써 줘");
    });

    it("코디네이터가 아닌 구성원 · 맡지 않은 채널 · 없는 구성원 · 자기 자신은 거절하고 고칠 길을 알린다. 거절 글은 「코디네이터」 대신 역할 이름(팀 코디네이터)으로 호출한다", async () =>
    {
        const brief = { title: "일", brief: "해 줘" };

        expect(await call("thread.open", { channel: channels.team, member: "조사", ...brief }, await as(cast.copy))).toEqual({ ok: false, message: "이 채널의 팀 코디네이터만 쓸 수 있는 도구예요." });
        expect(await call("thread.open", { channel: channels.sales, member: "영업팀장", ...brief }, await as(cast.lead))).toEqual({ ok: false, message: expect.stringContaining("찾지 못했어요") });
        expect(await call("thread.open", { channel: channels.team, member: "디자이너", ...brief }, await as(cast.lead))).toEqual({ ok: false, message: expect.stringContaining("팀장 · 카피 · 조사") });
        expect(await call("thread.open", { channel: channels.team, member: "팀장", ...brief }, await as(cast.lead))).toEqual({ ok: false, message: expect.stringContaining("자기에게는") });
    });
});

describe("채널 요약의 도구(걷었다)", () =>
{
    it("채널 요약을 고치던 summary.update 는 없다. 채널의 핵심 메모리(memory/MEMORY.md)는 코디네이터가 메모리 도구로 고친다(2026-11-06)", () =>
    {
        expect([...PROJECT_TOOLS, threadOpen].map((tool) => tool.name)).toEqual(["project.read", "project.search", "thread.open"]);
    });
});
