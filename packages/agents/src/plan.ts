import type { ChannelScope } from "./channel";
import type { Actor } from "./team";

/**
 * 채널의 계획(2026-11-06, 사람의 결정). 팀 채널 · 프로젝트 채널마다 작업 목록 하나를 둔다. 클로드 코드의 작업 목록(`TaskCreate`)은 그 세션의 것이라
 * 세션이 끝나면 사라지고, 이 계획은 채널에 남아 코디네이터와 스레드의 에이전트 · 사람이 함께 본다.
 *
 * ⚠ **작업마다 행 하나다.** 메모리는 사람이 읽는 산문이라 파일 하나가 어울리지만, 계획은 상태 · 맡은 이 · 짝지은 스레드가 있는 작업들이고 여러 스레드가
 *    동시에 자기 작업을 끝낸다. 파일 하나면 버전이 부딪치고, 행이면 작업 하나씩 고친다.
 * ⚠ **쓰는 이는 코디네이터다.** 작업을 더하고 고치고 삭제하는 것은 그 채널의 코디네이터(`plan.update`)와 사람(창)이다. 스레드의 에이전트는 계획을 읽고,
 *    자기 스레드와 짝지은 작업은 `thread.done` 이 끝남으로 바꾼다.
 * ⚠ 삭제한 작업은 행을 삭제한다. 버전을 남기지 않는다. 고친 이와 때(`updatedBy` · `updatedAt`)만 남긴다.
 */
export const PLAN_STATUSES = ["pending", "in_progress", "completed"] as const;

export type PlanStatus = typeof PLAN_STATUSES[number];

export interface PlanItem
{
    readonly id: string;
    readonly tenantId: string;
    readonly channel: ChannelScope;
    readonly title: string;
    readonly status: PlanStatus;
    /** 진행 중일 때 보일 말(「카피를 쓰는 중」). 클로드 코드의 `activeForm` 과 같다 */
    readonly activeForm?: string;
    /** 맡은 배포된 에이전트 */
    readonly ownerId?: string;
    /** 짝지은 스레드의 뿌리 메시지. 그 스레드가 끝나면 이 작업이 끝남이 된다 */
    readonly threadId?: string;
    /** 목록의 차례. 작은 것이 앞이다 */
    readonly ordinal: number;
    readonly updatedBy: Actor;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export type NewPlanItem = Omit<PlanItem, "tenantId" | "updatedAt">;

export interface PlanPatch
{
    readonly title?: string;
    readonly status?: PlanStatus;
    /** `null` 이면 삭제한다 */
    readonly activeForm?: string | null;
    readonly ownerId?: string | null;
    readonly threadId?: string | null;
    readonly ordinal?: number;
    readonly updatedBy: Actor;
    readonly now: string;
}

/** 채널 하나에 둘 수 있는 작업 수 */
export const PLAN_LIMIT = 100;

/** 작업 제목의 길이 */
export const PLAN_TITLE_LIMIT = 200;

export const isPlanStatus = (value: string): value is PlanStatus => PLAN_STATUSES.some((status) => status === value);

/** 목록의 차례대로 놓는다. 턴이 같으면 먼저 만든 것이 앞이다 */
export const orderedPlan = (items: ReadonlyArray<PlanItem>): ReadonlyArray<PlanItem> =>
    [...items].sort((left, right) => left.ordinal - right.ordinal || left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));

/** 다음 작업이 설 턴. 맨 뒤다 */
export const nextOrdinal = (items: ReadonlyArray<PlanItem>): number => items.reduce((max, item) => Math.max(max, item.ordinal), 0) + 1;

/** 고침 하나를 작업에 붙인다. DB 의 두 구현이 같은 규칙을 쓴다 */
export const patched = (item: PlanItem, patch: PlanPatch): PlanItem =>
{
    const { activeForm: _activeForm, ownerId: _ownerId, threadId: _threadId, ...rest } = item;
    const activeForm = patch.activeForm === undefined ? item.activeForm : patch.activeForm ?? undefined;
    const ownerId = patch.ownerId === undefined ? item.ownerId : patch.ownerId ?? undefined;
    const threadId = patch.threadId === undefined ? item.threadId : patch.threadId ?? undefined;

    return {
        ...rest,
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.status === undefined ? {} : { status: patch.status }),
        ...(patch.ordinal === undefined ? {} : { ordinal: patch.ordinal }),
        ...(activeForm === undefined ? {} : { activeForm }),
        ...(ownerId === undefined ? {} : { ownerId }),
        ...(threadId === undefined ? {} : { threadId }),
        updatedBy: patch.updatedBy,
        updatedAt: patch.now,
    };
};

/** 작업 제목을 다듬는다. 앞뒤 빈칸을 떼고, 비었거나 길이를 넘으면 `undefined` 다 */
export const planTitle = (title: string): string | undefined =>
{
    const trimmed = title.trim();

    return trimmed === "" || trimmed.length > PLAN_TITLE_LIMIT ? undefined : trimmed;
};
