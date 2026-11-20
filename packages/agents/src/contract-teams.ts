import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { Actor, AgentActor } from "./team";

/**
 * DB 계약 가운데 조직의 사람 · 팀 · 프로젝트의 참여(10단계). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 참조가 맞는지(그 테넌트에 있는 팀 · 사람 · 에이전트인지)와 코디네이터가 늘 에이전트로 있는지를 지킨다. 누가 코디네이터가 될 수 있는지처럼 참여를
 *    따지는 판정은 도메인(`team.ts`)이 하고, 커널이 그 판정을 지난 것만 DB 에 적는다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T01:${String(minute).padStart(2, "0")}:00.000Z`;

const user = (userId: string): Actor => ({ type: "user", userId });

const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

/** 조직에 사람 하나를 세우고 그 번호를 돌려준다 */
const person = async (store: Store, tenantId: string, name: string): Promise<string> =>
    (await store.ensureMember(tenantId, { userId: id(), role: "member", name })).userId;

/** 조직에 에이전트 하나를 고용하고 그 인스턴스 번호를 돌려준다 */
const hired = async (store: Store, tenantId: string, name: string): Promise<string> =>
{
    const definition = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: at(0) });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: at(0) });
    const instance = await store.hire(tenantId, { id: id(), agentId: definition.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: at(0) });

    return instance?.id ?? "";
};

