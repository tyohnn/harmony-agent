"use client";

import { useState, type ReactNode } from "react";

import type { BackgroundRow } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { ChevronRight, Trash } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { taskDuration } from "@/lib/duration";

import { useNow } from "./useNow";

/**
 * 백그라운드 작업 곁칸. 실물 앱을 따른다(화면 사진, 2026-11-05): 「실행 중 N」 · 「완료 N」 묶음 아래 옅은 카드 줄이 서고,
 * 줄마다 이름과 걸린 시간을 적는다. 줄을 펴면 명령과 출력이 고정폭 글씨로 선다.
 *
 * ⚠ 줄은 `backgroundRows`(`packages/session`)가 사건에서 짓는다. 시각은 사건의 `at`(세션을 연 때부터 지난 ms)이다.
 * ⚠ 도는 줄의 걸린 시간은 1초마다 다시 잰다. 지금 시각은 효과 안에서 읽고(`useNow`), 세션을 연 시각(`origin`)을 빼 사건의 시계로 옮긴다.
 * ⚠ 「완료한 작업 지우기」는 이 화면에서만 줄을 숨긴다. 머리의 단추는 `ClearDoneButton` 이고, 숨긴 줄은 세션 화면이 들고 있다.
 */
function Triangle({ open, hidden = false }: { readonly open: boolean; readonly hidden?: boolean })
{
    // ⚠ 글자 「▸」는 이 글꼴에서 점처럼 작게 그려져 셰브런 아이콘으로 그린다
    return <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open ? "rotate-90" : "", hidden ? "invisible" : "")} />;
}

function Row({ row, now, origin }: { readonly row: BackgroundRow; readonly now?: number; readonly origin?: number })
{
    const [open, setOpen] = useState(false);
    const took = row.endedAt !== undefined
        ? taskDuration(row.endedAt - row.startedAt)
        : now === undefined || origin === undefined ? undefined : taskDuration(now - origin - row.startedAt);
    const details: ReactNode = row.command === undefined && row.output === undefined && row.subagentType === undefined
        ? null
        : (
            <div className="flex flex-col gap-2 px-2.5 pb-2.5 pl-8">
                {row.subagentType === undefined ? null : <p className="text-muted-foreground">{row.subagentType}</p>}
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
            {row.status === "failed" ? <span className="shrink-0 text-destructive">실패</span> : null}
            {row.status === "stopped" ? <span className="shrink-0 text-muted-foreground">멈춤</span> : null}
            {took === undefined ? null : <span className="shrink-0 text-muted-foreground tabular-nums">{took}</span>}
        </>
    );

    return (
        <li data-status={row.status} className="rounded-md bg-muted/50">
            {details === null
                ? <div className="flex items-center gap-2 px-2.5 py-2">{line}</div>
                : <button type="button" aria-expanded={open} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left hover:bg-muted" onClick={() => setOpen((current) => !current)}>{line}</button>}
            {open ? details : null}
        </li>
    );
}

function Group({ title, rows, now, origin }: { readonly title: string; readonly rows: ReadonlyArray<BackgroundRow>; readonly now?: number; readonly origin?: number })
{
    const [open, setOpen] = useState(true);

    return (
        <div className="flex flex-col gap-1.5">
            <button type="button" aria-expanded={open} className="flex w-fit items-center gap-1.5 text-muted-foreground hover:text-foreground" onClick={() => setOpen((current) => !current)}>
                <Triangle open={open} />
                <span>{title}</span>{" "}<span className="tabular-nums">{rows.length}</span>
            </button>
            {open && rows.length > 0
                ? <ul className="flex flex-col gap-1.5">{rows.map((row) => <Row key={row.id} row={row} {...(now === undefined ? {} : { now })} {...(origin === undefined ? {} : { origin })} />)}</ul>
                : null}
        </div>
    );
}

/** 머리의 「완료한 작업 지우기」. 숨길 줄이 없으면 잠근다 */
export function ClearDoneButton({ disabled, onClear }: { readonly disabled: boolean; readonly onClear: () => void })
{
    return (
        <Button variant="ghost" size="icon-sm" aria-label="완료한 작업 지우기" disabled={disabled} onClick={onClear}>
            <Trash aria-hidden />
        </Button>
    );
}

/** `origin` 은 세션을 연 시각(이 브라우저의 시계, ms)이다. 모르면 도는 줄의 걸린 시간을 적지 않는다 */
export function BackgroundPanel({ running, done, origin }: { readonly running: ReadonlyArray<BackgroundRow>; readonly done: ReadonlyArray<BackgroundRow>; readonly origin?: number })
{
    const now = useNow(1000, running.length > 0);
    const clock = { ...(now === undefined ? {} : { now }), ...(origin === undefined ? {} : { origin }) };

    return (
        <div className="flex flex-col gap-5 px-3 py-3 text-[length:var(--ui-text-sm)]">
            <Group title="실행 중" rows={running} {...clock} />
            <Group title="완료" rows={done} {...clock} />
        </div>
    );
}
