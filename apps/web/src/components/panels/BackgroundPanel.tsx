"use client";

import { useState, type ReactNode } from "react";

import type { BackgroundRow } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { ChevronRight, Square, Trash } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { childTasks, type ChildTasks } from "@/lib/background";
import { taskDuration } from "@/lib/duration";
import { useNow } from "@/lib/useNow";

/**
 * 백그라운드 작업 사이드 패널. 실물 앱을 따른다(화면 사진, 2026-11-05): 「실행 중 N」 · 「완료 N」 묶음 아래 옅은 카드 줄이 서고,
 * 줄마다 이름과 걸린 시간을 적는다. 명령 · 작업의 줄을 펴면 명령과 출력이 고정폭 글씨로 선다.
 *
 * ⚠ **하위 에이전트는 한 줄이다.** 셰브런 · 이름 · 작은 › · 걸린 시간 · 멈추기(■)가 서고, 그 아래에 그 에이전트가 띄운 작업이
 *    「작업 24개 1개 실패」 아코디언으로 접힌다. 아코디언 안에는 실행되는 작업(저마다 ■) · 실패한 작업 · 「종료됨 21개」 아코디언이 선다.
 *    이름이나 › 를 누르면 사이드 패널 안에서 그 에이전트의 페이지로 한 겹 들어간다(`onOpenAgent`, `SubagentPage`).
 * ⚠ 줄은 `backgroundRows`(`packages/session`)가 이벤트에서 짓는다. 시각은 이벤트의 `at`(세션을 연 때부터 지난 ms)이다.
 * ⚠ 실행되는 줄의 걸린 시간은 1초마다 다시 잰다. 지금 시각은 효과 안에서 읽고(`useNow`), 세션을 연 시각(`origin`)을 빼 이벤트의 시계로 옮긴다.
 * ⚠ 「완료한 작업 삭제」는 이 화면에서만 줄을 숨긴다. 머리의 단추는 `ClearDoneButton` 이고, 숨긴 줄은 세션 화면이 들고 있다.
 * ⚠ 멈추기는 커널에 맡긴다(`onStop`). 주지 않으면(다른 사람이 만든 프로젝트의 세션, 2026-11-18) ■ 를 세우지 않는다. 멈춘 작업은 이벤트로 끝나 「완료」로 옮겨 가므로 여기서 줄을 고치지 않는다.
 *    커널은 SDK 의 작업 번호나 그 작업을 띄운 도구 호출의 번호로 멈추므로 백그라운드 작업과 하위 에이전트의 줄은 `id` 를 그대로 넘긴다.
 *    앞에서 실행되는 셸 명령(`command`)은 SDK 의 작업이 아니라 멈출 수 없으므로 ■ 를 세우지 않는다. 그 명령은 입력칸의 멈추기가 차례째 멈춘다.
 */
interface PanelEnv
{
    readonly now?: number;
    readonly origin?: number;
    readonly onStop?: (taskId: string) => Promise<boolean>;
    readonly onOpenAgent: (id: string) => void;
}

function Triangle({ open, hidden = false }: { readonly open: boolean; readonly hidden?: boolean })
{
    // ⚠ 글자 「▸」는 이 글꼴에서 점처럼 작게 그려져 셰브런 아이콘으로 그린다
    return <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open ? "rotate-90" : "", hidden ? "invisible" : "")} />;
}

const tookOf = (row: BackgroundRow, env: PanelEnv): string | undefined =>
{
    if (row.endedAt !== undefined)
    {
        return taskDuration(row.endedAt - row.startedAt);
    }

    return env.now === undefined || env.origin === undefined ? undefined : taskDuration(env.now - env.origin - row.startedAt);
};

/** 줄 끝의 처지. 실패한 줄은 걸린 시간 대신 빨간 「실패」를 적는다(화면 사진) */
function Tail({ row, env }: { readonly row: BackgroundRow; readonly env: PanelEnv })
{
    if (row.status === "failed")
    {
        return <span className="shrink-0 text-destructive">실패</span>;
    }

    const took = tookOf(row, env);

    return (
        <>
            {row.status === "stopped" ? <span className="shrink-0 text-muted-foreground">멈춤</span> : null}
            {took === undefined ? null : <span className="shrink-0 text-muted-foreground tabular-nums">{took}</span>}
        </>
    );
}