export const teamContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("조직의 사람은 한 번만 서고, 다시 세우면 역할과 이름이 바뀌며, 다른 테넌트의 명단에는 없다", async () =>
    {
        const store = await ready();
        const userId = id();

        await store.ensureMember(a, { userId, role: "member", name: "민지" });
        await store.ensureMember(a, { userId, role: "owner", name: "김민지" });

        expect((await store.listMembers(a)).filter((member) => member.userId === userId)).toEqual([{ tenantId: a, userId, role: "owner", name: "김민지" }]);
        expect((await store.listMembers(b)).map((member) => member.userId)).not.toContain(userId);
    });

    it("팀은 그 테넌트에서만 읽히고, 다른 테넌트에는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(1) });

        expect(team).toEqual({ id: team.id, tenantId: a, name: "마케팅", slug: team.slug, members: [], visibility: "public", createdAt: at(1) });
        expect(await store.getTeam(a, team.id)).toEqual(team);
        expect(await store.getTeam(b, team.id)).toBeUndefined();
        expect((await store.listTeams(b)).map((row) => row.id)).not.toContain(team.id);
    });

    it("팀의 슬러그는 이름에 팀 번호의 앞 여섯 자를 붙인 것이고, 같은 이름의 팀도 겹치지 않으며 다른 팀이 있는지와 상관없이 정해진다", async () =>
    {
        const store = await ready();
        const name = `동명 ${id().slice(0, 8)}`;
        const slugOf = (teamId: string): string => `${name.replace(" ", "-")}-${teamId.replace(/-/g, "").slice(0, 6)}`;
        const first = await store.createTeam(a, { id: id(), name, createdAt: at(1) });
        const second = await store.createTeam(a, { id: id(), name, createdAt: at(2) });

        expect([first.slug, second.slug]).toEqual([slugOf(first.id), slugOf(second.id)]);
        expect((await store.getTeam(a, second.id))?.slug).toBe(slugOf(second.id));
        expect((await store.listTeams(a)).filter((team) => team.name === name).map((team) => team.slug)).toEqual([slugOf(first.id), slugOf(second.id)]);
    });

    it("팀과 프로젝트는 채널의 공개 여부를 그대로 돌려주고, 주지 않으면 공개다(12b)", async () =>
    {
        const store = await ready();
        const open = await store.createTeam(a, { id: id(), name: "공개 팀", createdAt: at(1) });
        const closed = await store.createTeam(a, { id: id(), name: "기밀 팀", createdAt: at(1), visibility: "private" });
        const coordinator = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "기밀 프로젝트", createdAt: at(1), pinned: false, teamIds: [closed.id], originTeamId: closed.id, visibility: "private", coordinator });
        const loose = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "열린 프로젝트", createdAt: at(1), pinned: false, teamIds: [open.id], originTeamId: open.id, coordinator });

        expect(open.visibility).toBe("public");
        expect((await store.getTeam(a, closed.id))?.visibility).toBe("private");
        expect((await store.listTeams(a)).find((row) => row.id === closed.id)?.visibility).toBe("private");
        expect((await store.getProject(a, project?.id ?? ""))?.visibility).toBe("private");
        expect((await store.listProjects(a)).find((row) => row.id === loose?.id)?.visibility).toBe("public");
    });

    it("팀과 프로젝트는 만들 때 적은 목적을 돌려주고, 적지 않으면 목적의 칸이 없다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(1), purpose: "20대 캠퍼에게 가을 캠핑을 알린다" });
        const bare = await store.createTeam(a, { id: id(), name: "디자인", createdAt: at(1) });
        const coordinator = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "가을 캠페인", createdAt: at(1), pinned: false, teamIds: [team.id], originTeamId: team.id, purpose: "11월 첫 주에 광고를 낸다", coordinator });
        const loose = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "할일 앱", createdAt: at(1), pinned: false, teamIds: [bare.id], originTeamId: bare.id, coordinator });

        expect((await store.getTeam(a, team.id))?.purpose).toBe("20대 캠퍼에게 가을 캠핑을 알린다");
        expect((await store.listTeams(a)).find((row) => row.id === bare.id)).not.toHaveProperty("purpose");
        expect((await store.getProject(a, project?.id ?? ""))?.purpose).toBe("11월 첫 주에 광고를 낸다");
        expect((await store.listProjects(a)).find((row) => row.id === loose?.id)).not.toHaveProperty("purpose");
    });

    it("팀의 목적을 고치면(setTeamPurpose) 그 팀만 바뀌고 빈 글로 비울 수 있으며, 없는 팀이나 다른 테넌트의 팀은 undefined 다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(1) });
        const other = await store.createTeam(a, { id: id(), name: "디자인", createdAt: at(1), purpose: "화면을 그린다" });

        expect((await store.setTeamPurpose(a, team.id, "가을 캠핑을 알린다"))?.purpose).toBe("가을 캠핑을 알린다");
        expect((await store.getTeam(a, other.id))?.purpose).toBe("화면을 그린다");
        expect((await store.setTeamPurpose(a, team.id, ""))?.purpose).toBe("");
        expect(await store.setTeamPurpose(b, team.id, "남의 목적")).toBeUndefined();
        expect(await store.setTeamPurpose(a, id(), "없는 팀")).toBeUndefined();
        expect((await store.getTeam(a, team.id))?.purpose).toBe("");
    });

    it("프로젝트의 목적은 updateProject 로 고치고 다른 칸은 그대로이며, 다른 테넌트에서는 고치지 못한다", async () =>
    {
        const store = await ready();
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "할일 앱", createdAt: at(1), pinned: true, coordinator: await coordinatorIn(store, a) });

        expect(await store.updateProject(a, project?.id ?? "", { purpose: "할 일을 카드로 모은다" })).toMatchObject({ name: "할일 앱", pinned: true, purpose: "할 일을 카드로 모은다" });
        expect(await store.updateProject(b, project?.id ?? "", { purpose: "남의 목적" })).toBeUndefined();
        expect(await store.updateProject(a, project?.id ?? "", { pinned: false })).toMatchObject({ pinned: false, purpose: "할 일을 카드로 모은다" });
    });

    it("프로젝트의 규칙은 updateProject 로 적은 차례 그대로 돌려주고, 칸이 없으면 아직 적은 적이 없으며, 빈 목록으로 비운다", async () =>
    {
        const store = await ready();
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "출시", createdAt: at(1), pinned: false, purpose: "출시를 돕는다", coordinator: await coordinatorIn(store, a) });
        const rules = ["마감 전날에는 배포하지 않는다", "보고는 결론부터 쓴다"];

        expect(project).not.toHaveProperty("rules");
        expect(await store.updateProject(a, project?.id ?? "", { rules })).toMatchObject({ rules, purpose: "출시를 돕는다" });
        expect((await store.listProjects(a)).find((row) => row.id === project?.id)?.rules).toEqual(rules);
        expect(await store.updateProject(a, project?.id ?? "", { pinned: true })).toMatchObject({ pinned: true, rules });
        expect((await store.updateProject(a, project?.id ?? "", { rules: [] }))?.rules).toEqual([]);
    });

    it("두 조직: 다른 조직의 프로젝트에 규칙을 적지 못하고 그 규칙이 읽히지도 않는다", async () =>
    {
        const store = await ready();
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "비밀 출시", createdAt: at(1), pinned: false, coordinator: await coordinatorIn(store, a) });

        expect(await store.updateProject(b, project?.id ?? "", { rules: ["남의 규칙"] })).toBeUndefined();
        expect(await store.getProject(b, project?.id ?? "")).toBeUndefined();
        expect((await store.listProjects(b)).some((row) => row.id === project?.id)).toBe(false);
        expect(await store.getProject(a, project?.id ?? "")).not.toHaveProperty("rules");
    });

    it("팀원으로 조직의 사람과 고용한 에이전트를 더하고 뺄 수 있고, 같은 팀원을 두 번 더해도 한 번만 선다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "디자인", createdAt: at(1) });
        const minji = await person(store, a, "민지");
        const copy = await hired(store, a, "카피");

        await store.addTeamMember(a, team.id, user(minji), at(2));
        await store.addTeamMember(a, team.id, agent(copy), at(3));

        expect((await store.addTeamMember(a, team.id, user(minji), at(4)))?.members).toEqual([{ ...user(minji), joinedAt: at(2) }, { ...agent(copy), joinedAt: at(3) }]);
        expect((await store.removeTeamMember(a, team.id, user(minji)))?.members).toEqual([{ ...agent(copy), joinedAt: at(3) }]);
    });

    it("조직에 없는 사람이나 다른 테넌트의 에이전트는 팀원이 되지 못하고, 다른 테넌트의 팀은 고치지 못한다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "조사", createdAt: at(1) });
        const stranger = await hired(store, b, "남의 에이전트");

        expect(await store.addTeamMember(a, team.id, user(id()), at(2))).toBeUndefined();
        expect(await store.addTeamMember(a, team.id, agent(stranger), at(2))).toBeUndefined();
        expect(await store.addTeamMember(b, team.id, agent(stranger), at(2))).toBeUndefined();
        expect((await store.getTeam(a, team.id))?.members).toEqual([]);
    });

    it("팀장은 그 팀의 에이전트 팀원 가운데 하나이고, 팀장을 팀에서 빼면 팀장 자리가 빈다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(1) });
        const lead = await hired(store, a, "팀장");
        const outsider = await hired(store, a, "다른 팀");
        const minji = await person(store, a, "민지");

        await store.addTeamMember(a, team.id, agent(lead), at(2));
        await store.addTeamMember(a, team.id, user(minji), at(3));

        expect(await store.setTeamLead(a, team.id, outsider)).toBeUndefined();
        expect(await store.setTeamLead(a, team.id, minji)).toBeUndefined();
        expect(await store.setTeamLead(a, team.id, lead)).toMatchObject({ leadInstanceId: lead });
        expect(await store.removeTeamMember(a, team.id, agent(lead))).not.toHaveProperty("leadInstanceId");
        expect(await store.getTeam(a, team.id)).not.toHaveProperty("leadInstanceId");
    });

    it("프로젝트는 여러 팀과 함께 열리고, 참여한 팀의 턴 · 연 팀 · 코디네이터를 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const marketing = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(1) });
        const design = await store.createTeam(a, { id: id(), name: "디자인", createdAt: at(1) });
        const lead = await hired(store, a, "마케팅 팀장");
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "가을 캠페인", createdAt: at(2), pinned: false, teamIds: [marketing.id, design.id], originTeamId: marketing.id, coordinator: agent(lead) });

        expect(await store.getProject(a, project?.id ?? "")).toMatchObject({ teamIds: [marketing.id, design.id], originTeamId: marketing.id, coordinator: agent(lead), invitees: [] });
        expect((await store.listProjects(a)).find((row) => row.id === project?.id)).toMatchObject({ teamIds: [marketing.id, design.id] });
    });

    it("연 팀이 없는 프로젝트도 저장하고 읽는다. 팀 목록은 비어 있고 코디네이터는 그대로다", async () =>
    {
        const store = await ready();
        const coordinator = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "팀 없는 프로젝트", createdAt: at(2), pinned: false, teamIds: [], coordinator });
        const read = await store.getProject(a, project?.id ?? "");

        expect(read).toMatchObject({ teamIds: [], coordinator, invitees: [] });
        expect(read !== undefined && "originTeamId" in read).toBe(false);
        expect((await store.listProjects(a)).map((row) => row.name)).toContain("팀 없는 프로젝트");
    });

    it("프로젝트는 만든 사람을 적어 돌려준다. 실행 주체가 그 사람이다", async () =>
    {
        const store = await ready();
        const maker = await person(store, a, "만든 이");
        const coordinator = await coordinatorIn(store, a);
        const made = await store.createProject(a, { id: id(), name: "만든 이의 프로젝트", createdAt: at(2), createdBy: maker, pinned: false, coordinator });

        expect((await store.getProject(a, made?.id ?? ""))?.createdBy).toBe(maker);
        expect((await store.listProjects(a)).find((row) => row.id === made?.id)?.createdBy).toBe(maker);
    });

    it("두 조직: 다른 조직의 사람을 만든 사람으로 적어 프로젝트를 열지 못한다", async () =>
    {
        const store = await ready();
        const stranger = await person(store, b, "남의 사람");
        const coordinator = await coordinatorIn(store, a);

        expect(await store.createProject(a, { id: id(), name: "남이 만든 프로젝트", createdAt: at(2), createdBy: stranger, pinned: false, coordinator })).toBeUndefined();
        expect((await store.listProjects(a)).map((row) => row.name)).not.toContain("남이 만든 프로젝트");
    });

    it("다른 테넌트의 팀이나 에이전트로는 프로젝트를 열지 못하고, 연 팀은 참여한 팀 가운데 하나다", async () =>
    {
        const store = await ready();
        const mine = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(1) });
        const theirs = await store.createTeam(b, { id: id(), name: "남의 팀", createdAt: at(1) });
        const stranger = await hired(store, b, "남의 에이전트");
        const coordinator = await coordinatorIn(store, a);
        const maker = await makerIn(store, a);
        const open = (extra: { teamIds?: ReadonlyArray<string>; originTeamId?: string; coordinator?: AgentActor }) =>
            store.createProject(a, { createdBy: maker, id: id(), name: "캠페인", createdAt: at(2), pinned: false, coordinator, ...extra });

        expect(await open({ teamIds: [mine.id, theirs.id], originTeamId: mine.id })).toBeUndefined();
        expect(await open({ teamIds: [mine.id], originTeamId: mine.id, coordinator: agent(stranger) })).toBeUndefined();
        expect(await open({ teamIds: [mine.id], originTeamId: theirs.id })).toBeUndefined();
        expect(await open({ originTeamId: mine.id })).toBeUndefined();
        expect((await store.listProjects(a)).map((row) => row.name)).not.toContain("캠페인");
    });

    it("프로젝트에 사람과 에이전트를 따로 초대할 수 있고, 같은 이를 두 번 초대해도 한 번만 서며, 조직 밖의 이는 초대하지 못한다", async () =>
    {
        const store = await ready();
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "캠페인", createdAt: at(1), pinned: false, coordinator: await coordinatorIn(store, a) });
        const harin = await person(store, a, "하린");
        const research = await hired(store, a, "조사");
        const projectId = project?.id ?? "";

        await store.inviteToProject(a, projectId, user(harin), at(2));
        await store.inviteToProject(a, projectId, agent(research), at(3));

        expect((await store.inviteToProject(a, projectId, user(harin), at(4)))?.invitees).toEqual([{ ...user(harin), invitedAt: at(2) }, { ...agent(research), invitedAt: at(3) }]);
        expect(await store.inviteToProject(a, projectId, user(id()), at(5))).toBeUndefined();
        expect(await store.inviteToProject(b, projectId, agent(research), at(5))).toBeUndefined();
    });

    it("코디네이터를 다른 에이전트로 바꿀 수 있고, 조직 밖의 고용한 에이전트나 다른 테넌트의 프로젝트에는 맡기지 못한다", async () =>
    {
        const store = await ready();
        const first = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "캠페인", createdAt: at(1), pinned: false, coordinator: first });
        const research = await hired(store, a, "조사");
        const stranger = await hired(store, b, "남의 에이전트");
        const projectId = project?.id ?? "";

        expect(project?.coordinator).toEqual(first);
        expect(await store.setProjectCoordinator(a, projectId, agent(research))).toMatchObject({ coordinator: agent(research) });
        expect(await store.setProjectCoordinator(a, projectId, agent(stranger))).toBeUndefined();
        expect(await store.setProjectCoordinator(b, projectId, agent(research))).toBeUndefined();
        expect(await store.setProjectCoordinator(a, projectId, agent(id()))).toBeUndefined();
        expect((await store.getProject(a, projectId))?.coordinator).toEqual(agent(research));
    });
};
