import { describe, expect, it } from "vitest";

import { agentReadsChannel, agentReadsSpace, audienceSeesChannel } from "./audience";
import type { Actor, ChannelVisibility, Roster } from "./roster";
import type { Audience } from "./visibility";

/**
 * 청중의 범위(12b). 에이전트는 그 대화를 보는 사람이 볼 수 없는 것을 꺼내지 않는다.
 *
 * 명부: 민지는 기밀 팀(비공개)과 마케팅 팀(공개)의 팀원이고, 서준은 마케팅 팀의 팀원이다. 고용한 에이전트 카피는 두 팀의 팀원이고, 고용한 에이전트 그림은 디자인 팀
 * (공개)의 팀원이다.
 */
const at = "2026-11-05T00:00:00.000Z";

const ID = { owner: "u-owner", minji: "u-minji", seojun: "u-seojun" } as const;

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

/** 팀을 걷어(2026-11-20) 구성원이 있는 채널은 프로젝트다. 더한 이가 구성원이고, 사람이 있으면 첫 사람이 만든 사람이다 */
const team = (id: string, members: ReadonlyArray<Actor>, visibility?: ChannelVisibility): Roster["projects"][number] => ({
    id,
    createdBy: members.flatMap((member) => (member.type === "user" ? [member.userId] : []))[0] ?? "nobody",
    coordinator: { type: "instance", instanceId: "harmony" },
    invitees: members.map((member) => ({ ...member, invitedAt: at })),
    ...(visibility === undefined ? {} : { visibility }),
});

const roster: Roster = {
    members: [{ userId: ID.owner, role: "owner" }, { userId: ID.minji, role: "member" }, { userId: ID.seojun, role: "member" }],
    instanceIds: ["카피", "그림"],
    projects: [
        team("marketing", [user(ID.minji), user(ID.seojun), agent("카피")]),
        team("secret", [user(ID.minji), agent("카피")], "private"),
        team("design", [agent("그림")]),
        team("vault", [agent("카피")], "private"),
    ],
};

const marketing = { kind: "project", projectId: "marketing" } as const;
const secret = { kind: "project", projectId: "secret" } as const;
const design = { kind: "project", projectId: "design" } as const;
const vault = { kind: "project", projectId: "vault" } as const;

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

    it("사람 없이 실행되는 세션(일정 · 웹훅 · 앱 이벤트)은 결과가 갈 자리가 없으면 공개 채널만 읽는다", () =>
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
        expect(agentReadsSpace(roster, "카피", inMarketing, { kind: "project", projectId: "secret" })).toBe(false);
        expect(agentReadsSpace(roster, "카피", inSecret, { kind: "project", projectId: "secret" })).toBe(true);
        expect(agentReadsSpace(roster, "카피", dmSeojun, { kind: "project", projectId: "marketing" })).toBe(true);
    });
});
