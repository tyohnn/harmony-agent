import { transition, type Actor, type Task, type TaskAction } from "@os-playground/agents";
import type { Tone } from "@os-playground/blocks/tone";

/**
 * 프로젝트 보드 화면의 규칙(2026-11-23, 보드 4단계, `docs/research/프로젝트-보드-계획.md` 「화면」). 보드 탭의 작업 트리 · 상태 라벨 · 사람의 손잡이 ·
 * 작업을 눌렀을 때 오른쪽 스레드 패널에 무엇을 여는지를 판정한다. 화면(`components/project/board/*`)은 이 값을 그리기만 한다.
 *
 * ⚠ **손잡이는 도메인의 `transition` 이 사람에게 허락하는 동작만 세운다.** 창구도 같은 판정을 지나므로 화면과 서버가 갈라지지 않는다. 보기만 하는 사람
 *    (프로젝트를 만든 사람이 아닌 조직원, 보드의 `editable` 이 거짓)에게는 어떤 손잡이도 세우지 않는다.
 * ⚠ 사람은 「막기」를 하지 않는다. 막힘은 담당자가 부모의 담당자에게 알리는 길이고, 사람은 프로젝트를 다루는 한 명이라 막을 상대가 없다.
 */
export type BoardTask = Task & { readonly waitingOn?: ReadonlyArray<string> };

export interface TaskBadge
{
    readonly label: string;
    readonly tone: Tone;
    /** 막힘의 종류. 막힘일 때만 있다 */
    readonly note?: string;
}

const BADGES: Readonly<Record<Exclude<Task["status"], "todo" | "blocked">, TaskBadge>> = {
    in_progress: { label: "진행 중", tone: "info" },
    done: { label: "완료", tone: "success" },
    failed: { label: "실패", tone: "danger" },
    canceled: { label: "취소", tone: "neutral" },
};

/** 상태 배지. 할 일은 앞선 작업이 남았으면 「기다림」이다(보드가 붙인 `waitingOn`) */
export const taskBadge = (task: Pick<BoardTask, "status" | "block" | "waitingOn">): TaskBadge =>
{
    switch (task.status)
    {
        case "todo":
            return { label: (task.waitingOn?.length ?? 0) > 0 ? "기다림" : "할 일", tone: "neutral" };
        case "blocked":
            return { label: "막힘", tone: "warning", note: task.block?.kind === "awaiting_approval" ? "승인이 필요해요" : "답이 필요해요" };
        default:
            return BADGES[task.status];
    }
};

/** 담당자 · 담당 후보 · 만든 이의 이름. 목록 칸에 서므로 「님」을 붙이지 않는다. 이름을 모르면 사람 · 에이전트다 */
export const actorName = (actor: Actor | undefined, names: Readonly<Record<string, string>>): string | undefined =>
{
    if (actor === undefined)
    {
        return undefined;
    }

    return actor.type === "user" ? names[actor.userId] ?? "사람" : names[actor.instanceId] ?? "에이전트";
};

export interface BoardRow
{
    readonly task: BoardTask;
    /** 화면의 들여쓰기. 부모를 보드에서 찾지 못한 작업은 뿌리 자리(1)다 */
    readonly depth: number;
    /** 바로 아래 하위 작업의 수와 그 가운데 끝난(완료 · 실패 · 취소) 수 */
    readonly children: { readonly total: number; readonly finished: number };
    readonly open: boolean;
}

const FINISHED: ReadonlyArray<Task["status"]> = ["done", "failed", "canceled"];

const sibling = (left: Task, right: Task): number => left.ordinal - right.ordinal || left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);

const childrenOf = (tasks: ReadonlyArray<BoardTask>): ReadonlyMap<string | undefined, ReadonlyArray<BoardTask>> =>
{
    const ids = new Set(tasks.map((task) => task.id));
    const groups = new Map<string | undefined, Array<BoardTask>>();

    for (const task of tasks)
    {
        // ⚠ 부모를 보드에서 찾지 못하면 뿌리 자리에 세운다. 보드에서 사라지지 않게
        const parent = task.parentId !== undefined && ids.has(task.parentId) ? task.parentId : undefined;

        groups.set(parent, [...(groups.get(parent) ?? []), task]);
    }

    return new Map([...groups].map(([parent, list]) => [parent, [...list].sort(sibling)] as const));
};

/** 보드에 서는 줄. 부모 바로 아래에 자식이 형제의 차례대로 서고, 접은 작업의 하위 작업은 서지 않는다 */
export const boardRows = (tasks: ReadonlyArray<BoardTask>, open: ReadonlySet<string>): ReadonlyArray<BoardRow> =>
{
    const groups = childrenOf(tasks);
    const walk = (parent: string | undefined, depth: number): ReadonlyArray<BoardRow> =>
        (groups.get(parent) ?? []).flatMap((task) =>
        {
            const kids = groups.get(task.id) ?? [];
            const row: BoardRow = {
                task,
                depth,
                children: { total: kids.length, finished: kids.filter((kid) => FINISHED.includes(kid.status)).length },
                open: open.has(task.id),
            };

            return [row, ...(row.open ? walk(task.id, depth + 1) : [])];
        });

    return walk(undefined, 1);
};

/** 처음 펴 둘 작업. 하위 작업이 있는 뿌리와, 주소가 가리키는 작업(`focus`)의 조상 모두다 */
export const openAtFirst = (tasks: ReadonlyArray<BoardTask>, focus?: string): ReadonlySet<string> =>
{
    const byId = new Map(tasks.map((task) => [task.id, task] as const));
    const roots = tasks.filter((task) => (task.parentId === undefined || !byId.has(task.parentId)) && tasks.some((each) => each.parentId === task.id)).map((task) => task.id);
    const ancestors: Array<string> = [];

    for (let at = byId.get(byId.get(focus ?? "")?.parentId ?? ""); at !== undefined && !ancestors.includes(at.id); at = byId.get(at.parentId ?? ""))
    {
        ancestors.push(at.id);
    }

    return new Set([...roots, ...ancestors]);
};

