import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { NewProjectTrigger } from "./project-trigger";
import type { Store } from "./store";

/**
 * DB 계약 가운데 프로젝트의 트리거(2026-11-18). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 줄의 에이전트가 그 프로젝트에 더한 에이전트인지만 지킨다. 무엇을 복사하고 언제 실행하는지는 도메인(`project-trigger.ts`)과 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-18T01:${String(minute).padStart(2, "0")}:00.000Z`;

/** 조직에 프로젝트 하나와 거기에 더한 에이전트 하나를 세운다 */
const seated = async (store: Store, tenantId: string): Promise<{ readonly projectId: string; readonly instanceId: string }> =>
{
    const project = await store.createProject(tenantId, { createdBy: await makerIn(store, tenantId), id: id(), name: "출시", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, tenantId) });
    const agent = await coordinatorIn(store, tenantId, "정리");

    await store.inviteToProject(tenantId, project?.id ?? "", agent, at(0));

    return { projectId: project?.id ?? "", instanceId: agent.instanceId };
};

const schedule = (seat: { readonly projectId: string; readonly instanceId: string }): NewProjectTrigger =>
    ({ id: id(), ...seat, kind: "schedule", message: "아침 정리", cron: "0 9 * * *", timezone: "Asia/Seoul", enabled: true, fromTemplate: true, createdAt: at(1) });

const webhook = (seat: { readonly projectId: string; readonly instanceId: string }): NewProjectTrigger =>
    ({ id: id(), ...seat, kind: "webhook", message: "PR 을 봐 줘", enabled: true, fromTemplate: false, createdAt: at(2) });

const appEvent = (seat: { readonly projectId: string; readonly instanceId: string }): NewProjectTrigger =>
    ({ id: id(), ...seat, kind: "app_event", message: "카드를 봐 줘", appId: "todo", eventName: "card.added", enabled: false, fromTemplate: true, createdAt: at(3) });

