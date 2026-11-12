"use client";

import { shownTodos, type Todo } from "@os-playground/session";
import { Check, Circle, CircleDashed } from "@os-playground/ui/icons";

/**
 * 「계획」 사이드 패널. 실물 앱을 따른다(화면 사진, 2026-11-05): 가운데 기둥에 흐린 머리말 「작업」을 두고 그 아래 작업 목록을 세운다.
 *
 * ⚠ 끝난 작업은 ✓ 와 함께 줄을 긋고 흐리게, 진행 중인 작업은 점선 동그라미와 보통 글씨로, 남은 작업은 빈 동그라미와 흐린 글씨로 그린다.
 * ⚠ 대화 안의 작업 카드는 이 목록을 쓰지 않는다. 그 카드는 `transcript` 가 따로 그린다.
 */
function TaskList({ todos }: { readonly todos: ReadonlyArray<Todo> })
{
    return (
        <ul className="flex flex-col gap-2">
            {shownTodos(todos).map((todo, index) => (
                <li key={todo.id ?? index} data-status={todo.status} className="flex items-start gap-2.5">
                    {todo.status === "completed"
                        ? <Check className="mt-px size-4 shrink-0 text-muted-foreground" aria-label="끝남" role="img" />
                        : todo.status === "in_progress"
                            ? <CircleDashed className="mt-px size-4 shrink-0 text-foreground" aria-label="진행 중" role="img" />
                            : <Circle className="mt-px size-4 shrink-0 text-muted-foreground" aria-label="남음" role="img" />}
                    <span className={todo.status === "completed" ? "text-muted-foreground line-through" : todo.status === "in_progress" ? "" : "text-muted-foreground"}>{todo.content}</span>
                </li>
            ))}
        </ul>
    );
}

export function PlanPanel({ todos }: { readonly todos: ReadonlyArray<Todo> })
{
    return (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-3 px-6 py-6 text-[length:var(--ui-text-md)]">
            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">작업</span>
            {shownTodos(todos).length === 0
                ? <p className="text-muted-foreground">에이전트가 작업 목록을 만들면 여기에 표시돼요.</p>
                : <TaskList todos={todos} />}
        </div>
    );
}
