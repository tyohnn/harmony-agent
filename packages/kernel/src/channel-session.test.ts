import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, blankEnvironmentDraft, type ChannelScope } from "@os-playground/agents";
import type { Relay, SessionEvent } from "@os-playground/session";

import { listSessions } from "./catalog";
import { channelInfo, type ChannelInfo } from "./channel-context";
import { daySession, daySessions, sendToDay } from "./channel-session";
import { channelFeed } from "./channels";
import type { KernelConfig } from "./config";
import { createEnvironment, defaultEnvironmentOf, setDeploymentEnvironment } from "./environments";
import { createAgent, hire } from "./instances";
import { flushSession, live } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 코디네이터의 채널 세션(10c-4). 채널마다 하루에 하나이고, 그날 안에서는 같은 세션을 잇는다. 재생으로 돌린다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피. 디자인팀: 디자이너(코디네이터 없음).
 */
const REPLIES = [{ prompt: "근거 자료가 필요해요", result: "알겠어요." }];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", designer: "" };
const channels: { marketing?: ChannelInfo; design?: ChannelInfo } = {};

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

const infoOf = (info: ChannelInfo | undefined): ChannelInfo =>
{
    if (info === undefined)
    {
        throw new Error("채널을 세우지 못했다");
    }

    return info;
};

const staffed = async (name: string, members: ReadonlyArray<string>, lead?: string): Promise<ChannelInfo | undefined> =>
{
    const id = (await createTeam(name, config))?.id ?? "";

    for (const member of members)
    {
        await addTeamMember(id, { type: "instance", instanceId: member }, config);
    }

    if (lead !== undefined)
    {
        await setTeamLead(id, lead, config);
    }

    const scope: ChannelScope = { kind: "team", teamId: id };

    return channelInfo(scope, config);
};

const relay = (hops: number): Relay => ({ via: "coordinator.send", from: { instanceId: cast.copy, name: "카피" }, sessionId: "s-copy", threadId: "m1", origin: "s-copy#0", hops });

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-session-", REPLIES);
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.designer = await deploy("디자이너");
    channels.marketing = await staffed("마케팅", [cast.lead, cast.copy], cast.lead);
    channels.design = await staffed("디자인", [cast.designer]);
});

afterAll(() => temp.cleanup());

describe("코디네이터의 채널 세션", () =>
{
    it("그날 채널 세션이 없으면 코디네이터의 배포로 새로 열고, 머리에 채널과 날짜를, 제목에 채널 이름과 날짜를 적는다. 스레드가 아니고, 사람이 보내도 연 사람이 없는 시스템의 세션이다", async () =>
    {
        const info = infoOf(channels.marketing);
        const sent = await sendToDay(info, "2026-11-05", { text: "근거 자료가 필요해요", relay: relay(1) }, config);
        const sessionId = sent.kind === "missing" ? "" : sent.sessionId;
        const record = await config.store.getSession(config.tenantId, sessionId);

        expect(sent.kind).toBe("started");
        expect(config.principal.kind).toBe("person");
        expect(record).toMatchObject({ instanceId: cast.lead, title: "마케팅 · 11월 5일", header: { channel: { key: info.key, day: "2026-11-05" } } });
        expect(record?.threadId).toBeUndefined();
        expect(record?.openedBy).toBeUndefined();
        expect(eventsOf(sessionId)[0]).toEqual({ kind: "user.said", text: "근거 자료가 필요해요", relay: relay(1) });
    });

    it("같은 날 다시 보내면 그 세션을 잇고(도는 중이면 대기열), 꼬리표는 그 말에 그대로 실린다", async () =>
    {
        const info = infoOf(channels.marketing);
        const first = await daySession(info, "2026-11-05", config);
        const again = await sendToDay(info, "2026-11-05", { text: "출처도 붙여 주세요", relay: relay(2) }, config);

        expect(again).toMatchObject({ sessionId: first?.id });
        expect(["sent", "queued"]).toContain(again.kind);
        await vi.waitFor(() => expect(eventsOf(first?.id ?? "").filter((event) => event.kind === "user.said" || event.kind === "user.queued").map((event) => (event.kind === "user.said" || event.kind === "user.queued" ? event.relay?.hops : undefined))).toContain(2));
    });

    it("같은 채널 · 같은 날에 함께 보내도 채널 세션은 하나다", async () =>
    {
        const info = infoOf(channels.marketing);
        const results = await Promise.all([1, 2, 3].map((index) => sendToDay(info, "2026-11-06", { text: `동시 ${index}` }, config)));
        const ids = new Set(results.map((result) => (result.kind === "missing" ? "" : result.sessionId)));

        expect(ids.size).toBe(1);
        expect(results.filter((result) => result.kind === "started")).toHaveLength(1);
    });

    it("날짜가 다르면 새 채널 세션이 서고, 그 채널의 채널 세션들은 날짜가 늦은 것부터 돌려준다. 채널 본문에도 그 차례로 실린다", async () =>
    {
        const info = infoOf(channels.marketing);
        const days = await daySessions(info, config);
        const feed = await channelFeed(info.scope, config);

        expect(days.map((record) => record.header.channel.day)).toEqual(["2026-11-06", "2026-11-05"]);
        expect(feed?.days.map((day) => [day.day, day.sessionId])).toEqual(days.map((record) => [record.header.channel.day, record.id]));
    });

    it("세션 목록의 줄에는 채널 세션의 표시가 실리고, 다른 세션에는 없다", async () =>
    {
        const info = infoOf(channels.marketing);
        const listed = await listSessions(config, { instanceId: cast.lead });

        await Promise.all(listed.map((session) => flushSession(session.id)));

        expect(listed.map((session) => session.channel?.key)).toEqual(listed.map(() => info.key));
        expect((await listSessions(config, { instanceId: cast.copy })).every((session) => session.channel === undefined)).toBe(true);
    });

    it("채널 세션도 배포의 세션이라 코디네이터의 배포가 가리키는 환경을 적고, 가리키는 환경이 없으면 조직의 기본 환경을 적는다", async () =>
    {
        const info = infoOf(channels.marketing);
        const before = await daySession(info, "2026-11-05", config);
        const created = await createEnvironment({ ...blankEnvironmentDraft(), name: "마케팅 환경" }, config);
        const environmentId = created.kind === "saved" ? created.environment.id : "";

        await setDeploymentEnvironment(cast.lead, environmentId, config);

        const sent = await sendToDay(info, "2026-11-07", { text: "근거 자료가 필요해요" }, config);
        const after = await config.store.getSession(config.tenantId, sent.kind === "missing" ? "" : sent.sessionId);

        expect(before?.environmentId).toBe((await defaultEnvironmentOf(config)).id);
        expect(after?.environmentId).toBe(environmentId);
    });

    it("코디네이터가 없는 채널은 보내지 않고 세션을 열지 않는다", async () =>
    {
        const info = infoOf(channels.design);

        expect(await sendToDay(info, "2026-11-05", { text: "근거 자료가 필요해요" }, config)).toEqual({ kind: "missing" });
        expect(await daySessions(info, config)).toEqual([]);
        expect((await channelFeed(info.scope, config))?.days).toEqual([]);
    });
});
