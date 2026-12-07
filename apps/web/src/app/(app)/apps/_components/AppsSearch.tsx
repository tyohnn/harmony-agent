"use client";

import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";

import { InputGroup, InputGroupAddon, InputGroupInput } from "@os-playground/ui/components/input-group";
import { Search, Sparkles } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { useViewer } from "@/lib/useViewer";

import type { KindChip } from "./myApps";
import { fallbackLook, pickSuggestions, searchCandidates, type SearchSources, type Suggestion } from "./searchSuggestions";

/**
 * 「앱」 위 줄의 검색칸과 그 바로 아래의 드롭다운(2026-11-17, 실물 Claude 의 플러그인 검색). 고르는 규칙은 `searchSuggestions.ts` 다.
 *
 * - 글을 치면 검색칸과 같은 폭의 목록이 서고 맞는 앱이 다섯 개까지, 구분선 뒤에 「모든 결과 보기」가 선다.
 * - 줄을 누르면 그 앱의 상세로, 「모든 결과 보기」나 고른 줄 없이 Enter 면 `?q=` 로 거른 목록(`onSubmit`)으로 간다.
 * - ↑↓ 로 줄을 옮기고 Esc 로 닫는다. 검색칸 밖을 누르면 칸이 포커스를 잃어 닫힌다.
 *
 * ⚠ 검색칸이 포커스를 쥔 채로 줄을 고른다(combobox · listbox, `aria-activedescendant`). 줄을 누를 때 포커스가 옮겨 가 목록이 먼저 닫히지 않게
 *    줄의 `mousedown` 을 막는다.
 * ⚠ 치는 동안에는 주소를 바꾸지 않는다. 글을 모두 지웠을 때만 걸린 `?q=` 를 바로 걷는다(`onSubmit("")`).
 */
const ROW = "flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 data-[active]:bg-muted";

function Face({ row }: { readonly row: Suggestion })
{
    if (row.logo === undefined && fallbackLook(row.content) === "skill")
    {
        return <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Sparkles className="size-4" /></span>;
    }

    return <LogoTile name={row.name} src={row.logo} />;
}

export function AppsSearch({ label, value, onValueChange, onSubmit, sources, chip }: {
    readonly label: string;
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    /** 「모든 결과 보기」: 이 검색어로 거른 목록을 연다 */
    readonly onSubmit: (query: string) => void;
    readonly sources: SearchSources;
    readonly chip: KindChip;
})
{
    const router = useRouter();
    const viewer = useViewer();
    const listId = useId();
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const candidates = useMemo(() => searchCandidates(sources, viewer), [sources, viewer]);
    const rows = pickSuggestions(candidates, value, chip);
    const shown = open && value.trim() !== "";
    // 「모든 결과 보기」는 맨 끝 자리다
    const last = rows.length;
    const optionId = (index: number): string => `${listId}-${index}`;

    const close = (): void =>
    {
        setOpen(false);
        setActive(-1);
    };

    const choose = (index: number): void =>
    {
        const row = rows[index];

        close();

        if (row === undefined)
        {
            onSubmit(value);
            return;
        }

        router.push(row.href);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void =>
    {
        switch (event.key)
        {
            case "ArrowDown":
                event.preventDefault();
                setOpen(true);
                setActive((index) => (index >= last ? 0 : index + 1));
                return;
            case "ArrowUp":
                event.preventDefault();
                setOpen(true);
                setActive((index) => (index <= 0 ? last : index - 1));
                return;
            case "Enter":
                event.preventDefault();
                choose(shown ? active : -1);
                return;
            case "Escape":
                if (shown)
                {
                    event.preventDefault();
                    close();
                }
                return;
            default:
                return;
        }
    };

    return (
        <div data-slot="apps-search" className="relative min-w-40 flex-1">
            <InputGroup className="h-[var(--control-height-sm)] w-full">
                <InputGroupAddon><Search /></InputGroupAddon>
                <InputGroupInput
                    role="combobox"
                    aria-label={label}
                    aria-autocomplete="list"
                    aria-expanded={shown}
                    aria-controls={listId}
                    aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
                    autoComplete="off"
                    value={value}
                    onChange={(event) =>
                    {
                        const next = event.target.value;

                        onValueChange(next);
                        setOpen(true);
                        setActive(-1);

                        if (next.trim() === "")
                        {
                            onSubmit("");
                        }
                    }}
                    onFocus={() => setOpen(true)}
                    onBlur={close}
                    onKeyDown={onKeyDown}
                />
            </InputGroup>
            {shown
                ? (
                    <div className="cn-command absolute inset-x-0 top-full mt-1 flex flex-col border bg-popover text-popover-foreground shadow-lg">
                        <ul id={listId} role="listbox" aria-label={label} className="flex flex-col">
                            {rows.map((row, index) => (
                                <li
                                    key={row.key}
                                    id={optionId(index)}
                                    role="option"
                                    aria-selected={active === index}
                                    data-active={active === index ? "" : undefined}
                                    className={ROW}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActive(index)}
                                    onClick={() => choose(index)}
                                >
                                    <Face row={row} />
                                    <span className="flex min-w-0 flex-col">
                                        <span className="truncate font-medium">{row.name}</span>
                                        <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.line}</span>
                                    </span>
                                </li>
                            ))}
                            {rows.length === 0 ? null : <li role="separator" aria-hidden className="-mx-1 my-1 h-px bg-border" />}
                            <li
                                id={optionId(last)}
                                role="option"
                                aria-selected={active === last}
                                data-active={active === last ? "" : undefined}
                                className={`${ROW} text-[length:var(--ui-text-sm)]`}
                                onMouseDown={(event) => event.preventDefault()}
                                onMouseEnter={() => setActive(last)}
                                onClick={() => choose(last)}
                            >
                                <Search className="size-4 text-muted-foreground" aria-hidden />
                                모든 결과 보기
                            </li>
                        </ul>
                    </div>
                )
                : null}
        </div>
    );
}
