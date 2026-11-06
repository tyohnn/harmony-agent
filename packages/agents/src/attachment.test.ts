import { describe, expect, it } from "vitest";

import { attachmentKey, attachRefusal, attachTargetsFor, attachVerdict, itemRefusal, itemVerdict, loadedApps, loadedFor, loadedSkills, type Attachment, type AttachItem, type AttachTarget } from "./attachment";
import type { Actor, AgentActor, ProjectStaffing, Roster, Team } from "./team";

/**
 * 붙이기(2026-11-06, 사람의 결정). 앱 · 독립 스킬을 팀 · 프로젝트 · 에이전트에 붙이고, 세션은 그 자리에 붙은 것의 합을 싣는다.
 * 붙이기는 사람만 하고, 어디에도 붙이지 않은 것은 싣지 않는다.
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
    members: members.map((member) => ({ ...member, joinedAt: at })),
});

const project = (id: string, teamIds: ReadonlyArray<string>, coordinator: string): ProjectStaffing & { readonly id: string } => ({
    id,
    teamIds,
    originTeamId: teamIds[0] ?? "",
    coordinator: agent(coordinator),
    invitees: [],
});

const marketing = team("marketing", [user("민지"), agent("카피")]);
const design = team("design", [user("서준"), agent("그림")]);
const campaign = project("campaign", ["marketing", "design"], "카피");

const roster: Roster = {
    members: [{ userId: "주인", role: "owner" }, { userId: "민지", role: "member" }, { userId: "서준", role: "member" }, { userId: "지나가는", role: "member" }],
    instanceIds: ["카피", "그림"],
    teams: [marketing, design],
    projects: [campaign],
};

const team_ = (teamId: string): AttachTarget => ({ kind: "team", teamId });
const project_ = (projectId: string): AttachTarget => ({ kind: "project", projectId });
const agent_ = (instanceId: string): AttachTarget => ({ kind: "agent", instanceId });
const app = (appId: string): AttachItem => ({ kind: "app", appId });
const skill = (skillId: string): AttachItem => ({ kind: "skill", skillId });

const line = (target: AttachTarget, item: AttachItem): Pick<Attachment, "target" | "item"> => ({ target, item });

describe("붙이는 사람", () =>
{
    it("에이전트는 어느 자리에도 붙이지 못한다", () =>
    {
        expect(attachVerdict(roster, agent("카피"), team_("marketing"))).toEqual({ kind: "agent_actor" });
        expect(attachVerdict(roster, agent("카피"), agent_("카피"))).toEqual({ kind: "agent_actor" });
    });

    it("조직의 사람이 아니면 붙이지 못한다", () =>
    {
        expect(attachVerdict(roster, user("남"), team_("marketing"))).toEqual({ kind: "not_in_org" });
    });

    it("팀은 그 팀의 사람이 붙이고, 다른 팀의 사람은 붙이지 못한다", () =>
    {
        expect(attachVerdict(roster, user("민지"), team_("marketing"))).toEqual({ kind: "allowed" });
        expect(attachVerdict(roster, user("민지"), team_("design"))).toEqual({ kind: "not_allowed" });
    });

    it("프로젝트는 참여한 팀의 사람이 붙이고, 참여하지 않은 사람은 붙이지 못한다", () =>
    {
        expect(attachVerdict(roster, user("서준"), project_("campaign"))).toEqual({ kind: "allowed" });
        expect(attachVerdict(roster, user("지나가는"), project_("campaign"))).toEqual({ kind: "not_allowed" });
    });

    it("배포에는 조직 소유자만 붙인다. 그 배포가 속한 팀의 사람도 붙이지 못한다", () =>
    {
        expect(attachVerdict(roster, user("주인"), agent_("카피"))).toEqual({ kind: "allowed" });
        expect(attachVerdict(roster, user("민지"), agent_("카피"))).toEqual({ kind: "not_allowed" });
    });

    it("소유자는 어느 팀 · 프로젝트에도 붙인다", () =>
    {
        expect(attachVerdict(roster, user("주인"), team_("design"))).toEqual({ kind: "allowed" });
        expect(attachVerdict(roster, user("주인"), project_("campaign"))).toEqual({ kind: "allowed" });
    });

    it("이 조직에 없는 팀 · 프로젝트 · 배포는 소유자도 붙이지 못한다", () =>
    {
        expect(attachVerdict(roster, user("주인"), team_("없는팀"))).toEqual({ kind: "unknown_target" });
        expect(attachVerdict(roster, user("주인"), project_("없는일"))).toEqual({ kind: "unknown_target" });
        expect(attachVerdict(roster, user("주인"), agent_("없는배포"))).toEqual({ kind: "unknown_target" });
    });

    it("거절은 해요체의 글로 답하고 허락은 글이 없다", () =>
    {
        expect(attachRefusal({ kind: "allowed" })).toBeUndefined();
        expect(attachRefusal({ kind: "agent_actor" })).toBe("붙이기는 사람만 할 수 있어요.");
        expect(attachRefusal({ kind: "not_allowed" })).toContain("조직 소유자");
    });
});

describe("붙일 것", () =>
{
    const skills = [{ id: "sk1", archived: false, approvedVersions: 1 }, { id: "sk2", archived: true, approvedVersions: 2 }, { id: "sk3", archived: false, approvedVersions: 0 }];

    it("설치한 앱만 붙인다. 커넥터로 설치한 연결도 앱의 번호로 붙는다", () =>
    {
        expect(itemVerdict(app("notion"), ["notion", "notion-a1b2"], skills)).toEqual({ kind: "allowed" });
        expect(itemVerdict(app("notion-a1b2"), ["notion", "notion-a1b2"], skills)).toEqual({ kind: "allowed" });
        expect(itemVerdict(app("slack"), ["notion"], skills)).toEqual({ kind: "app_not_installed" });
    });

    it("보관한 스킬 · 없는 스킬은 붙이지 못한다", () =>
    {
        expect(itemVerdict(skill("sk2"), [], skills)).toEqual({ kind: "skill_unavailable" });
        expect(itemVerdict(skill("없음"), [], skills)).toEqual({ kind: "skill_unavailable" });
    });

    it("승인한 판이 없는 스킬은 붙이지 못한다. 제안만 있는 스킬이다", () =>
    {
        expect(itemVerdict(skill("sk3"), [], skills)).toEqual({ kind: "skill_unapproved" });
        expect(itemVerdict(skill("sk1"), [], skills)).toEqual({ kind: "allowed" });
        expect(itemRefusal({ kind: "skill_unapproved" })).toContain("승인한 판");
    });
});

describe("세션이 싣는 자리", () =>
{
    it("프로젝트 채널은 프로젝트, 이 배포가 속한 참여 팀, 배포 차례로 싣는다", () =>
    {
        expect(attachTargetsFor({ instanceId: "카피", channel: { kind: "project", projectId: "campaign" } }, roster)).toEqual([project_("campaign"), team_("marketing"), agent_("카피")]);
    });

    it("프로젝트에 참여한 팀이어도 이 배포가 속하지 않은 팀은 싣지 않는다", () =>
    {
        const targets = attachTargetsFor({ instanceId: "카피", channel: { kind: "project", projectId: "campaign" } }, roster);

        expect(targets).not.toContainEqual(team_("design"));
    });

    it("팀 채널은 팀과 배포를 싣는다", () =>
    {
        expect(attachTargetsFor({ instanceId: "그림", channel: { kind: "team", teamId: "design" } }, roster)).toEqual([team_("design"), agent_("그림")]);
    });

    it("채널 밖의 대화(DM · 일정 · 웹훅)는 배포만 싣는다", () =>
    {
        expect(attachTargetsFor({ instanceId: "카피" }, roster)).toEqual([agent_("카피")]);
    });

    it("지워진 프로젝트의 채널이면 프로젝트와 배포만 싣는다", () =>
    {
        expect(attachTargetsFor({ instanceId: "카피", channel: { kind: "project", projectId: "사라짐" } }, roster)).toEqual([project_("사라짐"), agent_("카피")]);
    });
});

describe("싣는 것의 합", () =>
{
    const attachments = [
        line(project_("campaign"), app("notion")),
        line(team_("marketing"), app("notion")),
        line(team_("marketing"), skill("sk1")),
        line(team_("design"), app("figma")),
        line(agent_("카피"), app("slack")),
        line(agent_("그림"), app("slack")),
    ];

    it("어디에도 붙이지 않은 것은 싣지 않는다", () =>
    {
        expect(loadedFor([], [project_("campaign"), agent_("카피")])).toEqual([]);
        expect(loadedFor(attachments, [agent_("남의배포")])).toEqual([]);
    });

    it("자리마다 붙은 것을 합친다. 같은 것은 한 번만 싣고 붙은 자리를 모두 적는다", () =>
    {
        const loaded = loadedFor(attachments, [project_("campaign"), team_("marketing"), agent_("카피")]);

        expect(loaded).toEqual([
            { item: app("notion"), via: [project_("campaign"), team_("marketing")] },
            { item: skill("sk1"), via: [team_("marketing")] },
            { item: app("slack"), via: [agent_("카피")] },
        ]);
        expect(loadedApps(loaded)).toEqual(["notion", "slack"]);
        expect(loadedSkills(loaded)).toEqual(["sk1"]);
    });

    it("실리지 않는 자리에 붙은 것은 싣지 않는다", () =>
    {
        const loaded = loadedFor(attachments, [project_("campaign"), team_("marketing"), agent_("카피")]);

        expect(loadedApps(loaded)).not.toContain("figma");
    });

    it("붙은 자리와 붙인 것이 같으면 장부의 열쇠도 같다", () =>
    {
        expect(attachmentKey(team_("marketing"), app("notion"))).toBe(attachmentKey(team_("marketing"), app("notion")));
        expect(attachmentKey(team_("marketing"), app("notion"))).not.toBe(attachmentKey(project_("marketing"), app("notion")));
        expect(attachmentKey(team_("a"), app("b"))).not.toBe(attachmentKey(team_("a"), skill("b")));
    });
});
