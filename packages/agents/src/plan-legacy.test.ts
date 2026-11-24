import { describe, expect, it } from "vitest";

import { taskOfPlanItem, withPlanTasks, type StoredPlanItem } from "./plan-legacy";

/**
 * 파일 DB 가 열 때 채널의 계획 줄을 뿌리 작업으로 옮긴다(2026-11-23). Postgres 는 같은 일을 마이그레이션이 하고 `packages/store` 의 `postgres-plan-tasks.test.ts` 가 잰다.
 */
const NOW = "2026-11-06T00:00:00.000Z";

const item = (id: string, extra: Partial<StoredPlanItem> = {}): StoredPlanItem => ({
    id,
    tenantId: "t-1",
    channel: { kind: "project", projectId: "p-1" },
    title: id,
    status: "pending",
    ordinal: 1,
    updatedBy: { type: "user", userId: "u-1" },
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
});

describe("계획 줄 옮기기", () =>
{
    it("파일 DB 의 계획 줄은 뿌리 작업으로 옮겨진다 — pending 은 할 일, in_progress 는 진행 중과 담당자, completed 는 완료다", () =>
    {
        expect(taskOfPlanItem(item("a"))).toMatchObject({ id: "a", projectId: "p-1", depth: 1, status: "todo", needs: [], revision: 1, createdBy: { type: "user", userId: "u-1" } });
        expect(taskOfPlanItem(item("a"))).not.toHaveProperty("assignee");
        expect(taskOfPlanItem(item("b", { status: "in_progress", ownerId: "d-1", threadId: "m-1" }))).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: "d-1" }, threadId: "m-1" });
        expect(taskOfPlanItem(item("c", { status: "completed", ownerId: "d-1" }))).toMatchObject({ status: "done", assignee: { type: "instance", instanceId: "d-1" } });
    });

    it("맡은 이 없이 하는 중이던 줄은 할 일로 옮기고, 프로젝트 밖의 줄과 이미 옮긴 번호는 건드리지 않는다 — 두 번 열어도 하나만 선다", () =>
    {
        const moved = withPlanTasks({ a: item("a", { status: "in_progress" }), t: item("t", { channel: { kind: "team" } }) }, {}, []);
        const first = moved.a;

        expect(first?.status).toBe("todo");
        expect(moved.t).toBeUndefined();

        if (first !== undefined)
        {
            expect(withPlanTasks({ a: item("a") }, { a: { ...first, title: "이미 고친 작업" } }, []).a?.title).toBe("이미 고친 작업");
        }
    });

    it("짝지은 스레드는 같은 조직 · 같은 프로젝트의 채널 메시지일 때만 옮기고, 한 스레드를 가리키는 줄이 여럿이면 먼저 만든 하나만 남긴다 — 작업 스레드가 남의 스레드를 가리키지 않게", () =>
    {
        const messages = [
            { id: "m-own", tenantId: "t-1", channel: { kind: "project", projectId: "p-1" } },
            { id: "m-other", tenantId: "t-1", channel: { kind: "project", projectId: "p-2" } },
            { id: "m-foreign", tenantId: "t-2", channel: { kind: "project", projectId: "p-1" } },
        ] as const;
        const moved = withPlanTasks({
            a: item("a", { threadId: "m-own", createdAt: "2026-11-06T00:00:00.000Z" }),
            b: item("b", { threadId: "m-own", createdAt: "2026-11-06T01:00:00.000Z" }),
            c: item("c", { threadId: "m-other" }),
            d: item("d", { threadId: "m-foreign" }),
            e: item("e", { threadId: "m-gone" }),
        }, {}, messages);

        expect(Object.values(moved).map((task) => [task.id, task.threadId ?? null])).toEqual([["a", "m-own"], ["b", null], ["c", null], ["d", null], ["e", null]]);
    });
});
