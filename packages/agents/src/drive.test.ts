import { Option, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { bodyMediaType, bodySize, canRead, canWrite, DRIVE_FILE_LIMIT, fitsDrive, readableSpaces, sameBody, SpaceScope as SpaceScopeSchema, validDrivePath, type DriveBody, type Roster, type SpaceScope } from "./drive";
import type { Actor, AgentActor } from "./roster";
import { canSeeChannel } from "./visibility";

/**
 * 드라이브 공간의 읽기 · 쓰기 판정. 조직 드라이브 하나가 공용 공간 · 프로젝트 공간 · 에이전트 공간으로 나뉜다(팀 공간은 2026-11-20 에 걷었다).
 *
 * ⚠ 이 판정이 드라이브의 문 하나다. 서버의 드라이브 API 와 샌드박스에 붙일 공간을 선택하는 일이 모두 여기를 지난다.
 */
const at = "2026-11-05T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

/**
 * 명부: 주환은 소유자, 민지 · 서준 · 하린은 구성원이다. 캠페인(공개)은 민지가 만들었고 카피 · 그림 · 조사를 더했다. 리서치(공개)는 하린이 만들었고 조사를 더했다.
 * 인수(비공개)는 다른 사람이 만들었고 법무봇이 코디네이터이며 사람은 하린만 초대했다. 코디네이터는 하모니다.
 */
const roster: Roster = {
    members: [
        { userId: "주환", role: "owner" },
        { userId: "민지", role: "member" },
        { userId: "서준", role: "member" },
        { userId: "하린", role: "member" },
    ],
    instanceIds: ["카피", "그림", "조사", "법무봇", "하모니"],
    projects: [
        { id: "campaign", createdBy: "민지", coordinator: agent("하모니"), invitees: [agent("카피"), agent("그림"), agent("조사")].map((each) => ({ ...each, invitedAt: at })) },
        { id: "research", createdBy: "하린", coordinator: agent("하모니"), invitees: [{ ...agent("조사"), invitedAt: at }] },
        { id: "merger", createdBy: "u-maker", coordinator: agent("법무봇"), invitees: [{ ...user("하린"), invitedAt: at }], visibility: "private" },
    ],
};

const org: SpaceScope = { kind: "org" };
const campaignSpace: SpaceScope = { kind: "project", projectId: "campaign" };
const researchSpace: SpaceScope = { kind: "project", projectId: "research" };
const mergerSpace: SpaceScope = { kind: "project", projectId: "merger" };

describe("드라이브 공간의 판정", () =>
{
    it("조직 밖의 사람과 다른 조직의 에이전트는 어느 공간도 읽거나 쓰지 못한다. 프로젝트의 초대에 남아 있어도 같다", () =>
    {
        const stale: Roster = { ...roster, members: roster.members.filter((member) => member.userId !== "민지"), instanceIds: roster.instanceIds.filter((id) => id !== "카피") };

        for (const space of [org, campaignSpace])
        {
            expect(canRead(stale, user("민지"), space)).toBe(false);
            expect(canRead(stale, agent("카피"), space)).toBe(false);
            expect(canWrite(stale, user("민지"), space)).toBe(false);
            expect(canRead(roster, user("남"), space)).toBe(false);
        }
    });

    it("조직의 소유자는 구성원이 아니어도 모든 공간을 읽고, 남이 만든 프로젝트의 공간 밖에는 모두 쓴다. 조직의 데이터를 책임지는 사람이다", () =>
    {
        for (const space of [org, campaignSpace, researchSpace, mergerSpace])
        {
            expect(canRead(roster, user("주환"), space)).toBe(true);
        }

        expect(canWrite(roster, user("주환"), org)).toBe(true);
        expect(canWrite(roster, user("주환"), campaignSpace)).toBe(false);
    });

    it("공용 공간은 조직의 사람과 에이전트가 모두 읽고, 쓰는 것은 사람뿐이다. 모든 에이전트가 읽는 자리라 하나가 쓰면 모두에게 번진다", () =>
    {
        expect(canRead(roster, user("하린"), org)).toBe(true);
        expect(canRead(roster, agent("조사"), org)).toBe(true);
        expect(canWrite(roster, user("하린"), org)).toBe(true);
        expect(canWrite(roster, agent("카피"), org)).toBe(false);
    });

    it("드라이브의 공간은 프로젝트와 에이전트 둘이다. 걷은 팀 공간은 공간의 모양으로 읽히지 않는다", () =>
    {
        const decode = (value: unknown): SpaceScope | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(SpaceScopeSchema)(value));

        expect(decode({ kind: "project", projectId: "campaign" })).toEqual(campaignSpace);
        expect(decode({ kind: "agent", instanceId: "카피" })).toEqual({ kind: "agent", instanceId: "카피" });
        expect(decode({ kind: "team", teamId: "marketing" })).toBeUndefined();
    });

    it("에이전트는 그 프로젝트에 더해졌을 때만 프로젝트 공간을 읽는다. 다른 프로젝트에 더해진 에이전트는 읽지 못한다", () =>
    {
        expect(canRead(roster, agent("카피"), campaignSpace)).toBe(true);
        expect(canRead(roster, agent("법무봇"), campaignSpace)).toBe(false);
        expect(canRead(roster, agent("카피"), researchSpace)).toBe(false);
    });

    it("프로젝트에 더한 에이전트와 코디네이터는 그 프로젝트 공간에 쓴다. 다른 프로젝트의 공간에는 쓰지 못한다", () =>
    {
        expect(canWrite(roster, agent("카피"), campaignSpace)).toBe(true);
        expect(canWrite(roster, agent("그림"), campaignSpace)).toBe(true);
        expect(canWrite(roster, agent("하모니"), campaignSpace)).toBe(true);
        expect(canWrite(roster, agent("카피"), researchSpace)).toBe(false);
    });

    it("프로젝트 공간에는 만든 사람만 쓰고 다른 조직원은 읽기만 한다. 소유자 · 초대받은 사람도 같다", () =>
    {
        expect(canWrite(roster, user("민지"), campaignSpace)).toBe(true);

        for (const person of [user("주환"), user("서준"), user("하린")])
        {
            expect(canRead(roster, person, campaignSpace)).toBe(true);
            expect(canWrite(roster, person, campaignSpace)).toBe(false);
        }

        // 비공개 프로젝트에 초대받은 사람도 읽기만 한다
        expect(canRead(roster, user("하린"), mergerSpace)).toBe(true);
        expect(canWrite(roster, user("하린"), mergerSpace)).toBe(false);
    });

    it("코디네이터는 더하지 않아도 프로젝트 공간을 읽고 쓰지만, 다른 프로젝트는 읽지 못한다", () =>
    {
        expect(canWrite(roster, agent("법무봇"), mergerSpace)).toBe(true);
        expect(canRead(roster, agent("조사"), mergerSpace)).toBe(false);
    });

    it("비공개 프로젝트의 공간은 소유자와 더한 이만 읽는다", () =>
    {
        expect(canRead(roster, user("하린"), mergerSpace)).toBe(true);
        expect(canRead(roster, user("민지"), mergerSpace)).toBe(false);
    });

    it("없는 프로젝트의 공간은 소유자도 읽거나 쓰지 못한다. 없는 공간에 쓰면 아무도 찾지 못하는 파일이 남는다", () =>
    {
        expect(canRead(roster, agent("카피"), { kind: "project", projectId: "ghost" })).toBe(false);
        expect(canRead(roster, user("주환"), { kind: "project", projectId: "ghost" })).toBe(false);
        expect(canWrite(roster, user("주환"), { kind: "project", projectId: "ghost" })).toBe(false);
    });
});

