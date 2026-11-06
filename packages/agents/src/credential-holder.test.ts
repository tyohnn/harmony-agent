import { describe, expect, it } from "vitest";

import { audiencePeople, canConnectHolder, canRegisterAgent, channelHolderOf, credentialHolderOf } from "./credential-holder";
import type { Principal } from "./identity";
import type { Actor, Roster, Team } from "./team";

/**
 * 앱의 자격 증명의 주인. 자격 증명은 대화가 열린 자리(청중)의 것이다.
 *
 * 명부: 민지와 서준은 마케팅 팀(공개)의 팀원이고, 민지만 기밀 팀(비공개)의 팀원이다. 배포 카피는 두 팀의 팀원이다.
 */
const at = "2026-11-05T00:00:00.000Z";

const ID = { owner: "u-owner", minji: "u-minji", seojun: "u-seojun" } as const;

const user = (userId: string): Actor => ({ type: "user", userId });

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
    instanceIds: ["카피"],
    teams: [
        team("marketing", [user(ID.minji), user(ID.seojun), { type: "instance", instanceId: "카피" }]),
        team("secret", [user(ID.minji), { type: "instance", instanceId: "카피" }], "private"),
    ],
    projects: [],
};

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: userId });

describe("자격 증명의 주인", () =>
{
    it("DM 의 차례는 그 사람의 줄, 비공개 채널의 차례는 그 채널의 줄, 공개 채널과 사람 없는 차례는 조직 공개 줄을 쓴다", () =>
    {
        expect(credentialHolderOf({ kind: "person", userId: ID.minji }, roster)).toBe("person:u-minji");
        expect(credentialHolderOf({ kind: "channel", channel: { kind: "team", teamId: "secret" } }, roster)).toBe("team:secret");
        expect(credentialHolderOf({ kind: "channel", channel: { kind: "team", teamId: "marketing" } }, roster)).toBe("org");
        expect(credentialHolderOf({ kind: "org" }, roster)).toBe("org");
    });

    it("채널 설정이 맺는 줄은 비공개 채널이면 그 채널이고 공개 채널이면 조직 공개이며, 명부에 없는 채널이면 없다", () =>
    {
        expect(channelHolderOf({ kind: "team", teamId: "secret" }, roster)).toBe("team:secret");
        expect(channelHolderOf({ kind: "team", teamId: "marketing" }, roster)).toBe("org");
        expect(channelHolderOf({ kind: "team", teamId: "gone" }, roster)).toBeUndefined();
    });
});

describe("누가 줄을 맺는가", () =>
{
    it("사람의 줄은 그 사람만 맺고, 다른 사람의 줄은 소유자도 맺지 못한다", () =>
    {
        expect(canConnectHolder(person(ID.minji), "person:u-minji", roster)).toBe(true);
        expect(canConnectHolder(person(ID.seojun), "person:u-minji", roster)).toBe(false);
        expect(canConnectHolder(person(ID.owner, "owner"), "person:u-minji", roster)).toBe(false);
    });

    it("조직 공개 줄은 조직 소유자만 맺는다", () =>
    {
        expect(canConnectHolder(person(ID.owner, "owner"), "org", roster)).toBe(true);
        expect(canConnectHolder(person(ID.minji), "org", roster)).toBe(false);
    });

    it("채널의 줄은 비공개 채널의 사람 구성원만 맺고, 공개 채널의 줄은 쓰이지 않으므로 아무도 맺지 못한다", () =>
    {
        expect(canConnectHolder(person(ID.minji), "team:secret", roster)).toBe(true);
        expect(canConnectHolder(person(ID.seojun), "team:secret", roster)).toBe(false);
        expect(canConnectHolder(person(ID.owner, "owner"), "team:secret", roster)).toBe(false);
        expect(canConnectHolder(person(ID.minji), "team:marketing", roster)).toBe(false);
    });

    it("사람 없이 도는 길은 아무 줄도 맺지 못한다", () =>
    {
        expect(canConnectHolder({ kind: "system", via: "schedule" }, "org", roster)).toBe(false);
    });
});

describe("누가 배포를 앱에 에이전트로 등록하는가", () =>
{
    it("조직 소유자만 배포를 앱에 등록하고 거두며, 구성원과 사람 없이 도는 길은 하지 못한다", () =>
    {
        expect(canRegisterAgent(person(ID.owner, "owner"), roster)).toBe(true);
        expect(canRegisterAgent(person(ID.minji), roster)).toBe(false);
        expect(canRegisterAgent({ kind: "system", via: "channel" }, roster)).toBe(false);
    });

    it("에이전트 계정의 줄은 연결 흐름으로 맺지 못한다. 소유자도 마찬가지다", () =>
    {
        expect(canConnectHolder(person(ID.owner, "owner"), "agent:카피", roster)).toBe(false);
        expect(canConnectHolder(person(ID.minji), "agent:카피", roster)).toBe(false);
    });
});

describe("청중을 이루는 사람", () =>
{
    it("비공개 채널은 그 채널의 사람 구성원이고, 소유자라도 구성원이 아니면 넣지 않는다", () =>
    {
        expect(audiencePeople({ kind: "channel", channel: { kind: "team", teamId: "secret" } }, roster)).toEqual([ID.minji]);
    });

    it("공개 채널과 사람 없는 차례는 조직의 사람 모두이고, DM 은 그 사람이다", () =>
    {
        expect(audiencePeople({ kind: "channel", channel: { kind: "team", teamId: "marketing" } }, roster)).toEqual([ID.owner, ID.minji, ID.seojun]);
        expect(audiencePeople({ kind: "org" }, roster)).toEqual([ID.owner, ID.minji, ID.seojun]);
        expect(audiencePeople({ kind: "person", userId: ID.seojun }, roster)).toEqual([ID.seojun]);
    });
});
