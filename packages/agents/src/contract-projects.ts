import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { Actor, AgentActor } from "./roster";

/**
 * DB 계약 가운데 조직의 사람 · 프로젝트의 참여(10단계). `storeContract` 가 같은 묶음 안에서 호출한다. 팀의 계약은 2026-11-20 에 팀과 함께 걷었다.
 *
 * ⚠ DB 는 참조가 맞는지(그 테넌트에 있는 사람 · 에이전트인지)와 코디네이터가 늘 에이전트로 있는지를 지킨다. 참여를 따지는 판정은 도메인(`roster.ts`)이 하고,
 *    커널이 그 판정을 지난 것만 DB 에 적는다.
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

export const projectContract = (ready: () => Promise<Store>, a: string, b: string): void =>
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

    it("프로젝트는 채널의 공개 여부를 그대로 돌려주고, 주지 않으면 공개다(12b)", async () =>
    {
        const store = await ready();
        const coordinator = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "기밀 프로젝트", createdAt: at(1), pinned: false, visibility: "private", coordinator });
        const loose = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "열린 프로젝트", createdAt: at(1), pinned: false, coordinator });

        expect((await store.getProject(a, project?.id ?? ""))?.visibility).toBe("private");
        expect((await store.listProjects(a)).find((row) => row.id === loose?.id)?.visibility).toBe("public");
    });

    it("프로젝트는 만들 때 적은 목적을 돌려주고, 적지 않으면 목적의 칸이 없다", async () =>
    {
        const store = await ready();
        const coordinator = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "가을 캠페인", createdAt: at(1), pinned: false, purpose: "11월 첫 주에 광고를 낸다", coordinator });
        const loose = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "할일 앱", createdAt: at(1), pinned: false, coordinator });

        expect((await store.getProject(a, project?.id ?? ""))?.purpose).toBe("11월 첫 주에 광고를 낸다");
        expect((await store.listProjects(a)).find((row) => row.id === loose?.id)).not.toHaveProperty("purpose");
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

    it("프로젝트는 팀 없이 코디네이터와 함께 저장하고 읽는다. 팀의 칸은 돌려주지 않는다", async () =>
    {
        const store = await ready();
        const coordinator = await coordinatorIn(store, a);
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "팀 없는 프로젝트", createdAt: at(2), pinned: false, coordinator });
        const read = await store.getProject(a, project?.id ?? "");

        expect(read).toMatchObject({ coordinator, invitees: [] });
        expect(read !== undefined && ("originTeamId" in read || "teamIds" in read)).toBe(false);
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

    it("프로젝트는 드라이브를 어디에 두는지 만들 때 적은 그대로 읽기와 목록에 돌려주고, 적지 않거나 native 면 그 칸이 없다", async () =>
    {
        const store = await ready();
        const coordinator = await coordinatorIn(store, a);
        const maker = await person(store, a, "만든 이");
        const higgs = await store.createProject(a, { id: id(), name: "Higgs 프로젝트", createdAt: at(3), createdBy: maker, pinned: false, coordinator, driveBackend: "higgs" });
        const native = await store.createProject(a, { id: id(), name: "native 프로젝트", createdAt: at(3), createdBy: maker, pinned: false, coordinator, driveBackend: "native" });
        const plain = await store.createProject(a, { id: id(), name: "적지 않은 프로젝트", createdAt: at(3), createdBy: maker, pinned: false, coordinator });

        expect(higgs?.driveBackend).toBe("higgs");
        expect((await store.getProject(a, higgs?.id ?? ""))?.driveBackend).toBe("higgs");
        expect((await store.listProjects(a)).find((row) => row.id === higgs?.id)?.driveBackend).toBe("higgs");
        expect(await store.getProject(a, native?.id ?? "")).not.toHaveProperty("driveBackend");
        expect(await store.getProject(a, plain?.id ?? "")).not.toHaveProperty("driveBackend");
    });

    it("프로젝트의 드라이브 자리는 updateProject 로 바뀌지 않는다. 고칠 칸에 섞어 넘겨도 다른 칸만 고친다", async () =>
    {
        const store = await ready();
        const coordinator = await coordinatorIn(store, a);
        const maker = await person(store, a, "만든 이");
        const higgs = await store.createProject(a, { id: id(), name: "Higgs 프로젝트", createdAt: at(3), createdBy: maker, pinned: false, coordinator, driveBackend: "higgs" });
        const native = await store.createProject(a, { id: id(), name: "native 프로젝트", createdAt: at(3), createdBy: maker, pinned: false, coordinator });
        // ⚠ 포트의 고칠 칸에는 driveBackend 가 없다. 그래도 섞여 들어온 값을 DB 가 받지 않는지 잰다
        const down = { name: "이름만 바뀐다", driveBackend: "native" };
        const up = { name: "이것도 이름만", driveBackend: "higgs" };

        expect(await store.updateProject(a, higgs?.id ?? "", down)).toMatchObject({ name: "이름만 바뀐다", driveBackend: "higgs" });
        expect(await store.updateProject(a, native?.id ?? "", up)).not.toHaveProperty("driveBackend");
        expect((await store.getProject(a, higgs?.id ?? ""))?.driveBackend).toBe("higgs");
        expect(await store.getProject(a, native?.id ?? "")).not.toHaveProperty("driveBackend");
    });

    it("두 조직: Higgs 에 둔 프로젝트도 다른 조직의 읽기와 목록에 나오지 않는다", async () =>
    {
        const store = await ready();
        const made = await store.createProject(a, { id: id(), name: "Higgs 프로젝트", createdAt: at(3), createdBy: await makerIn(store, a), pinned: false, coordinator: await coordinatorIn(store, a), driveBackend: "higgs" });

        expect(await store.getProject(b, made?.id ?? "")).toBeUndefined();
        expect((await store.listProjects(b)).some((row) => row.id === made?.id)).toBe(false);
    });

    it("두 조직: 다른 조직의 사람을 만든 사람으로 적어 프로젝트를 열지 못한다", async () =>
    {
        const store = await ready();
        const stranger = await person(store, b, "남의 사람");
        const coordinator = await coordinatorIn(store, a);

        expect(await store.createProject(a, { id: id(), name: "남이 만든 프로젝트", createdAt: at(2), createdBy: stranger, pinned: false, coordinator })).toBeUndefined();
        expect((await store.listProjects(a)).map((row) => row.name)).not.toContain("남이 만든 프로젝트");
    });

    it("두 조직: 다른 테넌트의 에이전트로는 프로젝트를 열지 못한다", async () =>
    {
        const store = await ready();
        const stranger = await hired(store, b, "남의 에이전트");

        expect(await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "캠페인", createdAt: at(2), pinned: false, coordinator: agent(stranger) })).toBeUndefined();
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
