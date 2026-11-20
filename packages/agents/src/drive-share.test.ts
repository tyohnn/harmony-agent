import { describe, expect, it } from "vitest";

import { canRead, type SpaceScope } from "./drive";
import { audienceCoversFile, canEditFile, canManageShares, canReadFile, fileWriteVerdict, liveShares, sharesFor, shareVerdict, type FilePlacement } from "./drive-share";
import type { Actor, AgentActor, Roster, Team } from "./team";
import type { Audience } from "./visibility";

/**
 * 드라이브 파일의 공유. 파일은 공간 하나가 소유하고, 다른 공간에 「보기」나 「고치기」로 공유한다
 * (`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
 *
 * 기획팀(비공개)은 민지와 기획봇, 디자인팀(비공개)은 서준과 그림이다. 두 팀이 비공개 프로젝트 「캠페인」을 함께 하고, 하린은 법무봇만 있는
 * 법무팀이 연 비공개 프로젝트 「다른 일」에만 초대받았다. 「공개 마당」은 기획팀이 연 공개 프로젝트다. 코디네이터는 각 프로젝트를 연 팀의 고용한 에이전트다.
 * 「캠페인」과 「공개 마당」은 민지가 만들어, 두 프로젝트 공간에 쓰는 사람은 민지 하나다(2026-11-18).
 * 주환은 조직의 소유자다.
 */
const at = "2026-11-06T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

const team = (id: string, members: ReadonlyArray<Actor>): Team => ({
    id,
    tenantId: "t",
    name: id,
    slug: id,
    createdAt: at,
    visibility: "private",
    members: members.map((member) => ({ ...member, joinedAt: at })),
});

const roster: Roster = {
    members: [
        { userId: "주환", role: "owner" },
        { userId: "민지", role: "member" },
        { userId: "서준", role: "member" },
        { userId: "하린", role: "member" },
    ],
    instanceIds: ["기획봇", "그림", "법무봇"],
    teams: [team("planning", [user("민지"), agent("기획봇")]), team("design", [user("서준"), agent("그림")]), team("legal", [agent("법무봇")])],
    projects: [
        { id: "campaign", createdBy: "민지", teamIds: ["planning", "design"], originTeamId: "planning", coordinator: agent("기획봇"), invitees: [], visibility: "private" },
        { id: "other", createdBy: "u-maker", teamIds: ["legal"], originTeamId: "legal", coordinator: agent("법무봇"), invitees: [{ ...user("하린"), invitedAt: at }], visibility: "private" },
        { id: "square", createdBy: "민지", teamIds: ["planning"], originTeamId: "planning", coordinator: agent("기획봇"), invitees: [], visibility: "public" },
    ],
};

const planning: SpaceScope = { kind: "team", teamId: "planning" };
const design: SpaceScope = { kind: "team", teamId: "design" };
const campaign: SpaceScope = { kind: "project", projectId: "campaign" };
const other: SpaceScope = { kind: "project", projectId: "other" };
const square: SpaceScope = { kind: "project", projectId: "square" };

/** 디자인팀이 소유하고 캠페인에 보기로 공유한 파일 D */
const shared: FilePlacement = { owner: design, shares: [{ target: campaign, access: "view" }] };

/** 디자인팀의 공유하지 않은 파일 */
const unshared: FilePlacement = { owner: design, shares: [] };

/** 디자인팀이 캠페인과 공개 마당에 고치기로 공유한 파일 */
const editable: FilePlacement = { owner: design, shares: [{ target: campaign, access: "edit" }, { target: square, access: "edit" }] };

const without = (kind: "team" | "project", id: string): Roster =>
    kind === "team"
        ? { ...roster, teams: roster.teams.filter((each) => each.id !== id), projects: roster.projects.map((each) => ({ ...each, teamIds: each.teamIds.filter((teamId) => teamId !== id) })) }
        : { ...roster, projects: roster.projects.filter((each) => each.id !== id) };