/** 실행되는 줄의 멈추기. 둥근 네모 안의 ■ 다 */
function StopButton({ id, onStop }: { readonly id: string; readonly onStop: (taskId: string) => Promise<boolean> })
{
    const [pending, setPending] = useState(false);

    return (
        <Button
            variant="outline"
            size="icon-xs"
            aria-label="작업 멈추기"
            disabled={pending}
            className="shrink-0 rounded-md"
            onClick={() =>
            {
                setPending(true);
                void onStop(id).finally(() => setPending(false));
            }}
        >
            <Square aria-hidden className="size-2.5 fill-current" />
        </Button>
    );
}

/**
 * 명령 · 작업의 줄. 펴면 명령과 출력이 선다. `nested` 는 하위 에이전트의 아코디언 안에 서는 줄이라 바탕 없이 그린다.
 */
function TaskRow({ row, env, nested = false }: { readonly row: BackgroundRow; readonly env: PanelEnv; readonly nested?: boolean })
{
    const [open, setOpen] = useState(false);
    const details: ReactNode = row.command === undefined && row.output === undefined
        ? null
        : (
            <div className="flex flex-col gap-2 px-2.5 pb-2.5 pl-8">
                {row.command === undefined ? null : <pre className="whitespace-pre-wrap break-all font-mono text-[length:var(--ui-text-xs)]">{row.command}</pre>}
                {row.output === undefined || row.output === ""
                    ? null
                    : <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-background/60 p-2 font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{row.output}</pre>}
            </div>
        );
    const line = (
        <>
            <Triangle open={open} hidden={details === null} />
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            <Tail row={row} env={env} />
        </>
    );
    const running = row.status === "running" && row.kind !== "command";
    // ⚠ 멈출 수 있는 실행되는 줄은 멈추기 단추가 오른쪽에 붙으므로 걸린 시간과 단추 사이를 하위 에이전트 줄과 같은 8px 로 맞춘다
    const lineClass = cn("flex min-w-0 flex-1 items-center gap-2 rounded-md pl-2.5", running ? "pr-1" : "pr-2.5", nested ? "py-1.5" : "py-2");

    return (
        <li data-status={row.status} className={nested ? "" : "rounded-md bg-muted/50"}>
            <div className="flex items-center gap-1">
                {details === null
                    ? <div className={lineClass}>{line}</div>
                    : <button type="button" aria-expanded={open} className={cn(lineClass, "text-left hover:bg-muted")} onClick={() => setOpen((current) => !current)}>{line}</button>}
                {running && env.onStop !== undefined ? <span className="pr-1.5"><StopButton id={row.id} onStop={env.onStop} /></span> : null}
            </div>
            {open ? details : null}
        </li>
    );
}

/** 「▸ 종료됨 21개」. 하위 에이전트의 끝난 작업을 한 번 더 접는다 */
function EndedFold({ rows, env }: { readonly rows: ReadonlyArray<BackgroundRow>; readonly env: PanelEnv })
{
    const [open, setOpen] = useState(false);

    return (
        <li className="flex flex-col gap-1">
            <button type="button" aria-expanded={open} className="flex w-fit items-center gap-2 rounded-md px-2.5 py-1.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen((current) => !current)}>
                <Triangle open={open} />
                <span>종료됨 <span className="tabular-nums">{rows.length}</span>개</span>
            </button>
            {open ? <ul className="flex flex-col gap-0.5 pl-6">{rows.map((row) => <TaskRow key={row.id} row={row} env={env} nested />)}</ul> : null}
        </li>
    );
}

/** 하위 에이전트 줄 아래의 「작업 24개 1개 실패」 아코디언. 처음에는 펴 둔다(화면 사진) */
function ChildTaskList({ tasks, env }: { readonly tasks: ChildTasks; readonly env: PanelEnv })
{
    const [open, setOpen] = useState(true);

    return (
        <div data-slot="agent-tasks" className="flex flex-col gap-0.5 pb-2 pl-6">
            <button type="button" aria-expanded={open} className="flex w-fit items-center gap-2 rounded-md px-2.5 py-1.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen((current) => !current)}>
                <Triangle open={open} />
                <span>{tasks.label}</span>
                {tasks.failedLabel === undefined ? null : <span className="text-destructive">{tasks.failedLabel}</span>}
            </button>
            {open
                ? (
                    <ul className="flex flex-col gap-0.5">
                        {[...tasks.running, ...tasks.failed].map((row) => <TaskRow key={row.id} row={row} env={env} nested />)}
                        {tasks.ended.length === 0 ? null : <EndedFold rows={tasks.ended} env={env} />}
                    </ul>
                )
                : null}
        </div>
    );
}

