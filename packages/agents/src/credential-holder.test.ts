import { describe, expect, it } from "vitest";

import { canConnectHolder } from "./credential-holder";
import type { Principal } from "./identity";
import type { Roster } from "./team";

/**
 * 앱의 자격 증명의 주인(2026-11-18). 연결은 사람마다만이다.
 */
const ID = { owner: "u-owner", minji: "u-minji", outsider: "u-outsider" } as const;

const roster: Roster = {
    members: [{ userId: ID.owner, role: "owner" }, { userId: ID.minji, role: "member" }],
    instanceIds: ["카피"],
    teams: [],
    projects: [],
};

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: userId });

describe("누가 줄을 맺는가", () =>
{
    it("연결은 (조직, 사람, 앱 번호)마다 하나이고, 사람의 줄은 그 사람만 맺는다. 다른 사람의 줄은 소유자도 맺지 못한다", () =>
    {
        expect(canConnectHolder(person(ID.minji), "person:u-minji", roster)).toBe(true);
        expect(canConnectHolder(person(ID.owner, "owner"), "person:u-minji", roster)).toBe(false);
    });

    it("조직 전체 · 채널 · 에이전트 계정의 줄은 걷었다. 소유자도 그 줄을 맺지 못한다", () =>
    {
        expect(canConnectHolder(person(ID.owner, "owner"), "org", roster)).toBe(false);
        expect(canConnectHolder(person(ID.minji), "team:secret", roster)).toBe(false);
        expect(canConnectHolder(person(ID.owner, "owner"), "agent:카피", roster)).toBe(false);
    });

    it("두 조직: 그 조직의 사람이 아니면 제 줄이어도 맺지 못한다", () =>
    {
        expect(canConnectHolder(person(ID.outsider), "person:u-outsider", roster)).toBe(false);
    });

    it("사람 없이 실행되는 길은 아무 줄도 맺지 못한다", () =>
    {
        expect(canConnectHolder({ kind: "system", via: "schedule" }, "person:u-minji", roster)).toBe(false);
    });
});
