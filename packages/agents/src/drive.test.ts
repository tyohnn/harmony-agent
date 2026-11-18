import { describe, expect, it } from "vitest";

import { bodyMediaType, bodySize, canRead, canWrite, DRIVE_FILE_LIMIT, fitsDrive, readableSpaces, sameBody, validDrivePath, type DriveBody, type Roster, type SpaceScope } from "./drive";
import type { Actor, AgentActor, Team } from "./team";
import { canSeeChannel } from "./visibility";

/**
 * 드라이브 공간의 읽기 · 쓰기 판정. 조직 드라이브 하나가 공용 공간 · 팀 공간 · 프로젝트 공간으로 나뉜다.
 *
 * ⚠ 이 판정이 드라이브의 문 하나다. 서버의 드라이브 API 와 샌드박스에 붙일 공간을 선택하는 일이 모두 여기를 지난다.
 */
const at = "2026-11-05T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

const team = (id: string, members: ReadonlyArray<Actor>, leadInstanceId?: string): Team => ({
    id,
    tenantId: "t",
    name: id,
    slug: id,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...(leadInstanceId === undefined ? {} : { leadInstanceId }),
});

const roster: Roster = {
    members: [
        { userId: "주환", role: "owner" },
        { userId: "민지", role: "member" },
        { userId: "서준", role: "member" },
        { userId: "하린", role: "member" },
    ],
    instanceIds: ["카피", "마케팅팀장", "그림", "디자인팀장", "조사", "법무봇"],
    teams: [
        team("marketing", [user("민지"), agent("카피"), agent("마케팅팀장")], "마케팅팀장"),
        team("design", [user("서준"), agent("그림"), agent("디자인팀장")], "디자인팀장"),
        team("research", [user("하린"), agent("조사")]),
        team("legal", [agent("법무봇")], "법무봇"),
    ],
    projects: [
        { id: "campaign", createdBy: "민지", teamIds: ["marketing", "design"], originTeamId: "marketing", coordinator: agent("마케팅팀장"), invitees: [{ ...agent("조사"), invitedAt: at }] },
        { id: "merger", createdBy: "u-maker", teamIds: ["legal"], originTeamId: "legal", coordinator: agent("법무봇"), invitees: [{ ...user("하린"), invitedAt: at }], visibility: "private" },
    ],
};

const org: SpaceScope = { kind: "org" };
const marketingSpace: SpaceScope = { kind: "team", teamId: "marketing" };
const researchSpace: SpaceScope = { kind: "team", teamId: "research" };
const designSpace: SpaceScope = { kind: "team", teamId: "design" };
const campaignSpace: SpaceScope = { kind: "project", projectId: "campaign" };
const mergerSpace: SpaceScope = { kind: "project", projectId: "merger" };

