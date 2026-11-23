import type { Actor } from "./roster";
import type { Task } from "./task";

/**
 * 채널의 계획(`plan_item`, 2026-11-06)을 프로젝트 보드의 뿌리 작업으로 옮기기(2026-11-23, `docs/research/프로젝트-보드-계획.md` 2단계). 파일 DB 가 열 때마다
 * 호출하고, Postgres 는 같은 일을 마이그레이션(`20261123002000_plan_items_to_tasks.sql`)이 한다. 두 길이 같은 규칙이다.
 *
 * ⚠ **상태는 할 일(pending) → 할 일, 하는 중(in_progress) → 진행 중과 그 맡은 이를 담당자로, 끝남(completed) → 완료다.** 맡은 이 없이 하는 중이던 줄은
 *    담당자 없는 진행 중이 될 수 없어 할 일로 옮긴다. 끝난 줄은 맡은 이가 있으면 그 담당자를 남긴다.
 * ⚠ 작업의 번호는 계획 줄의 번호 그대로다. 그래서 두 번 옮겨도 하나만 서고, 이미 그 번호의 작업이 있으면 그대로 둔다.
 * ⚠ 프로젝트 채널의 줄만 옮긴다(팀은 2026-11-20 에 걷었다). 옮긴 뒤 계획의 줄은 파일에 적지 않는다(코드가 더 읽지 않는다).
 */
export interface StoredPlanItem
{
    readonly id: string;
    readonly tenantId: string;
    readonly channel: { readonly kind: string; readonly projectId?: string };
    readonly title: string;
    readonly status: "pending" | "in_progress" | "completed";
    readonly ownerId?: string;
    readonly threadId?: string;
    readonly ordinal: number;
    readonly updatedBy: Actor;
    readonly createdAt: string;
    readonly updatedAt: string;
}

/** 계획 줄 하나를 뿌리 작업으로 옮긴다. 프로젝트 채널의 줄이 아니면 `undefined` 다 */
export const taskOfPlanItem = (item: StoredPlanItem): Task | undefined =>
{
    const projectId = item.channel.kind === "project" ? item.channel.projectId : undefined;

    if (projectId === undefined)
    {
        return undefined;
    }

    const status = item.status === "completed" ? "done" : item.status === "in_progress" && item.ownerId !== undefined ? "in_progress" : "todo";

    return {
        id: item.id,
        tenantId: item.tenantId,
        projectId,
        depth: 1,
        title: item.title,
        brief: "",
        status,
        ...(status !== "todo" && item.ownerId !== undefined ? { assignee: { type: "instance", instanceId: item.ownerId } } : {}),
        ...(item.threadId === undefined ? {} : { threadId: item.threadId }),
        needs: [],
        ordinal: item.ordinal,
        revision: 1,
        createdBy: item.updatedBy,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
    };
};

/** 파일 DB 의 계획 줄을 뿌리 작업으로 옮긴 작업의 표. 같은 번호의 작업이 이미 있으면 그대로 둔다 */
export const withPlanTasks = (planItems: Readonly<Record<string, StoredPlanItem>>, tasks: Readonly<Record<string, Task>>): Record<string, Task> =>
{
    const moved = Object.values(planItems).flatMap((item): ReadonlyArray<readonly [string, Task]> =>
    {
        const task = taskOfPlanItem(item);

        return task === undefined ? [] : [[task.id, task]];
    });

    return { ...Object.fromEntries(moved), ...tasks };
};
