import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import type { Actor, Roster, Team } from "./team";
import { audienceOf, canApprove, canCallAgents, canJoinChannel, canSeeChannel, canSeeSession, inAudience, isChannelMember } from "./visibility";

/**
 * 조직 안에서 보기(12 · 12b). 채널은 공개와 비공개이고, DM 은 연 사람 것이며, 채널의 스레드는 채널 것이다.
 *
 * 명부: 주환은 소유자, 민지 · 서준은 구성원이다. 마케팅 팀(공개)에는 민지와 배포된 에이전트 카피가, 기밀 팀(비공개)에는 민지만 있다. 캠페인 프로젝트
 * (공개)는 마케팅 팀이 참여하고 카피가 코디네이터다. 인수 프로젝트(비공개)는 배포된 에이전트 법무봇만 있는 법무 팀이 참여하고 사람은 서준만 초대했다.
 */
const at = "2026-11-05T00:00:00.000Z";

const ID = {
    owner: "00000000-0000-4000-8000-000000000101",
    minji: "00000000-0000-4000-8000-000000000103",
    seojun: "00000000-0000-4000-8000-000000000104",
} as const;

const user = (userId: string): Actor => ({ type: "user", userId });

const team = (id: string, members: ReadonlyArray<Actor>, visibility?: Team["visibility"]): Team => ({
    id,
    tenantId: "t",
    name: id,
    slug: id,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...(visibility === undefined ? {} : { visibility }),
});

const roster: Roster = {
    members: [{ userId: ID.owner, role: "owner" }, { userId: ID.minji, role: "member" }, { userId: ID.seojun, role: "member" }],
    instanceIds: ["카피", "법무봇"],
    teams: [
        team("marketing", [user(ID.minji), { type: "instance", instanceId: "카피" }]),
        team("secret", [user(ID.minji)], "private"),
        team("legal", [{ type: "instance", instanceId: "법무봇" }], "private"),
    ],
    projects: [
        { id: "campaign", teamIds: ["marketing"], originTeamId: "marketing", coordinator: { type: "instance", instanceId: "카피" }, invitees: [] },
        { id: "merger", teamIds: ["legal"], originTeamId: "legal", coordinator: { type: "instance", instanceId: "법무봇" }, invitees: [{ ...user(ID.seojun), invitedAt: at }], visibility: "private" },
    ],
};

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: "사람" });
const owner = person(ID.owner, "owner");
const minji = person(ID.minji);
const seojun = person(ID.seojun);
const system: Principal = { kind: "system", via: "schedule" };

const marketing = { kind: "team", teamId: "marketing" } as const;
const secret = { kind: "team", teamId: "secret" } as const;
const campaign = { kind: "project", projectId: "campaign" } as const;
const merger = { kind: "project", projectId: "merger" } as const;

describe("채널을 보기(12b)", () =>
{
    it("공개 채널은 조직의 사람이 구성원이 아니어도 모두 본다. 칸이 없는 옛 채널은 공개다", () =>
    {
        expect(canSeeChannel(seojun, marketing, roster)).toBe(true);
        expect(canSeeChannel(seojun, campaign, roster)).toBe(true);
    });

    it("비공개 채널은 구성원이 아닌 사람의 목록에서 빠지고 상세는 404 다", () =>
    {
        expect(canSeeChannel(seojun, secret, roster)).toBe(false);
        expect(canSeeChannel(minji, merger, roster)).toBe(false);
        expect(canSeeChannel(minji, secret, roster)).toBe(true);
        expect(canSeeChannel(seojun, merger, roster)).toBe(true);
    });

    it("조직의 소유자는 구성원이 아니어도 비공개 채널을 본다. 다만 주인이 있는 프로젝트(사람을 초대한 프로젝트)는 주인만 본다(2026-11-17)", () =>
    {
        expect(canSeeChannel(owner, secret, roster)).toBe(true);
        expect(canSeeChannel(owner, merger, roster)).toBe(false);
    });

    it("명부에 없는 채널은 시스템도 보지 못하고, 명부에 있는 채널은 공개 여부와 상관없이 시스템이 본다", () =>
    {
        expect(canSeeChannel(system, secret, roster)).toBe(true);
        expect(canSeeChannel(system, { kind: "team", teamId: "ghost" }, roster)).toBe(false);
        expect(canSeeChannel(owner, { kind: "project", projectId: "ghost" }, roster)).toBe(false);
    });

    it("조직 밖의 사람은 공개 채널도 보지 못한다", () =>
    {
        expect(canSeeChannel(person("00000000-0000-4000-8000-000000000199"), marketing, roster)).toBe(false);
    });

    it("채널의 구성원은 팀 채널이면 팀원, 프로젝트 채널이면 참여한 팀의 팀원 · 초대받은 이 · 코디네이터다", () =>
    {
        expect(isChannelMember(roster, campaign, user(ID.minji))).toBe(true);
        expect(isChannelMember(roster, campaign, user(ID.seojun))).toBe(false);
        expect(isChannelMember(roster, merger, user(ID.seojun))).toBe(true);
    });
});