describe("채널의 공개 여부와 공간(12b)", () =>
{
    const closed: Roster = {
        ...roster,
        projects: roster.projects.map((each) => (each.id === "research" || each.id === "campaign" ? { ...each, visibility: "private" as const } : each)),
    };

    it("공개 채널의 공간은 조직의 사람이 구성원이 아니어도 모두 읽고, 쓰는 것은 만든 사람이다", () =>
    {
        expect(canRead(roster, user("서준"), researchSpace)).toBe(true);
        expect(canWrite(roster, user("서준"), researchSpace)).toBe(false);
        expect(canWrite(roster, user("하린"), researchSpace)).toBe(true);
    });

    it("비공개 채널의 공간은 그 채널의 구성원만 읽는다. 채널을 볼 수 있는 사람과 그 공간을 읽을 수 있는 사람은 같다", () =>
    {
        expect(canRead(closed, user("민지"), researchSpace)).toBe(false);
        expect(canRead(closed, user("하린"), campaignSpace)).toBe(false);

        for (const name of ["주환", "민지", "서준", "하린"])
        {
            const person = { kind: "person", userId: name, role: name === "주환" ? "owner" : "member", name } as const;

            expect(canSeeChannel(person, { kind: "project", projectId: "research" }, closed)).toBe(canRead(closed, user(name), researchSpace));
            expect(canSeeChannel(person, { kind: "project", projectId: "campaign" }, closed)).toBe(canRead(closed, user(name), campaignSpace));
        }
    });

    it("에이전트는 공개 여부와 상관없이 구성원인 채널의 공간만 읽는다", () =>
    {
        expect(canRead(roster, agent("그림"), researchSpace)).toBe(false);
        expect(canRead(closed, agent("조사"), researchSpace)).toBe(true);
    });
});

