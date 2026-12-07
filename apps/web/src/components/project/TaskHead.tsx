"use client";

import { useState, useTransition } from "react";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Input } from "@os-playground/ui/components/input";
import { MoreHorizontal } from "@os-playground/ui/icons";

import { actOnTaskAction } from "@/app/(app)/_lib/boardActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { actorName, taskBadge, taskHandles, type BoardTask, type TaskHandle } from "@/lib/board";

/**
 * 스레드 패널 맨 위의 작업 머리(2026-11-23, 보드 4단계). 상태 · 담당자 · 막힘의 이유와, 사람이 할 수 있는 동작(손잡이)이 선다.
 * 작업 스레드를 열었을 때와 스레드 없는 작업의 내용을 열었을 때 모두 이 머리가 맨 위다. 작업이 아닌 스레드에는 서지 않는다.
 *
 * ⚠ 손잡이는 `taskHandles`(도메인의 `transition`)가 정하고, 보기만 하는 사람에게는 서지 않는다(`editable`). 바꾸기는 Server Action 이고 끝나면 서버가 다시 그린다.
 * ⚠ 완료하기는 결과 한 줄을, 답하기(답이 필요한 막힘)는 담당자에게 갈 답을 머리 안의 칸에서 묻는다. 답은 비워도 된다(담당자가 「막힘이 풀렸어요」를 받는다).
 */
export function TaskHead({ projectId, task, tasks, names, editable }: {
    readonly projectId: string;
    readonly task: BoardTask;
    readonly tasks: ReadonlyArray<BoardTask>;
    readonly names: Readonly<Record<string, string>>;
    readonly editable: boolean;
})
{
    const badge = taskBadge(task);
    const assignee = actorName(task.assignee, names);
    const handles = taskHandles(task, tasks, editable);
    const primary = handles.primary;
    const [asking, setAsking] = useState<TaskHandle | null>(null);
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, startAct] = useTransition();

    const act = (handle: TaskHandle, written?: string): void =>
        startAct(async () =>
        {
            setError(null);

            const extra = written === undefined || written.trim() === "" ? {} : handle.ask === "answer" ? { answer: written } : { result: written };
            const sent = await actOnTaskAction(projectId, { task: task.id, action: handle.kind, ...extra });

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setAsking(null);
            setText("");
        });
    const press = (handle: TaskHandle): void =>
    {
        if (handle.ask === undefined)
        {
            act(handle);

            return;
        }

        setAsking(handle);
        setText("");
    };

    return (
        <div data-slot="task-head" className="flex shrink-0 flex-col gap-2 border-b border-border px-4 py-3">
            <div className="flex min-w-0 items-center gap-2 text-[length:var(--ui-text-sm)]">
                <StatusBadge tone={badge.tone} label={badge.label} />
                <span className="truncate text-muted-foreground">{assignee === undefined ? "담당자 없음" : `담당 · ${assignee}`}</span>
                {handles.primary === undefined && handles.more.length === 0
                    ? null
                    : (
                        <span className="ml-auto flex shrink-0 items-center gap-1">
                            {primary === undefined ? null : <Button size="sm" disabled={pending} onClick={() => press(primary)}>{primary.label}</Button>}
                            {handles.more.length === 0
                                ? null
                                : (
                                    <DropdownMenu>
                                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="작업 메뉴" disabled={pending} />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="min-w-36">
                                            {handles.more.map((handle) => <DropdownMenuItem key={handle.kind} onClick={() => press(handle)}>{handle.label}</DropdownMenuItem>)}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                )}
                        </span>
                    )}
            </div>
            {task.block === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-warning">{badge.note} · {task.block.reason}</p>}
            {(task.waitingOn?.length ?? 0) > 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">앞선 작업 {task.waitingOn?.length}개를 기다려요</p> : null}
            {asking === null
                ? null
                : (
                    <form
                        className="flex items-center gap-1.5"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            act(asking, text);
                        }}
                    >
                        <Input
                            aria-label={asking.ask === "result" ? "결과 한 줄" : "답(선택)"}
                            placeholder={asking.ask === "result" ? "예: 초안을 올렸어요" : "답(선택)"}
                            value={text}
                            maxLength={2000}
                            autoFocus
                            onChange={(event) => setText(event.target.value)}
                        />
                        <Button type="submit" size="sm" disabled={pending || (asking.ask === "result" && text.trim() === "")}>{asking.label}</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>닫기</Button>
                    </form>
                )}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </div>
    );
}
