"use client";

import { useState, useTransition } from "react";

import { TASK_LIMITS, TASK_TEXT_LIMITS } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";

import { createTaskAction } from "@/app/(app)/_lib/boardActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { boardRows, type BoardTask } from "@/lib/board";

/**
 * 작업 만들기(2026-11-23, 보드 4단계). 제목 · 브리프 · 부모 · 담당 후보를 받는다. 부모를 고르지 않으면 뿌리 작업이고, 담당 후보를 고르지 않으면
 * 프로젝트의 에이전트 누구든 담당할 수 있다. 판정(깊이 4 · 자식 15 · 프로젝트 300)은 창구가 도메인으로 하고 거절의 글을 그대로 보인다.
 *
 * ⚠ 부모 후보는 깊이 4 아래의 끝나지 않은 작업이다. 끝난 작업 아래에는 만들지 않는다(다시 열고 만든다).
 */
const ROOT = "";

export function TaskCreateDialog({ projectId, tasks, agents, parent, open, onOpenChange }: {
    readonly projectId: string;
    readonly tasks: ReadonlyArray<BoardTask>;
    /** 담당 후보로 고를 수 있는 이 프로젝트의 에이전트 */
    readonly agents: ReadonlyArray<{ readonly instanceId: string; readonly name: string }>;
    /** 처음 고른 부모. 없으면 뿌리 작업이다 */
    readonly parent: string | undefined;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    const [title, setTitle] = useState("");
    const [brief, setBrief] = useState("");
    const [chosenParent, setParent] = useState(parent ?? ROOT);
    const [candidate, setCandidate] = useState(ROOT);
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();
    // ⚠ 트리의 차례로 세우고 깊이만큼 들여 쓴다(선택 상자는 빈칸을 줄이므로 줄 바꿈 없는 빈칸을 쓴다)
    const parents = boardRows(tasks, new Set(tasks.map((task) => task.id)))
        .filter((row) => row.task.depth < TASK_LIMITS.depth && (row.task.status === "todo" || row.task.status === "in_progress" || row.task.status === "blocked"));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>새 작업</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();

                        startSaving(async () =>
                        {
                            setError(null);

                            const sent = await createTaskAction(projectId, {
                                title: title.trim(),
                                ...(brief.trim() === "" ? {} : { brief }),
                                ...(chosenParent === ROOT ? {} : { parent: chosenParent }),
                                ...(candidate === ROOT ? {} : { candidate }),
                            });

                            if (!sent.ok)
                            {
                                setError(sent.error);

                                return;
                            }

                            setTitle("");
                            setBrief("");
                            setCandidate(ROOT);
                            onOpenChange(false);
                        });
                    }}
                >
                    <Input aria-label="작업 제목" placeholder="예: 랜딩 카피 쓰기" value={title} maxLength={TASK_TEXT_LIMITS.title} autoFocus onChange={(event) => setTitle(event.target.value)} />
                    <Textarea aria-label="브리프" placeholder="무엇을 어떻게 하면 되는지 적어 주세요" value={brief} maxLength={TASK_TEXT_LIMITS.brief} rows={4} onChange={(event) => setBrief(event.target.value)} />
                    <label className="flex flex-col gap-1.5 text-[length:var(--ui-text-sm)]">
                        상위 작업
                        <NativeSelect value={chosenParent} onChange={(event) => setParent(event.target.value)}>
                            <NativeSelectOption value={ROOT}>없음</NativeSelectOption>
                            {parents.map((row) => <NativeSelectOption key={row.task.id} value={row.task.id}>{`${"\u00a0\u00a0".repeat(row.depth - 1)}${row.task.title}`}</NativeSelectOption>)}
                        </NativeSelect>
                    </label>
                    <label className="flex flex-col gap-1.5 text-[length:var(--ui-text-sm)]">
                        담당 후보
                        <NativeSelect value={candidate} onChange={(event) => setCandidate(event.target.value)}>
                            <NativeSelectOption value={ROOT}>누구나</NativeSelectOption>
                            {agents.map((agent) => <NativeSelectOption key={agent.instanceId} value={agent.instanceId}>{agent.name}</NativeSelectOption>)}
                        </NativeSelect>
                    </label>
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || title.trim() === ""}>만들기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
