"use client";

import { Fragment } from "react";

import { cn } from "@os-playground/ui/lib/utils";

import { startsGroup } from "./groups";
import { MENTION_POPOVER_LABELS } from "./labels";
import type { MentionPopoverProps } from "./types";

/** 목록의 폭(px). 앱이 입력칸의 오른쪽 끝을 넘지 않게 위치를 당길 때 읽는다 */
export const MENTION_POPOVER_WIDTH = 288;

/**
 * 입력칸 위의 `@` 후보 목록. 그룹마다 헤더를 세우고, 적는 `@` 의 위치(`anchor`) 바로 위에 표시된다. 감싼 상자가 `relative` 여야 한다.
 *
 * ⚠ 입력칸이 포커스를 쥔 채로 선택하게 한다. 줄을 누르기 전에 `mousedown` 을 막고, 키보드로 선택한 줄은 `highlight` 로 받는다.
 */
export function MentionPopover({ id, items, highlight, anchor, empty, onPick, labels, className }: MentionPopoverProps)
{
    const text = { ...MENTION_POPOVER_LABELS, ...labels };

    return (
        <div
            data-slot="mention-popover"
            style={anchor === undefined ? undefined : { width: MENTION_POPOVER_WIDTH, left: anchor.left, top: anchor.top, transform: "translateY(calc(-100% - 0.25rem))" }}
            className={cn("absolute flex w-72 flex-col rounded-lg border border-border bg-popover py-1 text-[length:var(--ui-text-sm)] shadow-md", anchor === undefined && "bottom-full left-0 mb-1", className)}
        >
            {items.length === 0
                ? <div className="flex flex-col gap-2 px-3 py-2">{empty}</div>
                : (
                    <ul id={id} role="listbox" aria-label={text.list} className="flex max-h-64 flex-col overflow-y-auto">
                        {items.map((item, index) => (
                            <Fragment key={item.key}>
                                {startsGroup(items, index) ? <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{item.group}</li> : null}
                                <li id={`${id}-${index}`} role="option" aria-selected={index === highlight}>
                                    <button
                                        type="button"
                                        className={cn("flex w-full min-w-0 items-center gap-2 px-3 py-1 text-left", index === highlight ? "bg-muted" : "hover:bg-muted", item.tone === "muted" && "text-muted-foreground")}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => onPick(item, index)}
                                    >
                                        <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted text-[length:var(--ui-text-xs)] font-semibold">
                                            {item.icon ?? item.label.slice(0, 1)}
                                        </span>
                                        <span className="truncate">{item.label}</span>
                                        {item.detail === undefined ? null : <span className="ml-auto max-w-[60%] shrink-0 truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{item.detail}</span>}
                                    </button>
                                </li>
                            </Fragment>
                        ))}
                    </ul>
                )}
        </div>
    );
}
