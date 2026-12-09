import { sameActor, type Actor } from "./roster";
import { byId, isFinished, readiness, TASK_LIMITS, type Task, type TaskBlock } from "./task";
import { reportTarget, type ReportTarget, type WorkSessionRef } from "./task-flow";

/**
 * 작업 감시자의 판정(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「단계」 3 · 「조직 로그와의 연결」). 감시자는 조직의 로그를 저장된 커서로 따라가며
 * 준비된 할 일을 에이전트에게 맡기고, 정리된 자식을 부모의 담당자에게 보고하고, 담당한 세션이 멈추면 담당을 놓게 한다. 로그를 읽고 세션을 실행하는 일은
 * 커널(`packages/kernel/src/task-watch.ts`)이 하고, 누구를 고르는지는 여기의 순수 함수가 정한다.
 *
 * ⚠ **사람 없이 실행되는 길이라 고리를 구조로 막는다.** 일이 오가는 횟수에는 한도를 두지 않는다(2026-11-20, 사람의 결정).
 *    - 감시자는 그 작업 스레드에 이미 세션이 있는 에이전트를 다시 고르지 않는다(`tried`). 그래서 담당시킨 에이전트가 담당을 놓고 끝나도 같은 할 일로 그 에이전트를
 *      다시 실행하지 않고, 한 할 일로 감시자가 실행하는 에이전트는 그 프로젝트의 에이전트 수를 넘지 않는다.
 *    - 스스로 정리한 자식은 스스로에게 보고하지 않는다(`settledReport` 의 `by`).
 *    - 사람이 멈춘 작업은 막힘으로 두어 사람이 풀 때까지 맡기지 않는다(`stopVerdict`).
 * ⚠ **하모니는 고르지 않는다.** 하모니는 뿌리를 채널 세션에서 이끌고, 담당 후보가 없는 뿌리 작업은 하모니의 몫이라 감시자가 맡기지 않는다.
 */

/** 작업 감시자의 이름. DB 의 `os.tenant_log_cursor.consumer` 칸에 이 글로 커서를 적는다 */
export const TASK_WATCH_CONSUMER = "task-watch";

/** 감시자가 고를 수 있는 에이전트와 그 처지 */
export interface WatchPool
{
    /** 프로젝트의 코디네이터(하모니). 담당 후보여도 고르지 않는다 */
    readonly coordinator?: string;
    /** 그 프로젝트의 에이전트 구성원 가운데 지금 실행할 수 있는 것(일시 중지 · 보관한 것은 커널이 뺀다). 명부 차례다 */
    readonly agents: ReadonlyArray<string>;
    /** 에이전트마다 지금 진행 중인 작업 수(프로젝트를 넘어 센다, `activeCount`). 없으면 0 이다 */
    readonly active: ReadonlyMap<string, number>;
    /** 작업마다 그 작업 스레드에 세션이 있는 에이전트. 이미 그 할 일을 맡아 본 에이전트다 */
    readonly tried: ReadonlyMap<string, ReadonlySet<string>>;
}

/** 감시자가 담당시킬 에이전트 하나 */
export interface WatchRun
{
    readonly taskId: string;
    readonly instanceId: string;
}

/** 감시자가 맡기는 할 일인가. 준비된 할 일이고, 부모가 끝나지 않았고, 뿌리 작업이면 담당 후보가 있다 */
const handsOut = (task: Task, tasks: ReadonlyArray<Task>): boolean =>
{
    const parent = byId(tasks, task.parentId);

    if (readiness(task, tasks).kind !== "ready" || (parent !== undefined && isFinished(parent.status)))
    {
        return false;
    }

    return task.parentId !== undefined || task.candidateId !== undefined;
};

/**
 * 준비된 할 일마다 담당시킬 에이전트. 할 일은 목록 차례(만든 때)로 보고, 담당 후보가 있으면 그 후보를 동시 진행이 3개 아래일 때만, 없으면 진행 중인 작업이 없는
 * (쉬고 있는) 에이전트 하나를 명부 차례로 고른다. 한 번에 여럿을 고를 때도 고른 에이전트의 진행 수를 하나씩 올려 센다.
 */
export const readyRuns = (tasks: ReadonlyArray<Task>, pool: WatchPool): ReadonlyArray<WatchRun> =>
{
    const active = new Map(pool.active);
    const load = (id: string): number => active.get(id) ?? 0;
    const runs: Array<WatchRun> = [];

    for (const task of tasks.filter((each) => handsOut(each, tasks)))
    {
        const tried = pool.tried.get(task.id) ?? new Set<string>();
        const open = (id: string): boolean => id !== pool.coordinator && pool.agents.includes(id) && !tried.has(id);
        const picked = task.candidateId === undefined
            ? pool.agents.find((id) => open(id) && load(id) === 0)
            : open(task.candidateId) && load(task.candidateId) < TASK_LIMITS.active ? task.candidateId : undefined;

        if (picked !== undefined)
        {
            runs.push({ taskId: task.id, instanceId: picked });
            active.set(picked, load(picked) + 1);
        }
    }

    return runs;
};

