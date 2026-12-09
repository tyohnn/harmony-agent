import type { Actor } from "./roster";
import type { LegacyTask } from "./session-legacy";

/**
 * 채널의 계획(옛 표 `plan_item`, 2026-11-06. 표는 2026-11-24 에 지웠다)을 프로젝트 보드의 뿌리 작업으로 옮기기(2026-11-23, `docs/research/프로젝트-보드-계획.md` 2단계). 파일 DB 가 열 때마다
 * 호출하고, Postgres 는 같은 일을 마이그레이션(`20261123002000_plan_items_to_tasks.sql`)이 한다. 두 길이 같은 규칙이다.
 *
 * ⚠ **상태는 할 일(pending) → 할 일, 하는 중(in_progress) → 진행 중과 그 맡은 이를 담당자로, 끝남(completed) → 완료다.** 맡은 이 없이 하는 중이던 줄은
 *    담당자 없는 진행 중이 될 수 없어 할 일로 옮긴다. 끝난 줄은 맡은 이가 있으면 그 담당자를 남긴다.
 * ⚠ 작업의 번호는 계획 줄의 번호 그대로다. 그래서 두 번 옮겨도 하나만 서고, 이미 그 번호의 작업이 있으면 그대로 둔다.
 * ⚠ 프로젝트 채널의 줄만 옮긴다(팀은 2026-11-20 에 걷었다). 옮긴 뒤 계획의 줄은 파일에 적지 않는다(코드가 더 읽지 않는다).
 * ⚠ **짝지은 스레드는 같은 조직 · 같은 프로젝트의 채널 메시지일 때만 옮긴다**(보안 리뷰 2026-11-23). 그 밖은 비우고, 한 스레드를 가리키는 줄이 여럿이면 먼저 만든 하나
 *    (만든 때 → 번호 차례)만 남긴다. 작업 스레드가 남의 스레드를 가리키면 그 작업의 담당하기 · 끝내기가 그 스레드의 세션을 실행하고 닫는다.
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

/** 계획 줄 하나를 뿌리 작업으로 옮긴다. 프로젝트 채널의 줄이 아니면 `undefined` 다. 짝지은 스레드는 `keepsThread` 일 때만 옮긴다 */
export const taskOfPlanItem = (item: StoredPlanItem, keepsThread = true): LegacyTask | undefined =>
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
        ...(item.threadId === undefined || !keepsThread ? {} : { threadId: item.threadId }),
        needs: [],
        ordinal: item.ordinal,
        revision: 1,
        createdBy: item.updatedBy,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
    };
};

/** 스레드의 뿌리가 될 수 있는 채널 메시지(조직과 채널) */
export interface PlanThreadRoot
{
    readonly id: string;
    readonly tenantId: string;
    readonly channel: { readonly kind: string; readonly projectId?: string };
}

/** 짝지은 스레드를 남길 줄의 번호. 같은 조직 · 같은 프로젝트의 메시지이고, 한 스레드마다 먼저 만든 줄 하나다 */
const threadKeepers = (items: ReadonlyArray<StoredPlanItem>, roots: ReadonlyArray<PlanThreadRoot>): ReadonlySet<string> =>
{
    const fits = (item: StoredPlanItem): boolean =>
        roots.some((root) => root.id === item.threadId && root.tenantId === item.tenantId && root.channel.kind === "project" && root.channel.projectId === item.channel.projectId);
    const first = new Map<string, StoredPlanItem>();

    for (const item of [...items].sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)))
    {
        const key = `${item.tenantId}/${item.threadId ?? ""}`;

        if (item.threadId !== undefined && fits(item) && !first.has(key))
        {
            first.set(key, item);
        }
    }

    return new Set([...first.values()].map((item) => item.id));
};

/** 파일 DB 의 계획 줄을 뿌리 작업으로 옮긴 작업의 표. 같은 번호의 작업이 이미 있으면 그대로 둔다. `roots` 는 그 파일의 채널 메시지다 */
export const withPlanTasks = (planItems: Readonly<Record<string, StoredPlanItem>>, tasks: Readonly<Record<string, LegacyTask>>, roots: ReadonlyArray<PlanThreadRoot>): Record<string, LegacyTask> =>
{
    const items = Object.values(planItems);
    const keepers = threadKeepers(items, roots);
    const moved = items.flatMap((item): ReadonlyArray<readonly [string, LegacyTask]> =>
    {
        const task = taskOfPlanItem(item, keepers.has(item.id));

        return task === undefined ? [] : [[task.id, task]];
    });

    return { ...Object.fromEntries(moved), ...tasks };
};