describe("읽을 수 있는 공간", () =>
{
    it("공용 · 프로젝트 차례로 읽을 수 있는 공간만 싣고, 공간마다 쓸 수 있는지를 함께 답한다", () =>
    {
        expect(readableSpaces(roster, agent("카피"))).toEqual([
            { scope: org, writable: false },
            { scope: campaignSpace, writable: true },
        ]);
        expect(readableSpaces(roster, agent("조사")).map((space) => space.writable)).toEqual([false, true, true]);
    });

    it("더해지지 않은 프로젝트는 싣지 않고, 조직 밖의 이에게는 빈 목록이다", () =>
    {
        expect(readableSpaces(roster, agent("조사")).map((space) => space.scope)).toEqual([org, campaignSpace, researchSpace]);
        expect(readableSpaces(roster, agent("남"))).toEqual([]);
    });
});

describe("드라이브 파일", () =>
{
    it("경로는 공간 안의 상대 경로이고 .. 로 나가지 못한다", () =>
    {
        expect(validDrivePath("briefs/2026-11 캠페인.md")).toBe(true);
        expect(validDrivePath("../marketing/guide.md")).toBe(false);
        expect(validDrivePath("/etc/passwd")).toBe(false);
        expect(validDrivePath("a//b.md")).toBe(false);
    });

    it("파일 하나는 4MB 까지다. 바이트는 바이트 저장소에 두고, 창의 서버 함수가 받는 본문(4.5MB) 안에 든다", () =>
    {
        expect(fitsDrive("가".repeat(Math.floor(DRIVE_FILE_LIMIT / 3)))).toBe(true);
        expect(fitsDrive("가".repeat(Math.floor(DRIVE_FILE_LIMIT / 3) + 1))).toBe(false);
    });
});

describe("버전의 몸", () =>
{
    const stored = (sha256: string, mediaType: string = "text/markdown"): DriveBody => ({ kind: "stored", blob: { key: "k", size: 3, sha256, mediaType } });

    it("옮긴 몸은 바이트의 자리에서, 옮기기 전의 몸은 글에서 크기와 형식을 읽는다", () =>
    {
        expect(bodySize(stored("a"))).toBe(3);
        expect(bodySize({ kind: "inline", text: "가" })).toBe(3);
        expect(bodyMediaType(stored("a", "image/png"), "a.md")).toBe("image/png");
        expect(bodyMediaType({ kind: "inline", text: "가" }, "a.csv")).toBe("text/csv");
    });

    it("같은 몸은 해시와 형식이 같은 것이고, 키가 달라도 같다. 옮긴 몸과 옮기기 전의 몸은 같다고 하지 않는다", () =>
    {
        expect(sameBody(stored("a"), { kind: "stored", blob: { key: "다른 키", size: 3, sha256: "a", mediaType: "text/markdown" } })).toBe(true);
        expect(sameBody(stored("a"), stored("a", "text/plain"))).toBe(false);
        expect(sameBody(stored("a"), { kind: "inline", text: "a" })).toBe(false);
        expect(sameBody({ kind: "inline", text: "a" }, { kind: "inline", text: "a" })).toBe(true);
    });
});