export type SettledReport =
    /** 알릴 것이 없다(끝나지 않았다 · 뿌리 작업 · 사람이 담당한 부모 · 스스로 정리했다) */
    | { readonly kind: "none" }
    /** 작업 스레드가 닫히며 끝났다. 마지막 답을 싣는 스레드 끝 알림이 그 턴이 끝난 뒤 보고한다(`channel-wake.ts`) */
    | { readonly kind: "thread" }
    | { readonly kind: "report"; readonly target: Exclude<ReportTarget, { readonly kind: "person" }> };

/**
 * 정리된(완료 · 실패 · 취소) 자식 작업의 보고를 누가 받는가. 부모의 담당자이고(`reportTarget`, 부모 작업의 세션은 `sessions` 에서 찾는다), `by` 는 그 정리를 한 쪽(로그의 토픽, 모르면 `undefined`)이다.
 *
 * ⚠ 작업의 세션이 있는 완료 · 실패는 그 세션이 닫히므로 스레드 끝 알림 하나가 보고한다. 감시자가 또 보내면 한 번의 정리에 보고가 둘이다.
 */
export const settledReport = (task: Task, tasks: ReadonlyArray<Task>, coordinatorId: string | undefined, by: Actor | undefined, sessions: ReadonlyArray<WorkSessionRef>): SettledReport =>
{
    if (!isFinished(task.status) || task.parentId === undefined)
    {
        return { kind: "none" };
    }

    if (task.status !== "canceled" && sessions.some((session) => session.taskId === task.id))
    {
        return { kind: "thread" };
    }

    const target = reportTarget(task, tasks, coordinatorId, sessions);
    // ⚠ 하모니에게 갈 보고인데 그 프로젝트에 하모니가 없으면 받는 이가 없다
    const receiver = target.kind === "lead" ? target.instanceId : target.kind === "coordinator" ? coordinatorId : undefined;

    if (target.kind === "person" || receiver === undefined || (by !== undefined && sameActor(by, { type: "instance", instanceId: receiver })))
    {
        return { kind: "none" };
    }

    return { kind: "report", target };
};

/** 사람이 담당자의 세션을 멈춰 막은 작업의 이유. 정해진 문장이라 모델 입력 · 화면에 날것의 오류가 실리지 않는다 */
export const STOPPED_BY_PERSON = "담당하던 세션을 사람이 멈췄어요.";

/** 멈춘 턴 하나 */
export interface StoppedTurn
{
    /** `failed`: 세션이 오류로 실패했다(`session.failed`). `interrupted`: 사람이 멈췄다(`turn.interrupted`) */
    readonly stop: "failed" | "interrupted";
    /** 그 턴이 부모의 담당자에게 온 보고(`coordinator.send` 꼬리표)로 시작했다. 그 작업을 하던 턴이 아니다 */
    readonly report: boolean;
}

export type StopVerdict =
    | { readonly kind: "none" }
    /** 할 일로 돌린다. 감시자가 다른 에이전트에게 다시 맡길 수 있다 */
    | { readonly kind: "release" }
    /** 담당자를 둔 채 사람의 확인을 기다리는 막힘으로 둔다. 사람이 풀 때까지 아무에게도 맡기지 않는다 */
    | { readonly kind: "block"; readonly block: TaskBlock };

/**
 * 담당한 작업 스레드의 세션(`instanceId`)의 턴이 멈췄을 때 그 작업을 어떻게 하나(2026-11-23, 3단계 리뷰). 그 에이전트가 진행 중인 작업이고 그 작업을 하던 턴일 때만 바꾼다.
 *
 * ⚠ 오류로 실패하면 할 일로 돌리고, 사람이 멈추면 막힘(`awaiting_approval`)으로 둔다(사람의 결정). 사람이 멈춘 일을 다른 에이전트가 이어받지 않게 하려는 것이다.
 * ⚠ 보고를 받은 부모의 담당자의 턴이 멈춰도 그 부모 작업은 그대로다(사람의 결정). 막힌 작업도 그대로다. 풀리면 같은 담당자가 그 작업 스레드에서 잇는다.
 */
export const stopVerdict = (task: Pick<Task, "status" | "assignee">, instanceId: string, turn: StoppedTurn): StopVerdict =>
{
    const working = task.status === "in_progress" && task.assignee?.type === "instance" && task.assignee.instanceId === instanceId && !turn.report;

    if (!working)
    {
        return { kind: "none" };
    }

    return turn.stop === "failed" ? { kind: "release" } : { kind: "block", block: { kind: "awaiting_approval", reason: STOPPED_BY_PERSON } };
};
