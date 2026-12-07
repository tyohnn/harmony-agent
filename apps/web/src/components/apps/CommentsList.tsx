"use client";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Filter, X } from "@os-playground/ui/icons";

import { ago } from "@/lib/format";

import { authorLabel, COMMENT_LABELS as LABELS, Face, ThreadActions } from "./CommentParts";
import type { CommentsHost } from "./useWidgetComments";

/**
 * 「댓글」 목록(2026-11-09, 2a). 댓글 모드를 켠 화면의 오른쪽 위에 선다. 줄을 누르면 그 스레드 칸이 열리고, 줄에 올리면 해결과 ⋯ 이 선다.
 *
 * ⚠ 거르기는 「이 화면 / 모든 화면」과 「해결한 댓글 보기」다(클로드 아티팩트의 「현재 페이지 / 모든 페이지」를 우리 쪽에 맞췄다).
 */
export function CommentsList({ comments, toolUseId, now }: { readonly comments: CommentsHost; readonly toolUseId: string; readonly now: number })
{
    const threads = comments.listFor(toolUseId);
    const { filter } = comments;

    return (
        <section aria-label={LABELS.title} data-slot="comments-list" className="pointer-events-auto absolute top-2 right-2 flex max-h-[70%] w-80 flex-col rounded-lg border border-border bg-popover text-[length:var(--ui-text-sm)] text-popover-foreground shadow-lg">
            <header className="flex items-center gap-1 px-3 py-2">
                <h2 className="font-medium">{LABELS.title}</h2>
                <span className="ml-auto" />
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={LABELS.filter} />}><Filter aria-hidden /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuRadioGroup value={filter.scope} onValueChange={(scope) => comments.setFilter({ ...filter, scope: scope === "session" ? "session" : "widget" })}>
                            <DropdownMenuRadioItem value="widget">{LABELS.thisScreen}</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="session">{LABELS.allScreens}</DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuCheckboxItem checked={filter.showResolved} onCheckedChange={(checked) => comments.setFilter({ ...filter, showResolved: checked })}>{LABELS.showResolved}</DropdownMenuCheckboxItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="ghost" size="icon-xs" aria-label={LABELS.close} onClick={() => comments.toggle(toolUseId)}><X aria-hidden /></Button>
            </header>
            {threads.length === 0
                ? <p className="px-3 pb-3 text-muted-foreground">{LABELS.empty}</p>
                : (
                    <ul className="flex flex-col overflow-y-auto pb-1">
                        {threads.map((thread) =>
                        {
                            const first = thread.comments[0];

                            return first === undefined ? null : (
                                <li key={thread.id} data-resolved={thread.resolvedAt === undefined ? "false" : "true"} className="group mx-1 flex flex-col gap-1 rounded-md px-2 py-2 hover:bg-accent">
                                    <span className="flex items-center gap-2">
                                        <Face name={first.authorName} kind={first.authorKind} />
                                        <span className="font-medium">{authorLabel(first)}</span>
                                        <span className="text-muted-foreground">{ago(first.createdAt, now)}</span>
                                        <span className="ml-auto opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"><ThreadActions comments={comments} thread={thread} /></span>
                                    </span>
                                    <button type="button" className="text-left" onClick={() => comments.open({ threadId: thread.id, toolUseId: thread.toolUseId })}>
                                        <span className="line-clamp-2 break-words">{first.body}</span>
                                        {thread.comments.length > 1 ? <span className="mt-1 block text-muted-foreground">{LABELS.replies(thread.comments.length - 1)}</span> : null}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
        </section>
    );
}
