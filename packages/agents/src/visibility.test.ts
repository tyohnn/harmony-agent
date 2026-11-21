import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import type { Actor, ChannelVisibility, Roster } from "./roster";
import { audienceOf, canApprove, canCallAgents, canSeeChannel, canSeeSession, inAudience, isChannelMember } from "./visibility";

/**
 * 조직 안에서 보기(12 · 12b). 채널은 공개와 비공개이고, DM 은 연 사람 것이며, 채널의 스레드는 채널 것이다.
 *
 * 명부: 주환은 소유자, 민지 · 서준은 구성원이다. 마케팅(공개)과 기밀(비공개)은 민지가 만든 프로젝트이고 마케팅에는 고용한 에이전트 카피를 더했다.
 * 캠페인 프로젝트(공개)는 서준이 만들었고 민지와 카피가 참여하며 카피가 코디네이터다. 인수 프로젝트(비공개)는 주환이 만들었고 고용한 에이전트 법무봇이
 * 코디네이터이며 사람은 서준만 초대했다. 팀은 2026-11-20 에 걷었다.
 */
const at = "2026-11-05T00:00:00.000Z";

const ID = {
    owner: "00000000-0000-4000-8000-000000000101",
    minji: "00000000-0000-4000-8000-000000000103",
    seojun: "00000000-0000-4000-8000-000000000104",
} as const;

const user = (userId: string): Actor => ({ type: "user", userId });

/** 민지가 만들고 하모니가 코디네이터인 프로젝트. 더한 이가 구성원이다 */
const made = (id: string, members: ReadonlyArray<Actor>, visibility?: ChannelVisibility): Roster["projects"][number] => ({
    id,
    createdBy: ID.minji,
    coordinator: { type: "instance", instanceId: "하모니" },
    invitees: members.map((member) => ({ ...member, invitedAt: at })),
    ...(visibility === undefined ? {} : { visibility }),
});

const roster: Roster = {
    members: [{ userId: ID.owner, role: "owner" }, { userId: ID.minji, role: "member" }, { userId: ID.seojun, role: "member" }],
    instanceIds: ["카피", "법무봇", "하모니"],
    projects: [
        made("marketing", [user(ID.minji), { type: "instance", instanceId: "카피" }]),
        made("secret", [user(ID.minji)], "private"),
        { id: "campaign", createdBy: ID.seojun, coordinator: { type: "instance", instanceId: "카피" }, invitees: [{ ...user(ID.minji), invitedAt: at }] },
        { id: "merger", createdBy: ID.owner, coordinator: { type: "instance", instanceId: "법무봇" }, invitees: [{ ...user(ID.seojun), invitedAt: at }], visibility: "private" },
    ],
};

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: "사람" });
const owner = person(ID.owner, "owner");
const minji = person(ID.minji);
const seojun = person(ID.seojun);
const system: Principal = { kind: "system", via: "schedule" };

const marketing = { kind: "project", projectId: "marketing" } as const;
const secret = { kind: "project", projectId: "secret" } as const;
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

    it("조직의 소유자는 구성원이 아니어도 비공개 채널을 본다. 드라이브의 소유자 규칙을 12b 는 바꾸지 않았다", () =>
    {
        expect(canSeeChannel(owner, secret, roster)).toBe(true);
        expect(canSeeChannel(owner, merger, roster)).toBe(true);
    });

    it("명부에 없는 채널은 시스템도 보지 못하고, 명부에 있는 채널은 공개 여부와 상관없이 시스템이 본다", () =>
    {
        expect(canSeeChannel(system, secret, roster)).toBe(true);
        expect(canSeeChannel(system, { kind: "project", projectId: "ghost" }, roster)).toBe(false);
        expect(canSeeChannel(owner, { kind: "project", projectId: "ghost" }, roster)).toBe(false);
    });

    it("조직 밖의 사람은 공개 채널도 보지 못한다", () =>
    {
        expect(canSeeChannel(person("00000000-0000-4000-8000-000000000199"), marketing, roster)).toBe(false);
    });

    it("채널의 구성원은 프로젝트에 더한 이와 코디네이터다", () =>
    {
        expect(isChannelMember(roster, campaign, user(ID.minji))).toBe(true);
        expect(isChannelMember(roster, campaign, user(ID.seojun))).toBe(false);
        expect(isChannelMember(roster, merger, user(ID.seojun))).toBe(true);
        expect(isChannelMember(roster, merger, { type: "instance", instanceId: "법무봇" })).toBe(true);
    });
});

describe("에이전트를 멘션하기(12b)", () =>
{
    it("에이전트를 멘션하려면 그 프로젝트를 만든 사람이어야 한다. 공개 채널을 보는 것만으로는 호출하지 못하고, 소유자도 같다", () =>
    {
        expect(canCallAgents(minji, marketing, roster)).toBe(true);
        expect(canCallAgents(seojun, marketing, roster)).toBe(false);
        expect(canCallAgents(owner, secret, roster)).toBe(false);
    });

    it("프로젝트 채널에서 에이전트를 부르는 사람은 만든 사람 하나다. 초대받은 사람은 보기만 한다", () =>
    {
        const campaign = { kind: "project", projectId: "campaign" } as const;
        const merger = { kind: "project", projectId: "merger" } as const;

        expect(canCallAgents(seojun, campaign, roster)).toBe(true);
        expect(canCallAgents(minji, campaign, roster)).toBe(false);
        expect(canCallAgents(owner, merger, roster)).toBe(true);
        expect(canCallAgents(seojun, merger, roster)).toBe(false);
        expect(canCallAgents(owner, campaign, roster)).toBe(false);
    });

});

describe("세션을 보기(12b)", () =>
{
    it("걷은 자리의 세션(기록이 가리키는 채널을 읽지 못한다)은 청중이 아무도 아니라 소유자도 구성원도 보지 못한다(2026-11-20)", () =>
    {
        const walked = { walked: true } as const;

        expect(audienceOf(walked)).toEqual({ kind: "nobody" });

        for (const principal of [person(ID.owner, "owner"), person(ID.minji), person(ID.seojun)])
        {
            expect(canSeeSession(principal, walked, roster)).toBe(false);
        }
    });

    it("남의 DM 은 목록에서 빠지고 상세는 404 다. DM 과 고용한 에이전트 없는 최근 세션은 연 사람 것이다", () =>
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