describe("공유한 파일의 읽기와 고치기", () =>
{
    it("팀 B 가 D 를 프로젝트 P 에 공유하면 P 를 보는 팀 A 사람이 D 를 읽고 팀 B 의 다른 파일은 읽지 못한다", () =>
    {
        expect(canRead(roster, user("민지"), design)).toBe(false);
        expect(canReadFile(roster, user("민지"), shared)).toBe(true);
        expect(canReadFile(roster, user("민지"), unshared)).toBe(false);
        expect(canReadFile(roster, user("하린"), shared)).toBe(false);
    });

    it("한 파일을 여러 공간에 공유할 수 있고, 공유받은 공간 가운데 하나라도 볼 수 있으면 읽는다", () =>
    {
        const twice: FilePlacement = { owner: design, shares: [{ target: campaign, access: "view" }, { target: other, access: "view" }] };

        expect(canReadFile(roster, user("하린"), twice)).toBe(true);
        expect(canReadFile(roster, user("민지"), twice)).toBe(true);
    });

    it("보기로 공유받은 공간에서는 고치지 못한다. 그 공간에 쓸 수 있는 사람과 에이전트도 같다", () =>
    {
        expect(canEditFile(roster, user("민지"), shared)).toBe(false);
        expect(canEditFile(roster, agent("기획봇"), shared)).toBe(false);
    });

    it("고치기로 공유받은 공간에 쓸 수 있는 이는 고치고, 그 공간을 읽기만 하는 이는 읽기만 한다", () =>
    {
        expect(canEditFile(roster, user("민지"), editable)).toBe(true);
        expect(canEditFile(roster, agent("기획봇"), editable)).toBe(true);
        expect(canReadFile(roster, user("하린"), editable)).toBe(true);
        expect(canEditFile(roster, user("하린"), editable)).toBe(false);
    });

    it("주인 공간에 쓸 수 있는 이는 어떻게 공유했든 고친다. 조직의 소유자도 같다", () =>
    {
        expect(canEditFile(roster, user("서준"), shared)).toBe(true);
        expect(canEditFile(roster, agent("그림"), shared)).toBe(true);
        expect(canEditFile(roster, user("주환"), shared)).toBe(true);
    });

    it("주인 공간을 삭제하면 공유받은 공간에서 D 가 사라진다. 공유받은 공간이 사라져도 그 공유로는 읽지 못한다", () =>
    {
        expect(canReadFile(without("team", "design"), user("민지"), shared)).toBe(false);
        expect(canEditFile(without("team", "design"), user("민지"), editable)).toBe(false);
        expect(canReadFile(without("project", "campaign"), user("민지"), shared)).toBe(false);
        expect(liveShares(without("team", "design"), [{ owner: design, target: campaign }])).toEqual([]);
        expect(liveShares(without("project", "campaign"), [{ owner: design, target: campaign }, { owner: design, target: other }])).toEqual([{ owner: design, target: other }]);
    });

    it("에이전트는 공유받은 공간을 거쳐 읽되, 그 세션을 보는 사람이 그 공간을 함께 볼 때만 읽는다", () =>
    {
        const inCampaign: Audience = { kind: "channel", channel: { kind: "project", projectId: "campaign" } };

        expect(canReadFile(roster, agent("기획봇"), shared, inCampaign)).toBe(true);
        expect(canReadFile(roster, agent("기획봇"), shared, { kind: "org" })).toBe(false);
        expect(canReadFile(roster, agent("기획봇"), shared, { kind: "person", userId: "하린" })).toBe(false);
        expect(canEditFile(roster, agent("기획봇"), editable, inCampaign)).toBe(true);
    });

    it("파일을 고치는 쓰기는 그 파일을 보는 공간(주인 공간과 공유받은 공간) 모두가 지금 세션보다 넓지 않을 때만 지금 세션의 것을 옮겨 적는다", () =>
    {
        const inDesign: Audience = { kind: "channel", channel: { kind: "team", teamId: "design" } };
        const inSquare: Audience = { kind: "channel", channel: { kind: "project", projectId: "square" } };

        expect(audienceCoversFile(inDesign, unshared, roster)).toBe(true);
        expect(audienceCoversFile(inDesign, shared, roster)).toBe(false);
        expect(audienceCoversFile(inSquare, editable, roster)).toBe(true);
        expect(audienceCoversFile({ kind: "person", userId: "민지" }, editable, roster)).toBe(false);
    });
});

