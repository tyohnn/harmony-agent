"use client";

import { useState, type ReactNode } from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@os-playground/ui/components/input-group";
import { ChevronDown, CircleCheck, CircleDashed, Loader, MessageSquare, Search, TriangleAlert, X } from "@os-playground/ui/icons";

import { searchSessionGroups, type ProjectSessionGroups, type ProjectSessionRow, type SessionState } from "@/lib/projectSessions";

/**
 * 프로젝트 화면 오른쪽 「세션」 탭(2026-11-17). 프로젝트의 스레드 세션을 「내 답변 대기 중」 · 「진행 중」 · 「유휴」 · 「해결됨」으로 묶어 세운다(`projectSessionGroups`).
 * 줄을 누르면 오른쪽 칸이 그 세션의 대화가 된다(`onOpen`).
 *
 * ⚠ 줄은 상태 아이콘 · 제목(뿌리 메시지의 첫 줄) · 마지막 말 · 맡은 에이전트와 메시지 수다. 「해결됨」은 처음에 접어 둔다.
 * ⚠ 줄과 줄을 잇는 선은 상태 아이콘에서 아래로 내린다. 디자인 캔버스(「우리 조합」 A 프레임)의 모양이다.
 * ⚠ 맨 위에 「세션 검색」 칸이 선다(2026-12-09, 클로드 데스크톱 앱 Code 탭의 「스레드 검색」). 이미 읽은 줄을 화면에서 거르고 창구를 부르지 않는다(`searchSessionGroups`).
 */
const ICONS: Record<SessionState, ReactNode> = {
    waiting: <TriangleAlert aria-hidden className="size-4 text-[var(--chart-3)]" />,
    running: <Loader aria-hidden className="size-4 animate-spin text-[var(--chart-1)] motion-reduce:animate-none" />,
    idle: <CircleDashed aria-hidden className="size-4 text-muted-foreground" />,
    done: <CircleCheck aria-hidden className="size-4 text-muted-foreground" />,
};

const STATE_LABEL: Record<SessionState, string> = { waiting: "답을 기다려요", running: "실행 중", idle: "쉬는 중", done: "해결됨" };

function Row({ row, onOpen }: { readonly row: ProjectSessionRow; readonly onOpen: (sessionId: string) => void })
{
    return (
        <li>
            <button
                type="button"
                onClick={() => onOpen(row.sessionId)}
                aria-label={`${row.title}, ${row.agent}, ${STATE_LABEL[row.state]}`}
                className="relative flex w-full flex-col gap-0.5 rounded-[var(--surface-radius)] py-2 pr-2.5 pl-9 text-left outline-offset-2 transition-colors hover:bg-muted/40"
            >
                <span className="absolute top-2.5 left-2.5">{ICONS[row.state]}</span>
                <span aria-hidden className="absolute top-8 bottom-4 left-[17px] w-2.5 rounded-bl-md border-b border-l border-border" />
                <span className="truncate text-[length:var(--ui-text-sm)] font-medium text-card-foreground">{row.title}</span>
                <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.summary === "" ? "아직 답이 없어요" : row.summary}</span>
                <span className="mt-1.5 flex items-center gap-2.5 text-[length:var(--ui-text-xs)] text-sidebar-foreground">
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-[5px] bg-secondary text-[9px]">{row.agent.slice(0, 1)}</span>
                        <span className="truncate">{row.agent}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-muted-foreground"><MessageSquare aria-hidden className="size-3" />{row.said}</span>
                </span>
            </button>
        </li>
    );
}

function Group({ label, rows, folded, onOpen }: { readonly label: string; readonly rows: ReadonlyArray<ProjectSessionRow>; readonly folded?: boolean; readonly onOpen: (sessionId: string) => void })
{
    if (rows.length === 0)
    {
        return null;
    }

    return (
        <Collapsible defaultOpen={folded !== true}>
            <CollapsibleTrigger className="group/section flex h-6.5 items-center gap-1 px-1 text-[length:var(--ui-text-sm)] text-muted-foreground outline-offset-2">
                {label} · {rows.length}
                <ChevronDown aria-hidden className="size-3 -rotate-90 transition-transform group-data-[panel-open]/section:rotate-0 motion-reduce:transition-none" />
            </CollapsibleTrigger>
            <CollapsibleContent>
                <ul aria-label={label} className="mt-1 flex flex-col gap-1">
                    {rows.map((row) => <Row key={row.sessionId} row={row} onOpen={onOpen} />)}
                </ul>
            </CollapsibleContent>
        </Collapsible>
    );
}

const count = (groups: ProjectSessionGroups): number => groups.waiting.length + groups.running.length + groups.idle.length + groups.done.length;

export function ProjectSessionsPanel({ groups, onOpen }: { readonly groups: ProjectSessionGroups; readonly onOpen: (sessionId: string) => void })
{
    const [query, setQuery] = useState("");

    if (count(groups) === 0)
    {
        return <p className="px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 세션이 없어요. 코디네이터에게 일을 맡겨 보세요.</p>;
    }

    const shown = searchSessionGroups(groups, query);

    return (
        <div className="flex flex-col gap-4 px-3 py-3">
            <div role="search">
                <InputGroup className="h-8">
                    <InputGroupAddon align="inline-start"><Search aria-hidden /></InputGroupAddon>
                    <InputGroupInput placeholder="세션 검색" aria-label="세션 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
                    {query === ""
                        ? null
                        : <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label="검색어 삭제" onClick={() => setQuery("")}><X aria-hidden /></InputGroupButton></InputGroupAddon>}
                </InputGroup>
            </div>
            {count(shown) === 0
                ? <p className="px-1 text-[length:var(--ui-text-sm)] text-muted-foreground">맞는 세션이 없어요.</p>
                : (
                    <>
                        <Group label="내 답변 대기 중" rows={shown.waiting} onOpen={onOpen} />
                        <Group label="진행 중" rows={shown.running} onOpen={onOpen} />
                        <Group label="유휴" rows={shown.idle} onOpen={onOpen} />
                        <Group label="해결됨" rows={shown.done} folded onOpen={onOpen} />
                    </>
                )}
        </div>
    );
}
