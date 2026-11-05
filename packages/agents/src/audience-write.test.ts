import { describe, expect, it } from "vitest";

import { memoryWriteScope } from "./audience";
import { agentWritesChannel, agentWritesSpace, audienceCoversChannel, audienceCoversMemory, audienceCoversSpace } from "./audience-write";
import type { Actor, Roster, Team } from "./team";
import type { Audience } from "./visibility";

/**
 * 쓰는 자리(12b 의 쓰기 쪽). 에이전트는 지금 대화의 청중보다 넓은 자리에 쓰지 않는다. 그 자리를 보는 사람이 모두 지금 대화를 볼 수 있어야 쓴다.
 *
 * 명부: 민지는 기밀 팀(비공개)과 마케팅 팀(공개)의 팀원이고, 서준은 마케팅 팀의 팀원이다. 배포 카피는 두 팀의 팀원이고, 배포 그림은 디자인 팀
 * (공개)의 팀원이다.
 */
const at = "2026-11-05T00:00:00.000Z";

const ID = { owner: "u-owner", minji: "u-minji", seojun: "u-seojun" } as const;

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const team = (id: string, members: ReadonlyArray<Actor>, visibility?: Team["visibility"]): Team => ({
    id,
    tenantId: "t",
    name: id,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...(visibility === undefined ? {} : { visibility }),
});

const roster: Roster = {
    members: [{ userId: ID.owner, role: "owner" }, { userId: ID.minji, role: "member" }, { userId: ID.seojun, role: "member" }],
    instanceIds: ["카피", "그림"],
    teams: [
        team("marketing", [user(ID.minji), user(ID.seojun), agent("카피")]),
        team("secret", [user(ID.minji), agent("카피")], "private"),
        team("design", [agent("그림")]),
        team("vault", [agent("카피")], "private"),
    ],
    projects: [],
};

const marketing = { kind: "team", teamId: "marketing" } as const;
const secret = { kind: "team", teamId: "secret" } as const;
const design = { kind: "team", teamId: "design" } as const;
const vault = { kind: "team", teamId: "vault" } as const;

const inSecret: Audience = { kind: "channel", channel: secret };
const inMarketing: Audience = { kind: "channel", channel: marketing };
const dmMinji: Audience = { kind: "person", userId: ID.minji };
const nobody: Audience = { kind: "org" };

const project = (id: string, visibility: "public" | "private"): Roster["projects"][number] => ({ id, teamIds: [], invitees: [], visibility });

describe("쓰는 채널은 지금 청중보다 넓지 않다", () =>
{
    it("비공개 채널의 대화는 그 채널에만 쓴다. 공개 채널과 다른 비공개 채널에는 쓰지 않는다", () =>
    {
        expect(audienceCoversChannel(inSecret, secret, roster)).toBe(true);
        expect(audienceCoversChannel(inSecret, marketing, roster)).toBe(false);
        expect(audienceCoversChannel(inSecret, vault, roster)).toBe(false);
    });

    it("공개 채널의 대화와 사람 없이 도는 세션은 조직의 누구나 보는 자리라 어느 채널에든 쓴다", () =>
    {
        expect(audienceCoversChannel(inMarketing, secret, roster)).toBe(true);
        expect(audienceCoversChannel(inMarketing, design, roster)).toBe(true);
        expect(audienceCoversChannel(nobody, vault, roster)).toBe(true);
    });

    it("DM 은 그 사람만 보는 대화라 어느 채널에도 쓰지 않는다. 그 사람이 구성원인 채널이어도 같다", () =>
    {
        expect(audienceCoversChannel(dmMinji, marketing, roster)).toBe(false);
        expect(audienceCoversChannel(dmMinji, secret, roster)).toBe(false);
    });

    it("없는 채널에는 쓰지 않는다", () =>
    {
        expect(audienceCoversChannel(inMarketing, { kind: "team", teamId: "gone" }, roster)).toBe(false);
    });

    it("에이전트는 청중이 넓어도 자기가 구성원인 채널에만 쓴다", () =>
    {
        expect(agentWritesChannel(roster, "카피", inMarketing, design)).toBe(false);
        expect(agentWritesChannel(roster, "그림", inMarketing, design)).toBe(true);
        expect(agentWritesChannel(roster, "카피", inSecret, marketing)).toBe(false);
        expect(agentWritesChannel(roster, "카피", inSecret, secret)).toBe(true);
    });
});

describe("쓰는 드라이브 공간은 지금 청중보다 넓지 않다", () =>
{
    it("공용 공간은 조직의 누구나 보는 자리라 비공개 채널과 DM 의 대화는 쓰지 않고, 공개 채널의 대화와 사람 없는 세션은 쓴다", () =>
    {
        expect(audienceCoversSpace(inSecret, { kind: "org" }, roster)).toBe(false);
        expect(audienceCoversSpace(dmMinji, { kind: "org" }, roster)).toBe(false);
        expect(audienceCoversSpace(inMarketing, { kind: "org" }, roster)).toBe(true);
        expect(audienceCoversSpace(nobody, { kind: "org" }, roster)).toBe(true);
    });

    it("팀 · 프로젝트 공간은 그 채널을 따른다. 비공개 채널의 대화는 공개 채널의 공간에 쓰지 않고 제 채널의 공간에는 쓴다", () =>
    {
        const withProjects: Roster = { ...roster, projects: [project("open", "public"), project("closed", "private")] };
        const inClosed: Audience = { kind: "channel", channel: { kind: "project", projectId: "closed" } };

        expect(audienceCoversSpace(inSecret, { kind: "team", teamId: "marketing" }, roster)).toBe(false);
        expect(audienceCoversSpace(inSecret, { kind: "team", teamId: "secret" }, roster)).toBe(true);
        expect(audienceCoversSpace(inClosed, { kind: "project", projectId: "open" }, withProjects)).toBe(false);
        expect(audienceCoversSpace(inClosed, { kind: "project", projectId: "closed" }, withProjects)).toBe(true);
    });

    it("에이전트는 청중이 넓어도 쓸 수 있는 공간에만 쓴다", () =>
    {
        expect(agentWritesSpace(roster, "그림", inMarketing, { kind: "team", teamId: "marketing" })).toBe(false);
        expect(agentWritesSpace(roster, "카피", inMarketing, { kind: "team", teamId: "marketing" })).toBe(true);
        expect(agentWritesSpace(roster, "카피", inSecret, { kind: "org" })).toBe(false);
    });
});

describe("쓰는 기억은 지금 청중보다 넓지 않다", () =>
{
    it("비공개 채널과 DM 의 대화는 조직 공개 기억에 쓰지 않고, 다른 비공개 채널 · 다른 사람의 기억에도 쓰지 않는다", () =>
    {
        expect(audienceCoversMemory(inSecret, { kind: "org" }, roster)).toBe(false);
        expect(audienceCoversMemory(inSecret, { kind: "channel", channel: vault }, roster)).toBe(false);
        expect(audienceCoversMemory(dmMinji, { kind: "org" }, roster)).toBe(false);
        expect(audienceCoversMemory(dmMinji, { kind: "channel", channel: secret }, roster)).toBe(false);
        expect(audienceCoversMemory(dmMinji, { kind: "person", userId: ID.seojun }, roster)).toBe(false);
    });

    it("지금 대화의 기억을 적는 범위는 어느 청중에서나 그 청중 안이다", () =>
    {
        for (const audience of [inSecret, inMarketing, dmMinji, nobody])
        {
            expect(audienceCoversMemory(audience, memoryWriteScope(audience, roster), roster)).toBe(true);
        }
    });
});
