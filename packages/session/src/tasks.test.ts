import { describe, expect, it } from "vitest";

import { nextTodos, planSnapshot, shownTodos, todosOf, type Todo } from "./tasks";

describe("작업 목록", () =>
{
    it("TodoWrite 는 목록 전체를 그 입력으로 바꾸고, 모양이 다른 줄은 건너뛴다", () =>
    {
        const before: ReadonlyArray<Todo> = [{ content: "지난 일", status: "completed" }];
        const input = { todos: [{ content: "README 고치기", status: "in_progress", activeForm: "README 고치는 중" }, { content: 3 }] };

        expect(nextTodos(before, "TodoWrite", input)).toEqual([{ content: "README 고치기", status: "in_progress", activeForm: "README 고치는 중" }]);
        expect(todosOf({ todos: "아님" })).toEqual([]);
    });

    it("TaskCreate 는 작업을 하나 더하고, 번호는 세션 안에서 1 부터 차례로 붙는다", () =>
    {
        const one = nextTodos([], "TaskCreate", { subject: "커널 고치기", description: "…", activeForm: "커널 고치는 중" });
        const two = nextTodos(one, "TaskCreate", { subject: "창 고치기", description: "…" });

        expect(two).toEqual([
            { id: "1", content: "커널 고치기", status: "pending", activeForm: "커널 고치는 중" },
            { id: "2", content: "창 고치기", status: "pending" },
        ]);
        expect(nextTodos(two, "TaskCreate", { description: "제목 없음" })).toBe(two);
    });

    it("TaskUpdate 는 그 번호의 작업만 고치고, 삭제한 작업은 목록에 보이지 않지만 번호는 다시 쓰지 않는다", () =>
    {
        const created = nextTodos(nextTodos([], "TaskCreate", { subject: "가", description: "" }), "TaskCreate", { subject: "나", description: "" });
        const started = nextTodos(created, "TaskUpdate", { taskId: "1", status: "in_progress", activeForm: "가 하는 중" });
        const deleted = nextTodos(started, "TaskUpdate", { taskId: "2", status: "deleted" });
        const third = nextTodos(deleted, "TaskCreate", { subject: "다", description: "" });

        expect(shownTodos(third)).toEqual([
            { id: "1", content: "가", status: "in_progress", activeForm: "가 하는 중" },
            { id: "3", content: "다", status: "pending" },
        ]);
        expect(nextTodos(created, "TaskUpdate", { taskId: "9", status: "completed" })).toEqual(created);
    });

    it("작업 목록을 고치지 않는 도구는 목록을 그대로 둔다", () =>
    {
        const todos: ReadonlyArray<Todo> = [{ id: "1", content: "가", status: "pending" }];

        expect(nextTodos(todos, "Read", { file_path: "/w/a" })).toBe(todos);
    });
});

describe("작업 카드", () =>
{
    const todo = (id: string, status: string): Todo => ({ id, content: `작업 ${id}`, status });

    it("마지막으로 끝낸 작업과 진행 중인 작업을 목록의 차례대로 보인다", () =>
    {
        const todos = [todo("1", "completed"), todo("2", "completed"), todo("3", "in_progress"), todo("4", "pending")];

        expect(planSnapshot(todos).map((shown) => shown.id)).toEqual(["2", "3"]);
    });

    it("진행 중인 작업이 셋을 넘으면 진행 중인 작업만 셋까지 보인다", () =>
    {
        const todos = [todo("1", "completed"), todo("2", "in_progress"), todo("3", "in_progress"), todo("4", "in_progress"), todo("5", "in_progress")];

        expect(planSnapshot(todos).map((shown) => shown.id)).toEqual(["2", "3", "4"]);
    });

    it("진행 중인 작업이 없으면 마지막으로 끝낸 작업과 다음에 할 작업을 보이고, 삭제한 작업은 세지 않는다", () =>
    {
        const todos = [todo("1", "completed"), todo("2", "deleted"), todo("3", "pending"), todo("4", "pending")];

        expect(planSnapshot(todos).map((shown) => shown.id)).toEqual(["1", "3"]);
        expect(planSnapshot([todo("1", "completed"), todo("2", "completed")]).map((shown) => shown.id)).toEqual(["2"]);
        expect(planSnapshot([])).toEqual([]);
    });
});
