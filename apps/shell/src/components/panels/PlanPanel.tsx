"use client";

import { shownTodos, type BackgroundTask, type Todo } from "@os-playground/session";
import { Check, Loader } from "@os-playground/ui/icons";

/**
 * 작업 목록과 백그라운드 작업. 실물 앱의 「계획」 곁칸과 대화 안의 작업 카드를 따른다(화면 사진, 2026-11-04).
 *
 * ⚠ 끝난 작업은 ✓ 와 함께 줄을 긋고, 진행 중인 작업은 도는 표시를, 남은 작업은 빈 동그라미를 단다.
 * ⚠ 「계획」 곁칸의 머리말은 「작업」이다. 대화 안의 카드는 머리말 없이 같은 목록만 보인다.
 */
export function TaskList({ todos }: { readonly todos: ReadonlyArray<Todo> })
{
    return (
        <ul className="flex flex-col gap-2">
            {shownTodos(todos).map((todo, index) => (
                <li key={todo.id ?? index} data-status={todo.status} className="flex items-start gap-2">
                    {todo.status === "completed"
                        ? <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="끝남" />
                        : todo.status === "in_progress"
                            ? <Loader className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" aria-label="진행 중" />
                            : <span aria-label="남음" role="img" className="mt-0.5 size-4 shrink-0 rounded-full border border-muted-foreground" />}
                    <span className={todo.status === "completed" ? "text-muted-foreground line-through" : ""}>{todo.content}</span>
                </li>
            ))}
        </ul>
    );
}

export function PlanPanel({ todos }: { readonly todos: ReadonlyArray<Todo> })
{
    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-6 py-6 text-[length:var(--ui-text-sm)]">
            <span className="text-muted-foreground">작업</span>
            {shownTodos(todos).length === 0
                ? <p className="text-muted-foreground">에이전트가 작업 목록을 만들면 여기에 표시돼요.</p>
                : <TaskList todos={todos} />}
        </div>
    );
}

const TASK_TYPE: Readonly<Record<string, string>> = {
    local_bash: "명령",
    local_agent: "에이전트",
    monitor: "감시",
    local_workflow: "워크플로",
    mcp_task: "커넥터",
};

export function BackgroundPanel({ tasks }: { readonly tasks: ReadonlyArray<BackgroundTask> })
{
    return (
        <div className="flex flex-col gap-2 px-4 py-4 text-[length:var(--ui-text-sm)]">
            {tasks.length === 0
                ? <p className="py-4 text-center text-muted-foreground">돌고 있는 백그라운드 작업이 없어요.</p>
                : (
                    <ul className="flex flex-col gap-2">
                        {tasks.map((task) => (
                            <li key={task.id} className="flex items-center gap-2">
                                <Loader className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
                                <span className="min-w-0 flex-1 truncate">{task.description}</span>
                                <span className="shrink-0 text-[length:var(--ui-text-xs)] text-muted-foreground">{task.subagentType ?? TASK_TYPE[task.type] ?? task.type}</span>
                            </li>
                        ))}
                    </ul>
                )}
        </div>
    );
}
