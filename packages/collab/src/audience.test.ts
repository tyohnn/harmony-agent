import { describe, expect, it } from "vitest";

import { ORG_MEMORY } from "@os-playground/agents";
import { agentReadsChannel, agentReadsSpace, audienceSeesChannel, memoryReadScopes, memoryScopeKey, memoryScopeOfKey, memoryWriteScope, personSeesMemory } from "./audience";
import type { Actor } from "@os-playground/org";
import type { Roster, Team } from "./team";
import type { Audience } from "./visibility";

/**
 * 청중의 범위(12b). 에이전트는 그 대화를 보는 사람이 볼 수 없는 것을 꺼내지 않는다.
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
const dmSeojun: Audience = { kind: "person", userId: ID.seojun };
const nobody: Audience = { kind: "org" };

describe("청중이 함께 볼 수 있는 채널(12b)", () =>
{
    it("채널의 스레드와 코디네이터의 채널 세션에서는 그 채널과 공개 채널만 읽는다. 다른 비공개 채널은 읽지 않는다", () =>
    {
        expect(audienceSeesChannel(inSecret, secret, roster)).toBe(true);
        expect(audienceSeesChannel(inSecret, design, roster)).toBe(true);
        expect(audienceSeesChannel(inSecret, vault, roster)).toBe(false);
        expect(audienceSeesChannel(inMarketing, secret, roster)).toBe(false);
    });

    it("DM 에서는 그 사람이 볼 수 있는 채널만 읽는다", () =>
    {
        expect(audienceSeesChannel(dmMinji, secret, roster)).toBe(true);
        expect(audienceSeesChannel(dmSeojun, secret, roster)).toBe(false);
        expect(audienceSeesChannel(dmSeojun, design, roster)).toBe(true);
    });

    it("사람 없이 도는 세션(일정 · 웹훅 · 앱 이벤트)은 결과가 갈 자리가 없으면 공개 채널만 읽는다", () =>
    {
        expect(audienceSeesChannel(nobody, marketing, roster)).toBe(true);
        expect(audienceSeesChannel(nobody, secret, roster)).toBe(false);
    });

    it("사람이 구성원이 아닌 비공개 채널을 DM 의 에이전트가 읽으려 하면 찾지 못했다고 답한다. 에이전트가 그 채널의 구성원이어도 같다", () =>
    {
        expect(agentReadsChannel(roster, "카피", dmSeojun, secret)).toBe(false);
        expect(agentReadsChannel(roster, "카피", dmMinji, secret)).toBe(true);
    });

    it("청중이 볼 수 있어도 에이전트가 구성원이 아닌 채널은 읽지 않는다", () =>
    {
        expect(agentReadsChannel(roster, "카피", dmSeojun, design)).toBe(false);
        expect(agentReadsChannel(roster, "그림", dmSeojun, design)).toBe(true);
    });
});

describe("청중이 함께 볼 수 있는 드라이브 공간(12b)", () =>
{
    it("공용 공간은 어느 청중에게나 열리고, 팀 · 프로젝트 공간은 그 채널을 따른다", () =>
    {
        expect(agentReadsSpace(roster, "카피", nobody, { kind: "org" })).toBe(true);
        expect(agentReadsSpace(roster, "카피", inMarketing, { kind: "team", teamId: "secret" })).toBe(false);
        expect(agentReadsSpace(roster, "카피", inSecret, { kind: "team", teamId: "secret" })).toBe(true);
        expect(agentReadsSpace(roster, "카피", dmSeojun, { kind: "team", teamId: "marketing" })).toBe(true);
    });
});

describe("기억의 범위(12b)", () =>
{
    it("범위는 조직 공개 · 비공개 채널마다 · DM 의 사람마다이고, 열쇠로 오간다. 범위 없는 지난 기억은 조직 공개다", () =>
    {
        expect(memoryScopeKey({ kind: "org" })).toBe(ORG_MEMORY);
        expect(memoryScopeKey({ kind: "channel", channel: secret })).toBe("team:secret");
        expect(memoryScopeKey({ kind: "person", userId: ID.minji })).toBe(`person:${ID.minji}`);
        expect(memoryScopeOfKey(`person:${ID.minji}`)).toEqual({ kind: "person", userId: ID.minji });
        expect(memoryScopeOfKey("project:p")).toEqual({ kind: "channel", channel: { kind: "project", projectId: "p" } });
        expect(memoryScopeOfKey("틀린 열쇠")).toBeUndefined();
    });

    it("쓰기는 지금 대화의 범위에만 한다. 비공개 채널은 그 채널, 공개 채널과 사람 없는 세션은 조직 공개, DM 은 그 사람이다", () =>
    {
        expect(memoryWriteScope(inSecret, roster)).toEqual({ kind: "channel", channel: secret });
        expect(memoryWriteScope(inMarketing, roster)).toEqual({ kind: "org" });
        expect(memoryWriteScope(nobody, roster)).toEqual({ kind: "org" });
        expect(memoryWriteScope(dmMinji, roster)).toEqual({ kind: "person", userId: ID.minji });
    });

    it("비공개 채널에서 쓴 기억은 공개 채널의 차례에 펼쳐지지 않는다", () =>
    {
        expect(memoryReadScopes(inMarketing, roster).map(memoryScopeKey)).toEqual([ORG_MEMORY]);
        expect(memoryReadScopes(inSecret, roster).map(memoryScopeKey)).toEqual(["team:secret", ORG_MEMORY]);
    });

    it("DM 에는 그 사람의 기억과 조직 공개와 그 사람이 볼 수 있는 비공개 채널의 기억이 펼쳐지고, 다른 사람의 DM 기억은 펼쳐지지 않는다", () =>
    {
        expect(memoryReadScopes(dmMinji, roster).map(memoryScopeKey)).toEqual([`person:${ID.minji}`, ORG_MEMORY, "team:secret"]);
        expect(memoryReadScopes(dmSeojun, roster).map(memoryScopeKey)).toEqual([`person:${ID.seojun}`, ORG_MEMORY]);
    });

    it("사람이 배포의 메모리를 들여다보면 조직 공개 · 자기 DM · 볼 수 있는 비공개 채널의 기억만 보고, 소유자는 모두 본다", () =>
    {
        expect(personSeesMemory(roster, ID.seojun, ORG_MEMORY)).toBe(true);
        expect(personSeesMemory(roster, ID.seojun, "team:secret")).toBe(false);
        expect(personSeesMemory(roster, ID.seojun, `person:${ID.minji}`)).toBe(false);
        expect(personSeesMemory(roster, ID.minji, "team:secret")).toBe(true);
        expect(personSeesMemory(roster, ID.owner, `person:${ID.minji}`)).toBe(true);
    });
});
