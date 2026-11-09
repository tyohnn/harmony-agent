"use client";

import { Fragment } from "react";
import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Bot } from "@os-playground/ui/icons";

import { groupOf, type CandidateGroup } from "@/lib/channel";
import type { ChannelCandidate } from "@/lib/channelApi";

/**
 * 채널 입력칸 위의 `@` 후보 목록. 묶음(에이전트 · 사람 · 채널에 없는 에이전트)마다 머리를 세우고, 채널에 없는 에이전트는 흐리게 「채널에 없음」을 단다.
 *
 * ⚠ 누르기 전에 입력칸이 포커스를 잃지 않게 `mousedown` 을 막는다. 키보드의 고른 줄은 `highlight` 로 받는다.
 * ⚠ 후보가 하나도 없으면 빈 화면을 세우고, `addHref` 를 주면 에이전트를 만들러 가는 링크를 단다.
 */
const HEADS: Record<CandidateGroup, string> = { agent: "에이전트", person: "사람", outside: "채널에 없는 에이전트" };

export function ChannelMentionList({ id, found, total, highlight, anchor, addHref, onPick }: {
    /** 목록의 번호. 줄마다 `<번호>-<차례>` 이고 입력칸의 `aria-activedescendant` 가 가리킨다 */
    readonly id: string;
    readonly found: ReadonlyArray<ChannelCandidate>;
    /** 거르기 전 후보의 수. 0 이면 「부를 수 있는 에이전트가 아직 없어요」다 */
    readonly total: number;
    readonly highlight: number;
    /** 적는 `@` 가 선 줄의 왼쪽 위(입력칸 상자 안의 좌표). 목록은 그 줄 바로 위에 선다. 아직 재지 않았으면 입력칸 위 왼쪽이다 */
    readonly anchor?: { readonly left: number; readonly top: number };
    readonly addHref?: string;
    readonly onPick: (candidate: ChannelCandidate) => void;
})
{
    return (
        <div
            data-slot="channel-mention-list"
            style={anchor === undefined ? undefined : { left: anchor.left, top: anchor.top, transform: "translateY(calc(-100% - 0.25rem))" }}
            className={`absolute ${anchor === undefined ? "bottom-full left-0 mb-1" : ""} flex w-72 flex-col rounded-lg border border-border bg-popover py-1 text-[length:var(--ui-text-sm)] shadow-md`}
        >
            {found.length === 0
                ? (
                    <div className="flex flex-col gap-2 px-3 py-2">
                        <p className="text-muted-foreground">{total === 0 ? "부를 수 있는 에이전트가 아직 없어요." : "맞는 이름이 없어요."}</p>
                        {total === 0 && addHref !== undefined
                            ? <Link href={addHref} className="font-medium text-primary hover:underline">에이전트 만들기</Link>
                            : null}
                    </div>
                )
                : (
                    <ul id={id} role="listbox" aria-label="부를 이름" className="flex max-h-64 flex-col overflow-y-auto">
                        {found.map((candidate, index) =>
                        {
                            const group = groupOf(candidate);
                            const head = index === 0 || groupOf(found[index - 1] ?? candidate) !== group;

                            return (
                                <Fragment key={`${candidate.kind}:${candidate.id}`}>
                                    {head ? <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{HEADS[group]}</li> : null}
                                    <li id={`${id}-${index}`} role="option" aria-selected={index === highlight}>
                                        <button
                                            type="button"
                                            className={`flex w-full min-w-0 items-center gap-2 px-3 py-1 text-left ${index === highlight ? "bg-muted" : "hover:bg-muted"} ${candidate.inChannel ? "" : "text-muted-foreground"}`}
                                            onMouseDown={(event) => event.preventDefault()}
                                            onClick={() => onPick(candidate)}
                                        >
                                            <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted text-[length:var(--ui-text-xs)] font-semibold">
                                                {candidate.kind === "agent" ? <Bot className="size-3.5" /> : candidate.name.slice(0, 1)}
                                            </span>
                                            <span className="truncate">{candidate.name}</span>
                                            {candidate.inChannel ? null : <Badge variant="outline" className="ml-auto shrink-0">채널에 없음</Badge>}
                                        </button>
                                    </li>
                                </Fragment>
                            );
                        })}
                    </ul>
                )}
        </div>
    );
}
