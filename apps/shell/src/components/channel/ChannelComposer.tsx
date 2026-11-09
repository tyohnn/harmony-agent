"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import Link from "next/link";

import { MentionPopover, type MentionPopoverItem } from "@os-playground/blocks/mention-popover";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { objectOf } from "@os-playground/session";
import { Separator } from "@os-playground/ui/components/separator";
import { AtSign, Bold, Bot, Code, Italic, Link as LinkIcon, List, ListOrdered, Quote, Send } from "@os-playground/ui/icons";

import { caretPoint } from "@/lib/caret";
import { applyFormat, applyMention, groupOf, mentionQuery, mentionSuggestions, type CandidateGroup, type Edited, type Format } from "@/lib/channel";
import type { ChannelCandidate } from "@/lib/channelApi";


/**
 * 채널의 입력칸. Slack 의 입력칸을 따른다(화면 사진): 위에 서식 줄(굵게 · 기울임 · 취소선 | 링크 · 목록 · 번호 목록 · 인용 · 코드),
 * 가운데 「#채널에 메시지 보내기」, 아래 줄(+ · Aa · 😊 · @ · ⋯ | 보내기).
 *
 * ⚠ 서식은 마크다운 표시로 적는다(`applyFormat`). 「Aa」는 서식 줄을 접고 편다. ↵ 는 보내고 ⇧↵ 는 줄을 바꾼다.
 * ⚠ 후보 목록은 적는 `@` 의 자리(커서가 선 줄) 바로 위에 선다. 입력칸의 오른쪽 끝을 넘으면 안으로 당긴다.
 * ⚠ `@` 를 적으면 후보(구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트)가 입력칸 위에 선다. ↑↓ 로 옮기고 ↵ · Tab 으로 고르며 Esc 로
 *    닫는다. 고르면 그 이름으로 채운다. 한글을 조합하는 중의 ↵ 는 고르지 않는다.
 * ⚠ 채널에 없는 에이전트를 고르면 채널에 더할지 묻고(`onAddAgent`), 더한 뒤에 이름을 채운다. 더하지 못하면 적던 글을 그대로 둔다.
 * ⚠ 첨부 · 이모지 · 더 보기는 자리만 세웠다(꺼 둠).
 * ⚠ 보내지 못하면 적던 글을 그대로 둔다.
 */
const FORMATS: ReadonlyArray<{ readonly format: Format; readonly label: string; readonly icon: ReactNode; readonly gap?: boolean }> = [
    { format: "bold", label: "굵게", icon: <Bold aria-hidden /> },
    { format: "italic", label: "기울임", icon: <Italic aria-hidden /> },
    { format: "strike", label: "취소선", icon: <span aria-hidden className="text-[length:var(--ui-text-sm)] font-semibold line-through">S</span> },
    { format: "link", label: "링크", icon: <LinkIcon aria-hidden />, gap: true },
    { format: "bullet", label: "목록", icon: <List aria-hidden /> },
    { format: "number", label: "번호 목록", icon: <ListOrdered aria-hidden /> },
    { format: "quote", label: "인용", icon: <Quote aria-hidden /> },
    { format: "code", label: "코드", icon: <Code aria-hidden /> },
];

/** 후보 목록의 폭(블록 `MentionPopover` 의 `w-72`). 입력칸의 오른쪽 끝을 넘지 않게 당길 때 쓴다 */
const LIST_WIDTH = 288;

const HEADS: Record<CandidateGroup, string> = { agent: "에이전트", person: "사람", outside: "채널에 없는 에이전트" };

const itemOf = (candidate: ChannelCandidate): MentionPopoverItem => ({
    key: `${candidate.kind}:${candidate.id}`,
    label: candidate.name,
    group: HEADS[groupOf(candidate)],
    ...(candidate.kind === "agent" ? { icon: <Bot className="size-3.5" /> } : {}),
    tone: candidate.inChannel ? "default" : "muted",
});