/**
 * 하위 에이전트의 줄. 셰브런은 작업 아코디언을 여닫고, 이름과 › 는 그 에이전트의 페이지로 들어간다.
 *
 * ⚠ 셰브런과 이름은 다른 단추다. 한 단추에 두 일을 맡기면 「펴려고 눌렀는데 페이지가 바뀌는」 일이 생긴다.
 * ⚠ 띄운 작업이 없으면 셰브런 자리만 비워 두어 이름이 다른 줄과 같은 자리에서 시작한다.
 */
function AgentRow({ row, env }: { readonly row: BackgroundRow; readonly env: PanelEnv })
{
    const tasks = childTasks(row.children);
    const [open, setOpen] = useState(row.status === "running");

    return (
        <li data-status={row.status} data-kind="agent" className="rounded-md bg-muted/50">
            <div className="flex items-center py-1 pr-1.5 pl-1.5">
                {tasks === undefined
                    ? <span className="p-1"><Triangle open={false} hidden /></span>
                    : (
                        <button type="button" aria-expanded={open} aria-label={open ? "작업 접기" : "작업 펼치기"} className="rounded p-1 hover:bg-muted" onClick={() => setOpen((current) => !current)}>
                            <Triangle open={open} />
                        </button>
                    )}
                <button type="button" className="flex min-w-0 items-center gap-1 rounded px-1 py-1 text-left hover:bg-muted" onClick={() => env.onOpenAgent(row.id)}>
                    <span className="truncate">{row.label}</span>
                    <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                </button>
                <span className={cn("ml-auto flex shrink-0 items-center gap-2 pl-2", row.status === "running" ? "" : "pr-1")}>
                    <Tail row={row} env={env} />
                    {row.status === "running" && env.onStop !== undefined ? <StopButton id={row.id} onStop={env.onStop} /> : null}
                </span>
            </div>
            {open && tasks !== undefined ? <ChildTaskList tasks={tasks} env={env} /> : null}
        </li>
    );
}

function Group({ title, rows, env }: { readonly title: string; readonly rows: ReadonlyArray<BackgroundRow>; readonly env: PanelEnv })
{
    const [open, setOpen] = useState(true);

    return (
        <div className="flex flex-col gap-1.5">
            <button type="button" aria-expanded={open} className="flex w-fit items-center gap-1.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen((current) => !current)}>
                <Triangle open={open} />
                <span>{title}</span>{" "}<span className="tabular-nums">{rows.length}</span>
            </button>
            {open && rows.length > 0
                ? <ul className="flex flex-col gap-1.5">{rows.map((row) => (row.kind === "agent" ? <AgentRow key={row.id} row={row} env={env} /> : <TaskRow key={row.id} row={row} env={env} />))}</ul>
                : null}
        </div>
    );
}

/** 머리의 「완료한 작업 삭제」. 숨길 줄이 없으면 잠근다 */
export function ClearDoneButton({ disabled, onClear }: { readonly disabled: boolean; readonly onClear: () => void })
{
    return (
        <Button variant="ghost" size="icon-sm" aria-label="완료한 작업 삭제" disabled={disabled} onClick={onClear}>
            <Trash aria-hidden />
        </Button>
    );
}

/** `origin` 은 세션을 연 시각(이 브라우저의 시계, ms)이다. 모르면 실행되는 줄의 걸린 시간을 적지 않는다 */
export function BackgroundPanel({ running, done, origin, onStop, onOpenAgent }: {
    readonly running: ReadonlyArray<BackgroundRow>;
    readonly done: ReadonlyArray<BackgroundRow>;
    readonly origin?: number;
    readonly onStop?: (taskId: string) => Promise<boolean>;
    readonly onOpenAgent: (id: string) => void;
})
{
    // ⚠ 끝난 하위 에이전트가 띄운 작업이 아직 실행될 수 있어 그 줄도 센다
    const ticking = running.length > 0 || done.some((row) => (row.children?.running.length ?? 0) > 0);
    const now = useNow(1000, ticking);
    const env: PanelEnv = { ...(now === undefined ? {} : { now }), ...(origin === undefined ? {} : { origin }), ...(onStop === undefined ? {} : { onStop }), onOpenAgent };

    return (
        <div className="flex flex-col gap-5 px-3 py-3 text-[length:var(--ui-text-sm)]">
            <Group title="실행 중" rows={running} env={env} />
            <Group title="완료" rows={done} env={env} />
        </div>
    );
}