export const projectTriggerContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("프로젝트에 더한 에이전트의 트리거 줄을 받은 그대로 더하고 만든 차례로 읽으며, 더하지 않은 에이전트의 줄이 섞이면 하나도 더하지 않는다", async () =>
    {
        const store = await ready();
        const seat = await seated(store, a);
        const stranger = await coordinatorIn(store, a, "남");
        const first = schedule(seat);
        const second = webhook(seat);

        expect(await store.addProjectTriggers(a, [first, { ...webhook(seat), instanceId: stranger.instanceId }])).toBeUndefined();
        expect(await store.addProjectTriggers(a, [first, second])).toEqual([{ ...first, tenantId: a, updatedAt: at(1) }, { ...second, tenantId: a, updatedAt: at(2) }]);
        expect((await store.listProjectTriggers(a, seat.projectId)).map((row) => row.id)).toEqual([first.id, second.id]);
        expect((await store.listProjectTriggers(a)).map((row) => row.id)).toEqual(expect.arrayContaining([first.id, second.id]));
        expect(await store.getProjectTrigger(a, second.id)).toEqual({ ...second, tenantId: a, updatedAt: at(2) });
        expect(Object.keys(await store.getProjectTrigger(a, second.id) ?? {})).not.toContain("cron");
    });

    it("줄을 켜고 끄거나 고치면 준 칸만 바뀌고 고친 때가 적힌다", async () =>
    {
        const store = await ready();
        const row = schedule(await seated(store, a));

        await store.addProjectTriggers(a, [row]);

        expect(await store.updateProjectTrigger(a, row.id, { enabled: false }, at(5))).toMatchObject({ enabled: false, message: "아침 정리", cron: "0 9 * * *", updatedAt: at(5) });
        expect(await store.updateProjectTrigger(a, row.id, { message: "저녁 정리", cron: "0 18 * * *", timezone: "UTC" }, at(6)))
            .toMatchObject({ enabled: false, message: "저녁 정리", cron: "0 18 * * *", timezone: "UTC", createdAt: at(1), updatedAt: at(6) });
        expect(await store.updateProjectTrigger(a, id(), { enabled: true }, at(7))).toBeUndefined();
    });

    it("웹훅의 비밀은 줄의 칸에 실리지 않고 따로 읽으며, 다시 적으면 앞의 것을 덮는다", async () =>
    {
        const store = await ready();
        const row = webhook(await seated(store, a));

        await store.addProjectTriggers(a, [row]);

        expect(await store.getProjectTriggerSecret(a, row.id)).toBeUndefined();
        expect(await store.setProjectTriggerSecret(a, row.id, "whsec_first")).toBe(true);
        expect(await store.setProjectTriggerSecret(a, row.id, "whsec_second")).toBe(true);
        expect(await store.getProjectTriggerSecret(a, row.id)).toBe("whsec_second");
        expect(JSON.stringify(await store.listProjectTriggers(a))).not.toContain("whsec_");
        expect(await store.setProjectTriggerSecret(a, id(), "whsec_none")).toBe(false);
    });

    it("앱 이벤트 줄은 앱과 이벤트 이름을 들고, 구독은 그 줄에만 적고 지우며 고친 때를 바꾸지 않고, 비밀은 웹훅과 같이 따로 읽는다", async () =>
    {
        const store = await ready();
        const seat = await seated(store, a);
        const row = appEvent(seat);
        const hook = webhook(seat);
        const timed = schedule(seat);

        expect(await store.addProjectTriggers(a, [row, hook, timed])).toHaveLength(3);
        expect(await store.getProjectTrigger(a, row.id)).toEqual({ ...row, tenantId: a, updatedAt: at(3) });
        expect(await store.setProjectTriggerSecret(a, row.id, "whsec_app")).toBe(true);
        expect(await store.setProjectTriggerSecret(a, timed.id, "whsec_timed")).toBe(false);
        expect(await store.getProjectTriggerSecret(a, row.id)).toBe("whsec_app");
        expect(await store.setTriggerSubscription(a, row.id, "pending")).toMatchObject({ subscription: "pending", updatedAt: at(3) });
        expect(await store.setTriggerSubscription(a, row.id, "active")).toMatchObject({ subscription: "active" });
        expect((await store.listProjectTriggers(a, seat.projectId)).find((each) => each.id === row.id)?.subscription).toBe("active");
        expect(Object.keys(await store.setTriggerSubscription(a, row.id, null) ?? { subscription: "x" })).not.toContain("subscription");
        expect(await store.setTriggerSubscription(a, hook.id, "active")).toBeUndefined();
        expect(await store.setTriggerSubscription(a, id(), "active")).toBeUndefined();
    });

    it("같은 줄의 같은 실행 번호는 한 번만 잡고, 다른 줄이면 같은 번호도 잡는다", async () =>
    {
        const store = await ready();
        const seat = await seated(store, a);
        const [one, two] = [schedule(seat), { ...schedule(seat), message: "둘째" }];

        await store.addProjectTriggers(a, [one, two]);

        const claim = (triggerId: string) => store.claimTriggerRun(a, { triggerId, key: "schedule/2026-11-18T00:00:00.000Z", at: at(10) });

        expect(await claim(one.id)).toBe(true);
        expect(await claim(one.id)).toBe(false);
        expect(await claim(two.id)).toBe(true);
        expect(await claim(id())).toBe(false);
    });

    it("에이전트를 프로젝트에서 빼면 그 초대와 그 에이전트의 트리거 줄이 함께 빠지고, 다른 에이전트의 줄은 남는다", async () =>
    {
        const store = await ready();
        const seat = await seated(store, a);
        const other = await coordinatorIn(store, a, "다른");

        await store.inviteToProject(a, seat.projectId, other, at(0));

        const mine = webhook(seat);
        const theirs = webhook({ projectId: seat.projectId, instanceId: other.instanceId });

        await store.addProjectTriggers(a, [mine, theirs]);
        await store.setProjectTriggerSecret(a, mine.id, "whsec_gone");

        const project = await store.removeFromProject(a, seat.projectId, { type: "instance", instanceId: seat.instanceId });

        expect(project?.invitees.map((row) => (row.type === "instance" ? row.instanceId : row.userId))).toEqual([other.instanceId]);
        expect((await store.listProjectTriggers(a, seat.projectId)).map((row) => row.id)).toEqual([theirs.id]);
        expect(await store.getProjectTriggerSecret(a, mine.id)).toBeUndefined();
        expect(await store.removeFromProject(a, id(), other)).toBeUndefined();
    });

    it("줄의 조직 찾기는 트리거의 번호로 그 줄의 조직을 찾고, 없는 번호는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const row = webhook(await seated(store, b));

        await store.addProjectTriggers(b, [row]);

        expect(await store.locateTenant({ kind: "project_trigger", id: row.id })).toBe(b);
        expect(await store.locateTenant({ kind: "project_trigger", id: id() })).toBeUndefined();
    });

    it("두 조직: ProjectTriggerStore.listProjectTriggers · ProjectTriggerStore.getProjectTrigger · ProjectTriggerStore.addProjectTriggers · ProjectTriggerStore.updateProjectTrigger · ProjectTriggerStore.getProjectTriggerSecret · ProjectTriggerStore.setProjectTriggerSecret · ProjectTriggerStore.setTriggerSubscription · ProjectTriggerStore.claimTriggerRun · ProjectStore.removeFromProject 는 다른 조직의 줄을 읽거나 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const seat = await seated(store, a);
        const row = webhook(seat);
        const listening = appEvent(seat);

        await store.addProjectTriggers(a, [row, listening]);
        await store.setProjectTriggerSecret(a, row.id, "whsec_mine");
        await store.setTriggerSubscription(a, listening.id, "active");

        expect(await store.addProjectTriggers(b, [webhook(seat)])).toBeUndefined();
        expect((await store.listProjectTriggers(b)).map((each) => each.id)).not.toContain(row.id);
        expect(await store.listProjectTriggers(b, seat.projectId)).toEqual([]);
        expect(await store.getProjectTrigger(b, row.id)).toBeUndefined();
        expect(await store.updateProjectTrigger(b, row.id, { enabled: false }, at(5))).toBeUndefined();
        expect(await store.getProjectTriggerSecret(b, row.id)).toBeUndefined();
        expect(await store.setProjectTriggerSecret(b, row.id, "whsec_theirs")).toBe(false);
        expect(await store.setTriggerSubscription(b, listening.id, null)).toBeUndefined();
        expect(await store.claimTriggerRun(b, { triggerId: row.id, key: "webhook/msg_1", at: at(6) })).toBe(false);
        expect(await store.removeFromProject(b, seat.projectId, { type: "instance", instanceId: seat.instanceId })).toBeUndefined();
        expect(await store.getProjectTrigger(a, row.id)).toMatchObject({ enabled: true });
        expect(await store.getProjectTriggerSecret(a, row.id)).toBe("whsec_mine");
        expect(await store.getProjectTrigger(a, listening.id)).toMatchObject({ subscription: "active" });
        expect(await store.claimTriggerRun(a, { triggerId: row.id, key: "webhook/msg_1", at: at(6) })).toBe(true);
    });
};
