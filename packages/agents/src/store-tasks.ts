import type { Task, TaskPatch, TaskStatus } from "./task";
import type { Actor } from "./roster";

/**
 * Store 포트 가운데 프로젝트 보드의 작업(2026-11-20, `docs/research/프로젝트-보드-계획.md`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **누가 무엇을 할 수 있는지는 도메인(`task.ts`)이 판정한다.** DB 는 참조가 그 조직 · 그 프로젝트의 것인지, 줄의 모양(`soundTask`),
 *    깊이 4, 멱등 키, 버전 조건만 지킨다. 자식 15 · 프로젝트 300 · 동시 진행 3 · 고리는 커널이 쓰기 전에 도메인으로 본다.
 * ⚠ **바꾸는 쓰기는 버전을 1 올린다**(`updateTask` · `claimNextTask` · `setTaskNeeds`). 그래서 앞선 작업이 바뀐 뒤에 옛 버전으로 담당하면 충돌한다.
 * ⚠ 앞선 작업은 같은 프로젝트의 작업만 가리키고, 작업을 지우면 그 자식과 그 작업을 가리키는 앞선 작업의 줄이 함께 지워진다.
 */
export interface NewTask
{
    readonly id: string;
    readonly projectId: string;
    readonly parentId?: string;
    readonly title: string;
    readonly brief?: string;
    readonly candidateId?: string;
    readonly dueAt?: string;
    readonly needs?: ReadonlyArray<string>;
    /** 같은 이가 같은 키로 다시 만들면 처음 만든 작업을 돌려준다. 키는 (조직, 프로젝트)마다 하나다 */
    readonly idempotencyKey?: string;
    readonly createdBy: Actor;
    /** 만들기를 시킨 사람(사람 행위자이거나 그 턴의 사람, 3단계 리뷰). 줄에는 적지 않고 로그의 토픽(`onBehalfTopic`)에만 싣는다 */
    readonly onBehalfOf?: string;
    readonly now: string;
}

export interface TaskFilter
{
    readonly projectId?: string;
    /** 그 담당자의 작업(상태를 가리지 않는다). 동시 진행 수는 `activeCount` 로 센다 */
    readonly assignee?: Actor;
}

export type TaskUpdate =
    | { readonly kind: "updated"; readonly task: Task; readonly from: TaskStatus }
    | { readonly kind: "conflict"; readonly task: Task }
    | { readonly kind: "missing" }
    /** 담당자 · 담당 후보가 그 조직의 것이 아니거나, 고친 줄의 모양이 맞지 않는다(`sound`) */
    | { readonly kind: "invalid" };

export type TaskNeedsUpdate =
    /** `ready` 는 바꾼 뒤 그 작업이 담당할 수 있는 할 일인가(앞선 작업이 모두 완료) */
    | { readonly kind: "set"; readonly task: Task; readonly ready: boolean }
    | { readonly kind: "missing" }
    /** 앞선 작업이 같은 조직 · 같은 프로젝트의 다른 작업이 아니다 */
    | { readonly kind: "invalid" };

export interface TaskStore
{
    /**
     * 할 일로 만든다. 깊이는 부모에서 정하고, 차례는 형제의 맨 뒤다. 같은 멱등 키가 그 프로젝트에 있으면 아무것도 바꾸지 않고, 만든 이가 같을 때만 그 작업을 돌려준다(다르면 `undefined`).
     * 프로젝트 · 부모 · 앞선 작업 · 만든 이 · 담당 후보가 그 조직(부모와 앞선 작업은 그 프로젝트)의 것이 아니거나, 깊이가 4 를 넘거나, 번호가 이미 있으면 `undefined` 다
     */
    createTask(tenantId: string, task: NewTask): Promise<Task | undefined>;
    /** 만든 때 → 차례 → 번호 차례 */
    listTasks(tenantId: string, filter: TaskFilter): Promise<ReadonlyArray<Task>>;
    getTask(tenantId: string, id: string): Promise<Task | undefined>;
    /** 읽은 버전(`expected`)이 지금과 같을 때만 고침을 붙이고 버전을 올린다(`applyTask`). 어긋나면 아무것도 바꾸지 않고 지금 작업과 함께 충돌이다 */
    updateTask(tenantId: string, id: string, expected: number, patch: TaskPatch): Promise<TaskUpdate>;
    /**
     * 그 프로젝트의 준비된 할 일(앞선 작업이 모두 완료) 가운데 가장 오래된 것을 그 담당자로 진행 중으로 만든다. 다른 에이전트가 담당 후보인 작업은 건너뛴다(사람은 건너뛰지 않는다).
     * 함께 불러도 한 작업은 한 담당자에게만 간다. 없으면 `undefined` 다
     */
    claimNextTask(tenantId: string, projectId: string, assignee: Actor, now: string): Promise<Task | undefined>;
    /** 앞선 작업을 통째로 바꾼다(겹친 번호는 하나로, 번호 차례로) */
    setTaskNeeds(tenantId: string, id: string, needs: ReadonlyArray<string>, now: string): Promise<TaskNeedsUpdate>;
    /** 지운다. 자식과 앞선 작업의 줄도 함께 지워진다. 그 조직에 없으면 `false` 다 */
    deleteTask(tenantId: string, id: string): Promise<boolean>;
}