/** 입력칸의 `@` 에 드는 것. 본문 입력칸과 스레드의 답글 입력칸이 같은 묶음을 받는다 */
export interface ChannelComposerMentions
{
    /** `@` 로 부를 수 있는 후보 */
    readonly candidates: ReadonlyArray<ChannelCandidate>;
    /** 더할지 묻는 글에 서는 채널의 이름 */
    readonly channelName?: string;
    /** 후보가 하나도 없을 때 에이전트를 만들러 가는 곳 */
    readonly addHref?: string;
    /** 채널에 없는 에이전트를 채널에 더한다. 더했으면 `true` 다 */
    readonly onAddAgent?: (candidate: ChannelCandidate) => Promise<boolean>;
}

export function ChannelComposer({ placeholder, label = "메시지", candidates, channelName, addHref, onAddAgent, onSubmit }: ChannelComposerMentions & {
    readonly placeholder: string;
    readonly label?: string;
    readonly onSubmit: (text: string) => Promise<boolean>;
})
{
    const field = useRef<HTMLTextAreaElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const listId = useId();
    const [anchor, setAnchor] = useState<{ readonly left: number; readonly top: number } | undefined>(undefined);
    const [text, setText] = useState("");
    const [cursor, setCursor] = useState(0);
    const [toolbar, setToolbar] = useState(true);
    const [sending, setSending] = useState(false);
    const [highlight, setHighlight] = useState(0);
    /** Esc 로 닫은 멘션의 `@` 자리. 그 자리의 멘션을 적는 동안은 목록을 다시 세우지 않는다 */
    const [dismissed, setDismissed] = useState<number | null>(null);
    const [pending, setPending] = useState<{ readonly candidate: ChannelCandidate; readonly start: number; readonly cursor: number } | null>(null);
    const [adding, setAdding] = useState(false);
    const query = mentionQuery(text, cursor);
    const open = query !== undefined && query.start !== dismissed;
    const found = open ? mentionSuggestions(query.query, candidates) : [];
    const current = Math.min(highlight, Math.max(found.length - 1, 0));
    const at = open ? query.start : undefined;

    // ⚠ 목록을 `@` 의 자리에 세운다. 글이 바뀌면 줄이 바뀔 수 있어 그 `@` 의 자리를 그릴 때마다 다시 잰다
    useLayoutEffect(() =>
    {
        const node = field.current;
        const frame = box.current;

        if (at === undefined || node === null || frame === null)
        {
            setAnchor(undefined);

            return;
        }

        const point = caretPoint(node, at);

        setAnchor({ left: Math.max(0, Math.min(node.offsetLeft + point.left, frame.clientWidth - LIST_WIDTH)), top: node.offsetTop + point.top });
    }, [at, text]);

    const place = channelName === undefined ? "이 채널" : `#${channelName}`;

    const edit = (change: (value: string, start: number, end: number) => Edited): void =>
    {
        const node = field.current;
        const next = change(text, node?.selectionStart ?? text.length, node?.selectionEnd ?? text.length);

        setText(next.value);
        setCursor(next.end);
        requestAnimationFrame(() =>
        {
            node?.focus();
            node?.setSelectionRange(next.start, next.end);
        });
    };

    const pick = (candidate: ChannelCandidate): void =>
    {
        if (query === undefined)
        {
            return;
        }

        setHighlight(0);

        if (candidate.inChannel || onAddAgent === undefined)
        {
            edit((value) => applyMention(value, query.start, cursor, candidate.name));

            return;
        }

        setPending({ candidate, start: query.start, cursor });
    };

    const confirmAdd = (): void =>
    {
        if (pending === null || onAddAgent === undefined)
        {
            return;
        }

        setAdding(true);
        void onAddAgent(pending.candidate).then((ok) =>
        {
            setAdding(false);
            setPending(null);

            if (ok)
            {
                edit((value) => applyMention(value, pending.start, pending.cursor, pending.candidate.name));
            }
        });
    };

    const send = (): void =>
    {
        if (text.trim() === "" || sending)
        {
            return;
        }

        setSending(true);
        void onSubmit(text).then((ok) =>
        {
            setSending(false);

            if (ok)
            {
                setText("");
                setCursor(0);
            }
        });
    };

    return (
        <div ref={box} data-slot="channel-composer" className="relative flex flex-col rounded-lg border border-border bg-background focus-within:border-ring">
            {open
                ? (
                    <MentionPopover
                        id={listId}
                        items={found.map(itemOf)}
                        highlight={current}
                        {...(anchor === undefined ? {} : { anchor })}
                        empty={(
                            <>
                                <p className="text-muted-foreground">{candidates.length === 0 ? "부를 수 있는 에이전트가 아직 없어요." : "맞는 이름이 없어요."}</p>
                                {candidates.length === 0 && addHref !== undefined ? <Link href={addHref} className="font-medium text-primary hover:underline">에이전트 만들기</Link> : null}
                            </>
                        )}
                        onPick={(_item, index) => pick(found[index] ?? found[0])}
                    />
                )
                : null}
            {toolbar
                ? (
                    <div role="toolbar" aria-label="서식" className="flex items-center gap-0.5 border-b border-border px-1.5 py-1">
                        {FORMATS.map((item) => (
                            <span key={item.format} className="flex items-center">
                                {item.gap === true ? <Separator orientation="vertical" className="mx-1 h-4" /> : null}
                                <Button type="button" variant="ghost" size="icon-xs" aria-label={item.label} onClick={() => edit((value, start, end) => applyFormat(value, start, end, item.format))}>
                                    {item.icon}
                                </Button>
                            </span>
                        ))}
                    </div>
                )
                : null}
            <textarea
                ref={field}
                aria-label={label}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={open && found.length > 0 ? `${listId}-${current}` : undefined}
                placeholder={placeholder}
                rows={2}
                value={text}
                onChange={(event) =>
                {
                    const next = mentionQuery(event.target.value, event.target.selectionStart);

                    // ⚠ 닫은 멘션을 벗어나면(지우거나 다른 자리에서 새로 적으면) 다음 `@` 에서 다시 선다
                    if (next === undefined || next.start !== dismissed)
                    {
                        setDismissed(null);
                    }

                    setHighlight(0);
                    setText(event.target.value);
                    setCursor(event.target.selectionStart);
                }}
                onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
                onKeyDown={(event) =>
                {
                    if (open && found.length > 0 && !event.nativeEvent.isComposing)
                    {
                        if (event.key === "ArrowDown" || event.key === "ArrowUp")
                        {
                            event.preventDefault();
                            setHighlight((current + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);

                            return;
                        }

                        if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab")
                        {
                            event.preventDefault();
                            pick(found[current] ?? found[0]);

                            return;
                        }
                    }

                    if (open && event.key === "Escape")
                    {
                        event.preventDefault();
                        setDismissed(query.start);

                        return;
                    }

                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing)
                    {
                        event.preventDefault();
                        send();
                    }
                }}
                className="min-h-14 resize-none bg-transparent px-3 py-2 outline-none placeholder:text-muted-foreground"
            />
            <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
                <Button type="button" variant={toolbar ? "secondary" : "ghost"} size="icon-xs" aria-label="서식 줄" aria-pressed={toolbar} onClick={() => setToolbar((open) => !open)}>
                    <span aria-hidden className="text-[length:var(--ui-text-xs)] font-semibold">Aa</span>
                </Button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="멘션" onClick={() => edit((value, start, end) => ({ value: `${value.slice(0, start)}@${value.slice(end)}`, start: start + 1, end: start + 1 }))}>
                    <AtSign aria-hidden />
                </Button>
                <Button type="button" size="icon-sm" className="ml-auto" aria-label="보내기" disabled={text.trim() === "" || sending} onClick={send}><Send aria-hidden /></Button>
            </div>
            <AlertDialog open={pending !== null} onOpenChange={(next) => { if (!next && !adding) { setPending(null); } }}>
                <AlertDialogContent size="sm">
                    <AlertDialogHeader>
                        <AlertDialogTitle>{pending === null ? "" : `${objectOf(pending.candidate.name)} ${place}에 추가할까요?`}</AlertDialogTitle>
                        <AlertDialogDescription>추가하면 이 에이전트가 이 채널의 대화와 파일을 보고, 불렀을 때 답해요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={adding}>닫기</AlertDialogCancel>
                        <AlertDialogAction disabled={adding} onClick={confirmAdd}>추가하기</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