describe("DM 에서 공유한 파일을 고치기(2026-11-06 의 묻는 길)", () =>
{
    it("파일을 보는 공간이 모두 지금 세션 안이면 묻지 않고, DM 을 연 사람이 그 파일을 고칠 수 있으면 묻고, 아니면 거절한다. 비공개 채널의 세션은 묻지 않는다", () =>
    {
        expect(fileWriteVerdict({ kind: "channel", channel: { kind: "project", projectId: "square" } }, editable, roster)).toBe("covered");
        expect(fileWriteVerdict({ kind: "person", userId: "민지" }, editable, roster)).toBe("ask");
        expect(fileWriteVerdict({ kind: "person", userId: "민지" }, shared, roster)).toBe("wider");
        expect(fileWriteVerdict({ kind: "person", userId: "하린" }, editable, roster)).toBe("wider");
        expect(fileWriteVerdict({ kind: "channel", channel: { kind: "team", teamId: "design" } }, shared, roster)).toBe("wider");
    });
});

describe("공유를 만드는 이와 대상", () =>
{
    it("주인 공간에 쓸 수 있는 사람만 공유를 만들고 바꾸고 거둔다", () =>
    {
        expect(canManageShares(roster, user("서준"), design)).toBe(true);
        expect(canManageShares(roster, user("주환"), design)).toBe(true);
        expect(canManageShares(roster, user("하린"), design)).toBe(false);
        expect(shareVerdict(roster, user("서준"), design, campaign)).toBe("ok");
        expect(shareVerdict(roster, user("하린"), design, other)).toBe("not-writer");
    });

    it("에이전트는 공유를 만들지 못한다. 주인 공간에 쓸 수 있는 팀원 에이전트도 같다", () =>
    {
        expect(canManageShares(roster, agent("그림"), design)).toBe(false);
        expect(shareVerdict(roster, agent("그림"), design, campaign)).toBe("agent");
    });

    it("공유받은 공간은 다시 공유하지 못한다. 고치기로 공유받아 고칠 수 있는 사람도 주인 공간에 쓸 수 없으면 다른 공간에 공유하지 못한다", () =>
    {
        expect(canEditFile(roster, user("민지"), editable)).toBe(true);
        expect(shareVerdict(roster, user("민지"), design, planning)).toBe("not-writer");
    });

    it("주인 공간 자신, 없는 공간, 공유하는 사람이 볼 수 없는 공간에는 공유하지 못한다", () =>
    {
        expect(shareVerdict(roster, user("서준"), design, design)).toBe("same-space");
        expect(shareVerdict(roster, user("서준"), design, { kind: "team", teamId: "ghost" })).toBe("missing-target");
        expect(shareVerdict(roster, user("서준"), design, other)).toBe("missing-target");
        expect(shareVerdict(roster, user("주환"), design, other)).toBe("ok");
    });
});

describe("공유 목록은 파일을 가진 쪽을 기준으로 한다(2026-11-06)", () =>
{
    /** 주환(소유자)이 디자인팀의 파일을 캠페인과 「다른 일」에 공유했다. 서준은 디자인팀에 쓰지만 「다른 일」은 볼 수 없다 */
    const shares = [{ target: campaign, access: "view" as const }, { target: other, access: "edit" as const }];

    it("파일을 관리하는 사람은 자기가 볼 수 없는 대상 공간의 공유도 목록에서 본다. 그 공간은 볼 수 없다고 표시한다", () =>
    {
        expect(sharesFor(roster, user("서준"), design, shares)).toEqual([{ share: shares[0], visible: true }, { share: shares[1], visible: false }]);
        expect(sharesFor(roster, user("주환"), design, shares).every((each) => each.visible)).toBe(true);
    });

    it("주인 공간을 읽지 못하는 사람과 에이전트에게는 숨은 공유를 싣지 않는다", () =>
    {
        expect(sharesFor(roster, user("민지"), design, shares)).toEqual([]);
        expect(sharesFor(roster, agent("그림"), design, shares)).toEqual([{ share: shares[0], visible: true }]);
    });
});