/** 사람의 손잡이 하나. `ask` 는 누른 뒤 묻는 글이다(완료의 결과 한 줄 · 막힘을 풀 답) */
export interface TaskHandle
{
    readonly kind: TaskAction["kind"];
    readonly label: string;
    readonly ask?: "result" | "answer";
}

export interface TaskHandles
{
    /** 앞에 서는 하나. 지금 상태에서 사람이 가장 할 법한 일이다 */
    readonly primary?: TaskHandle;
    readonly more: ReadonlyArray<TaskHandle>;
}

/** 상태마다 세울 차례. 앞의 것이 앞에 선다 */
const ORDER: Readonly<Record<Task["status"], ReadonlyArray<TaskAction["kind"]>>> = {
    todo: ["claim", "cancel"],
    in_progress: ["complete", "release", "fail", "cancel"],
    blocked: ["unblock", "release", "cancel"],
    done: ["reopen"],
    failed: ["reopen"],
    canceled: ["reopen"],
};

const handleOf = (task: Task, kind: TaskAction["kind"]): TaskHandle =>
{
    switch (kind)
    {
        case "claim":
            return { kind, label: "담당하기" };
        case "release":
            return { kind, label: "담당 해제" };
        case "unblock":
            return task.block?.kind === "awaiting_approval" ? { kind, label: "승인하기" } : { kind, label: "막힘 풀기", ask: "answer" };
        case "complete":
            return { kind, label: "완료하기", ask: "result" };
        case "fail":
            return { kind, label: "실패로 끝내기" };
        case "cancel":
            return { kind, label: "취소하기" };
        case "reopen":
            return { kind, label: "다시 열기" };
        case "block":
            return { kind, label: "막기" };
    }
};

/** 판정에 넣을 동작. 완료는 결과 한 줄이 있어야 해서 자리 글을 넣고 잰다(실제 결과는 누른 뒤 묻는다) */
const probeOf = (kind: TaskAction["kind"]): TaskAction | undefined =>
{
    switch (kind)
    {
        case "complete":
            return { kind, result: "-" };
        case "block":
            return undefined;
        default:
            return { kind };
    }
};

/** 그 작업에 사람이 할 수 있는 동작. 보기만 하는 사람이면 없다 */
export const taskHandles = (task: Task, tasks: ReadonlyArray<Task>, editable: boolean): TaskHandles =>
{
    if (!editable)
    {
        return { more: [] };
    }

    const allowed = ORDER[task.status].filter((kind) =>
    {
        const probe = probeOf(kind);

        // ⚠ 사람이면 누구든 같은 판정이라 번호는 아무 값이다
        return probe !== undefined && transition(task, probe, { kind: "person", userId: "-" }, { tasks }).kind === "ok";
    });
    const [first, ...rest] = allowed;
    const lead = ORDER[task.status][0];

    return first !== undefined && first === lead ? { primary: handleOf(task, first), more: rest.map((kind) => handleOf(task, kind)) } : { more: allowed.map((kind) => handleOf(task, kind)) };
};

/** 스레드 하나의 세션 줄. 채널 본문(`Post.threads`)의 모양에서 고르는 데 쓰는 칸만 본다 */
interface ThreadSessionRow
{
    readonly sessionId: string;
    readonly instanceId?: string;
    readonly name: string;
    readonly updatedAt: string;
    /** 코디네이터의 줄이면 있다. 스레드 패널에 열지 않는다 */
    readonly lines?: ReadonlyArray<unknown>;
}

export type TaskPanel =
    | { readonly kind: "thread"; readonly sessionId: string; readonly threadId: string; readonly agent: string }
    | { readonly kind: "content" };

/**
 * 작업을 누르면 오른쪽 스레드 패널에 여는 것. 에이전트가 담당한 작업 스레드면 그 담당자의 세션이고, 담당자가 없으면(담당을 놓았다) 그 스레드에서 마지막으로 움직인 세션이다.
 * 사람이 담당했거나 스레드가 없거나 스레드에 세션이 아직 없으면 작업의 내용(브리프 · 상태)이다(사람의 결정, 2026-11-23).
 */
export const taskPanel = (task: Pick<Task, "assignee" | "threadId">, posts: ReadonlyArray<{ readonly id: string; readonly threads: ReadonlyArray<ThreadSessionRow> }>): TaskPanel =>
{
    if (task.assignee?.type === "user" || task.threadId === undefined)
    {
        return { kind: "content" };
    }

    const sessions = (posts.find((post) => post.id === task.threadId)?.threads ?? []).filter((thread) => thread.lines === undefined);
    const assignee = task.assignee;
    const picked = assignee === undefined
        ? [...sessions].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
        : sessions.find((thread) => thread.instanceId === assignee.instanceId);

    return picked === undefined ? { kind: "content" } : { kind: "thread", sessionId: picked.sessionId, threadId: task.threadId, agent: picked.name };
};

/** 그 스레드가 작업 스레드면 그 작업. 「세션」 탭에서 연 세션의 머리에 작업을 세울 때 찾는다 */
export const taskOfThread = <T extends Pick<Task, "threadId">>(tasks: ReadonlyArray<T>, threadId: string | undefined): T | undefined =>
    (threadId === undefined ? undefined : tasks.find((task) => task.threadId === threadId));