describe("드라이브 공간의 판정", () =>
{
    it("조직 밖의 사람과 다른 조직의 에이전트는 어느 공간도 읽거나 쓰지 못한다. 팀원 명단에 남아 있어도 같다", () =>
    {
        const stale: Roster = { ...roster, members: roster.members.filter((member) => member.userId !== "민지"), instanceIds: roster.instanceIds.filter((id) => id !== "카피") };

        for (const space of [org, marketingSpace, campaignSpace])
        {
            expect(canRead(stale, user("민지"), space)).toBe(false);
            expect(canRead(stale, agent("카피"), space)).toBe(false);
            expect(canWrite(stale, user("민지"), space)).toBe(false);
            expect(canRead(roster, user("남"), space)).toBe(false);
        }
    });

    it("조직의 소유자는 팀에 들지 않아도 모든 공간을 읽고, 남이 만든 프로젝트의 공간 밖에는 모두 쓴다. 조직의 데이터를 책임지는 사람이다", () =>
    {
        for (const space of [org, marketingSpace, researchSpace, campaignSpace, mergerSpace])
        {
            expect(canRead(roster, user("주환"), space)).toBe(true);
        }

        for (const space of [org, marketingSpace, researchSpace])
        {
            expect(canWrite(roster, user("주환"), space)).toBe(true);
        }
    });

    it("공용 공간은 조직의 사람과 에이전트가 모두 읽고, 쓰는 것은 사람뿐이다. 모든 에이전트가 읽는 자리라 하나가 쓰면 모두에게 번진다", () =>
    {
        expect(canRead(roster, user("하린"), org)).toBe(true);
        expect(canRead(roster, agent("조사"), org)).toBe(true);
        expect(canWrite(roster, user("하린"), org)).toBe(true);
        expect(canWrite(roster, agent("마케팅팀장"), org)).toBe(false);
    });

    it("에이전트는 그 팀의 팀원일 때만 팀 공간을 읽는다. 함께 프로젝트를 하는 다른 팀의 팀원이나 초대받은 이도 읽지 못한다", () =>
    {
        expect(canRead(roster, user("민지"), marketingSpace)).toBe(true);
        expect(canRead(roster, agent("카피"), marketingSpace)).toBe(true);
        expect(canRead(roster, agent("그림"), marketingSpace)).toBe(false);
        expect(canRead(roster, agent("조사"), marketingSpace)).toBe(false);
    });

    it("팀원 에이전트는 자기 팀 공간에 새 버전을 쓴다. 팀의 사람과 팀장 에이전트도 쓴다", () =>
    {
        expect(canWrite(roster, user("민지"), marketingSpace)).toBe(true);
        expect(canWrite(roster, agent("마케팅팀장"), marketingSpace)).toBe(true);
        expect(canWrite(roster, agent("카피"), marketingSpace)).toBe(true);
    });

    it("에이전트는 다른 팀의 공간에는 쓰지 못한다", () =>
    {
        expect(canWrite(roster, agent("카피"), designSpace)).toBe(false);
        expect(canWrite(roster, agent("조사"), marketingSpace)).toBe(false);
    });

    it("프로젝트 공간은 참여한 모든 팀의 팀원이 읽고, 참여한 팀의 에이전트는 모두 쓴다. 연 팀만의 것이 아니다", () =>
    {
        for (const actor of [user("민지"), agent("카피"), user("서준"), agent("그림")])
        {
            expect(canRead(roster, actor, campaignSpace)).toBe(true);
        }

        expect(canWrite(roster, agent("카피"), campaignSpace)).toBe(true);
        expect(canWrite(roster, agent("그림"), campaignSpace)).toBe(true);
    });

    it("프로젝트 공간에는 만든 사람만 쓰고 다른 조직원은 읽기만 한다. 소유자 · 참여한 팀의 사람 · 초대받은 사람도 같다", () =>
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

    it("프로젝트에 따로 초대한 이는 그 프로젝트 공간을 읽고 쓰지만, 자기 팀이 참여하지 않았으면 다른 프로젝트는 읽지 못한다", () =>
    {
        expect(canWrite(roster, agent("조사"), campaignSpace)).toBe(true);
        expect(canRead(roster, agent("조사"), mergerSpace)).toBe(false);
    });

    it("코디네이터는 팀 밖에서 왔어도 프로젝트 공간을 읽고 쓴다", () =>
    {
        const outsider: Roster = { ...roster, projects: [{ id: "campaign", createdBy: "u-maker", teamIds: ["marketing"], originTeamId: "marketing", coordinator: agent("그림"), invitees: [] }] };

        expect(canWrite(outsider, agent("그림"), campaignSpace)).toBe(true);
    });

    it("비공개 프로젝트의 공간은 참여한 팀 밖에서는 소유자와 초대한 이만 읽는다", () =>
    {
        expect(canRead(roster, user("하린"), mergerSpace)).toBe(true);
        expect(canRead(roster, user("민지"), mergerSpace)).toBe(false);
    });

    it("없는 팀이나 프로젝트의 공간은 소유자도 읽거나 쓰지 못한다. 없는 공간에 쓰면 아무도 찾지 못하는 파일이 남는다", () =>
    {
        expect(canRead(roster, user("민지"), { kind: "team", teamId: "ghost" })).toBe(false);
        expect(canRead(roster, agent("카피"), { kind: "project", projectId: "ghost" })).toBe(false);
        expect(canRead(roster, user("주환"), { kind: "team", teamId: "ghost" })).toBe(false);
        expect(canWrite(roster, user("주환"), { kind: "project", projectId: "ghost" })).toBe(false);
    });
});

describe("채널의 공개 여부와 공간(12b)", () =>
{
    const closed: Roster = {
        ...roster,
        teams: roster.teams.map((each) => (each.id === "research" ? { ...each, visibility: "private" as const } : each)),
        projects: roster.projects.map((each) => (each.id === "campaign" ? { ...each, visibility: "private" as const } : each)),
    };

    it("공개 채널의 공간은 조직의 사람이 구성원이 아니어도 모두 읽고, 쓰는 것은 그 채널의 구성원이다", () =>
    {
        expect(canRead(roster, user("하린"), marketingSpace)).toBe(true);
        expect(canWrite(roster, user("하린"), marketingSpace)).toBe(false);
        expect(canRead(roster, user("하린"), campaignSpace)).toBe(true);
        expect(canWrite(roster, user("민지"), marketingSpace)).toBe(true);
    });

    it("비공개 채널의 공간은 그 채널의 구성원만 읽는다. 채널을 볼 수 있는 사람과 그 공간을 읽을 수 있는 사람은 같다", () =>
    {
        expect(canRead(closed, user("민지"), researchSpace)).toBe(false);
        expect(canRead(closed, user("하린"), researchSpace)).toBe(true);
        expect(canRead(closed, user("하린"), campaignSpace)).toBe(false);

        for (const name of ["주환", "민지", "서준", "하린"])
        {
            const person = { kind: "person", userId: name, role: name === "주환" ? "owner" : "member", name } as const;

            expect(canSeeChannel(person, { kind: "team", teamId: "research" }, closed)).toBe(canRead(closed, user(name), researchSpace));
            expect(canSeeChannel(person, { kind: "project", projectId: "campaign" }, closed)).toBe(canRead(closed, user(name), campaignSpace));
        }
    });

    it("에이전트는 공개 여부와 상관없이 구성원인 채널의 공간만 읽는다", () =>
    {
        expect(canRead(roster, agent("그림"), marketingSpace)).toBe(false);
        expect(canRead(closed, agent("조사"), researchSpace)).toBe(true);
    });
});

describe("읽을 수 있는 공간", () =>
{
    it("공용 · 팀 · 프로젝트 차례로 읽을 수 있는 공간만 싣고, 공간마다 쓸 수 있는지를 함께 답한다", () =>
    {
        expect(readableSpaces(roster, agent("카피"))).toEqual([
            { scope: org, writable: false },
            { scope: marketingSpace, writable: true },
            { scope: campaignSpace, writable: true },
        ]);
        expect(readableSpaces(roster, agent("마케팅팀장")).map((space) => space.writable)).toEqual([false, true, true]);
    });

    it("다른 팀의 공간과 참여하지 않은 프로젝트는 싣지 않고, 조직 밖의 이에게는 빈 목록이다", () =>
    {
        expect(readableSpaces(roster, agent("조사")).map((space) => space.scope)).toEqual([org, researchSpace, campaignSpace]);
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