describe("에이전트를 멘션하기와 들어오기(12b)", () =>
{
    it("에이전트를 멘션하려면 그 채널의 구성원이어야 한다. 공개 채널을 보는 것만으로는 호출하지 못하고, 소유자도 같다", () =>
    {
        expect(canCallAgents(minji, marketing, roster)).toBe(true);
        expect(canCallAgents(seojun, marketing, roster)).toBe(false);
        expect(canCallAgents(owner, secret, roster)).toBe(false);
    });

    it("공개 채널에서 구성원이 아닌 사람은 한 번에 들어올 수 있고, 이미 구성원이거나 비공개 채널이면 들어오는 길이 없다", () =>
    {
        expect(canJoinChannel(seojun, marketing, roster)).toBe(true);
        expect(canJoinChannel(minji, marketing, roster)).toBe(false);
        expect(canJoinChannel(seojun, secret, roster)).toBe(false);
        expect(canJoinChannel(owner, secret, roster)).toBe(false);
        expect(canJoinChannel(system, marketing, roster)).toBe(false);
    });
});

describe("세션을 보기(12b)", () =>
{
    it("남의 DM 은 목록에서 빠지고 상세는 404 다. DM 과 배포 없는 최근 세션은 연 사람 것이다", () =>
    {
        expect(canSeeSession(seojun, { openedBy: ID.minji }, roster)).toBe(false);
        expect(canSeeSession(minji, { openedBy: ID.minji }, roster)).toBe(true);
    });

    it("조직의 소유자는 남의 DM 도 본다. 12 의 규칙을 12b 는 바꾸지 않았다", () =>
    {
        expect(canSeeSession(owner, { openedBy: ID.minji }, roster)).toBe(true);
    });

    it("조직에서 빠진 사람이 연 DM 은 남지만 그 사람도 다른 구성원도 보지 못하고, 소유자 규칙은 그대로다(12c)", () =>
    {
        const departed = person("00000000-0000-4000-8000-000000000105");
        const dm = { openedBy: "00000000-0000-4000-8000-000000000105" };

        expect(canSeeSession(departed, dm, roster)).toBe(false);
        expect(canSeeSession(minji, dm, roster)).toBe(false);
        expect(canSeeSession(owner, dm, roster)).toBe(true);
    });

    it("채널의 스레드는 연 사람과 상관없이 그 채널을 볼 수 있는 사람이 모두 본다", () =>
    {
        expect(canSeeSession(seojun, { openedBy: ID.minji, channel: marketing }, roster)).toBe(true);
        expect(canSeeSession(seojun, { openedBy: ID.minji, channel: secret }, roster)).toBe(false);
        expect(canSeeSession(minji, { openedBy: ID.seojun, channel: merger }, roster)).toBe(false);
    });

    it("코디네이터의 채널 세션은 연 사람이 없어도 그 채널을 따른다", () =>
    {
        expect(canSeeSession(seojun, { channel: secret }, roster)).toBe(false);
        expect(canSeeSession(minji, { channel: secret }, roster)).toBe(true);
    });

    it("사람 없이 열렸고 채널에도 서지 않은 세션은 조직의 누구나 본다", () =>
    {
        expect(canSeeSession(seojun, {}, roster)).toBe(true);
        expect(audienceOf({})).toEqual({ kind: "org" });
    });

    it("시스템은 그 조직의 세션을 모두 본다", () =>
    {
        expect(canSeeSession(system, { openedBy: ID.minji }, roster)).toBe(true);
        expect(inAudience(system, { kind: "channel", channel: secret }, roster)).toBe(true);
    });
});

