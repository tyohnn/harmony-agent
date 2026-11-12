/**
 * 에이전트의 작업 목록. 실물 앱의 「계획」 사이드 패널과 대화 안의 작업 카드가 이것을 그린다(화면 사진, 2026-11-04).
 *
 * ⚠ **목록을 고치는 도구는 두 벌이다.** 예전 도구 `TodoWrite` 는 목록 전체를 한 번에 보내고, 지금 도구 `TaskCreate` ·
 *    `TaskUpdate` 는 작업을 하나씩 만들고 고친다. 둘 다 받는다.
 * ⚠ `TaskCreate` 의 번호는 세션 안에서 1 부터 차례로 붙는다고 보고 매긴다. 도구의 답을 읽어 번호를 확인하지 않는다.
 *    번호의 차례는 테이프 `recordings/task-tools` 로 확인했다(`Task #1 created successfully: …`, `docs/findings.md`).
 * ⚠ 삭제한 작업(`deleted`)은 목록에 남겨 두고 보일 때만 뺀다. 남겨 두어야 다음 번호를 다시 쓰지 않는다.
 */
export interface Todo
{
    readonly id?: string;
    readonly content: string;
    readonly status: string;
    readonly activeForm?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const activeFormOf = (input: Readonly<Record<string, unknown>>): { activeForm?: string } =>
    typeof input["activeForm"] === "string" ? { activeForm: input["activeForm"] } : {};

/** TodoWrite 의 입력에서 할 일을 꺼낸다. 모양이 다른 줄은 건너뛴다 */
export const todosOf = (input: Readonly<Record<string, unknown>>): ReadonlyArray<Todo> =>
{
    const todos = input["todos"];

    if (!Array.isArray(todos))
    {
        return [];
    }

    return todos.flatMap((todo): ReadonlyArray<Todo> =>
        isRecord(todo) && typeof todo.content === "string" && typeof todo.status === "string"
            ? [{ content: todo.content, status: todo.status, ...activeFormOf(todo) }]
            : []);
};

const created = (todos: ReadonlyArray<Todo>, input: Readonly<Record<string, unknown>>): ReadonlyArray<Todo> =>
{
    const subject = input["subject"];

    if (typeof subject !== "string")
    {
        return todos;
    }

    const id = String(todos.filter((todo) => todo.id !== undefined).length + 1);

    return [...todos, { id, content: subject, status: "pending", ...activeFormOf(input) }];
};

const updated = (todos: ReadonlyArray<Todo>, input: Readonly<Record<string, unknown>>): ReadonlyArray<Todo> =>
{
    const { taskId, status, subject } = input;

    return todos.map((todo) => (todo.id === taskId
        ? {
            ...todo,
            ...(typeof status === "string" ? { status } : {}),
            ...(typeof subject === "string" ? { content: subject } : {}),
            ...activeFormOf(input),
        }
        : todo));
};

/** 도구 호출 하나가 작업 목록을 어떻게 바꾸는지. 목록을 고치지 않는 도구면 목록을 그대로 돌려준다 */
export const nextTodos = (todos: ReadonlyArray<Todo>, name: string, input: Readonly<Record<string, unknown>>): ReadonlyArray<Todo> =>
{
    switch (name)
    {
        case "TodoWrite":
            return todosOf(input);
        case "TaskCreate":
            return created(todos, input);
        case "TaskUpdate":
            return updated(todos, input);
        default:
            return todos;
    }
};

/** 화면에 보일 작업. 삭제한 작업을 뺀다 */
export const shownTodos = (todos: ReadonlyArray<Todo>): ReadonlyArray<Todo> => todos.filter((todo) => todo.status !== "deleted");

/** 작업 카드가 보이는 줄의 수 */
export const PLAN_ROWS = 3;

/**
 * 도는 차례의 작업 카드에 보일 작업. 실물의 「마지막 메시지 이전의 플랜」 카드는 마지막으로 끝낸 작업과 진행 중인 작업 둘만
 * 보였다(화면 사진, 2026-11-05). 목록 전체는 「계획」 사이드 패널이 보인다.
 *
 * ⚠ 진행 중인 작업이 먼저다. `PLAN_ROWS` 까지 보이고, 자리가 남으면 마지막으로 끝낸 작업을 함께 보인다. 차례는 목록의 차례다.
 * ⚠ 진행 중인 작업이 없으면 다음에 할 작업(남은 작업의 첫째)을 대신 보인다. 사진에 없는 갈래라 추측이다.
 * ⚠ 작업을 끝낸 시각은 적지 않으므로 「마지막으로 끝낸 작업」은 목록에서 맨 뒤에 있는 끝낸 작업이다. 작업은 대개 목록의
 *    차례대로 끝난다.
 */
export const planSnapshot = (todos: ReadonlyArray<Todo>): ReadonlyArray<Todo> =>
{
    const shown = shownTodos(todos);
    const active = shown.filter((todo) => todo.status === "in_progress").slice(0, PLAN_ROWS);
    const current = active.length > 0 ? active : shown.filter((todo) => todo.status === "pending").slice(0, 1);
    const done = shown.filter((todo) => todo.status === "completed").at(-1);
    const picked = done !== undefined && current.length < PLAN_ROWS ? [done, ...current] : current;

    return shown.filter((todo) => picked.includes(todo));
};
