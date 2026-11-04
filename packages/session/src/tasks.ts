/**
 * 에이전트의 작업 목록. 실물 앱의 「계획」 곁칸과 대화 안의 작업 카드가 이것을 그린다(화면 사진, 2026-11-04).
 *
 * ⚠ **목록을 고치는 도구는 두 벌이다.** 예전 도구 `TodoWrite` 는 목록 전체를 한 번에 보내고, 지금 도구 `TaskCreate` ·
 *    `TaskUpdate` 는 작업을 하나씩 만들고 고친다. 둘 다 받는다.
 * ⚠ `TaskCreate` 의 번호는 세션 안에서 1 부터 차례로 붙는다고 보고 매긴다. 도구의 답을 읽어 번호를 확인하지 않는다.
 *    실물 녹취로 확인하기 전까지는 추측이다(`docs/findings.md`).
 * ⚠ 지운 작업(`deleted`)은 목록에 남겨 두고 보일 때만 뺀다. 남겨 두어야 다음 번호를 다시 쓰지 않는다.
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

/** 화면에 보일 작업. 지운 작업을 뺀다 */
export const shownTodos = (todos: ReadonlyArray<Todo>): ReadonlyArray<Todo> => todos.filter((todo) => todo.status !== "deleted");