describe("승인할 수 있는 사람(12b)", () =>
{
    it("턴을 시작하지 않은 사람의 승인은 거절한다. 소유자도 같다", () =>
    {
        expect(canApprove(seojun, ID.minji)).toBe(false);
        expect(canApprove(owner, ID.minji)).toBe(false);
        expect(canApprove(minji, ID.minji)).toBe(true);
    });

    it("사람 없이 시작한 턴(에이전트가 전한 말 · 일정 · 웹훅)은 그 세션을 볼 수 있는 사람이 답한다", () =>
    {
        expect(canApprove(seojun, undefined)).toBe(true);
    });
});

describe("프로젝트의 주인(2026-11-17)", () =>
{
    // ⚠ 대화의 주체는 사람 한 명이다. 프로젝트를 연 사람(사람으로 초대받은 첫 이)이 주인이고 그 사람만 본다
    const owned: Roster = {
        ...roster,
        projects: [
            ...roster.projects,
            { id: "fall", teamIds: ["marketing"], originTeamId: "marketing", coordinator: { type: "instance", instanceId: "하모니" }, invitees: [{ ...user(ID.minji), invitedAt: at }], visibility: "public" },
        ],
        instanceIds: [...roster.instanceIds, "하모니"],
    };
    const fall = { kind: "project", projectId: "fall" } as const;
    const thread = { channel: fall, openedBy: ID.minji };

    it("프로젝트의 세션은 그 프로젝트를 연 사람 한 명만 본다. 같은 조직의 다른 사람과 조직의 소유자에게도 보이지 않는다", () =>
    {
        expect(canSeeSession(minji, thread, owned)).toBe(true);
        expect(canSeeSession(seojun, thread, owned)).toBe(false);
        expect(canSeeSession(owner, thread, owned)).toBe(false);
        expect(canSeeChannel(seojun, fall, owned)).toBe(false);
        expect(canSeeChannel(owner, fall, owned)).toBe(false);
    });

    it("주인이 있는 프로젝트는 참여한 팀의 사람을 구성원으로 들이지 않고, 에이전트 팀원과 코디네이터는 그대로 구성원이다", () =>
    {
        const withMinjiTeam: Roster = { ...owned, projects: owned.projects.map((project) => (project.id === "fall" ? { ...project, invitees: [{ ...user(ID.seojun), invitedAt: at }] } : project)) };

        expect(isChannelMember(withMinjiTeam, fall, user(ID.minji))).toBe(false);
        expect(isChannelMember(withMinjiTeam, fall, user(ID.seojun))).toBe(true);
        expect(isChannelMember(owned, fall, { type: "instance", instanceId: "카피" })).toBe(true);
        expect(isChannelMember(owned, fall, { type: "instance", instanceId: "하모니" })).toBe(true);
    });

    it("승인은 프로젝트의 주인이 답한다. 사람 없이 시작한 턴(일정 · 웹훅 · 에이전트가 전한 말)도 그 세션을 보는 주인만 답한다", () =>
    {
        const answers = (principal: Principal): boolean => canSeeSession(principal, thread, owned) && canApprove(principal, undefined);

        expect(answers(minji)).toBe(true);
        expect(answers(seojun)).toBe(false);
        expect(answers(owner)).toBe(false);
    });
});
