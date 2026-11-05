"use client";

import { useRef, useState, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Separator } from "@os-playground/ui/components/separator";
import { AtSign, Bold, Code, Italic, Link, List, ListOrdered, MoreHorizontal, Plus, Quote, Send, Smile } from "@os-playground/ui/icons";

import { applyFormat, applyMention, mentionQuery, type Edited, type Format } from "@/lib/channel";

/**
 * 채널의 입력칸. Slack 의 입력칸을 따른다(화면 사진): 위에 서식 줄(굵게 · 기울임 · 취소선 | 링크 · 목록 · 번호 목록 · 인용 · 코드),
 * 가운데 「#채널에 메시지 보내기」, 아래 줄(+ · Aa · 😊 · @ · ⋯ | 보내기).
 *
 * ⚠ 서식은 마크다운 표시로 적는다(`applyFormat`). 「Aa」는 서식 줄을 접고 편다. ↵ 는 보내고 ⇧↵ 는 줄을 바꾼다.
 * ⚠ `@` 를 적으면 부를 수 있는 에이전트가 입력칸 위에 선다. 누르면 그 이름으로 채운다.
 * ⚠ 첨부 · 이모지 · 더 보기는 자리만 세웠다(꺼 둠).
 * ⚠ 보내지 못하면 적던 글을 그대로 둔다.
 */
const FORMATS: ReadonlyArray<{ readonly format: Format; readonly label: string; readonly icon: ReactNode; readonly gap?: boolean }> = [
    { format: "bold", label: "굵게", icon: <Bold aria-hidden /> },
    { format: "italic", label: "기울임", icon: <Italic aria-hidden /> },
    { format: "strike", label: "취소선", icon: <span aria-hidden className="text-[length:var(--ui-text-sm)] font-semibold line-through">S</span> },
    { format: "link", label: "링크", icon: <Link aria-hidden />, gap: true },
    { format: "bullet", label: "목록", icon: <List aria-hidden /> },
    { format: "number", label: "번호 목록", icon: <ListOrdered aria-hidden /> },
    { format: "quote", label: "인용", icon: <Quote aria-hidden /> },
    { format: "code", label: "코드", icon: <Code aria-hidden /> },
];

export function ChannelComposer({ placeholder, label = "메시지", names, onSubmit }: {
    readonly placeholder: string;
    readonly label?: string;
    /** `@` 로 부를 수 있는 에이전트의 이름 */
    readonly names: ReadonlyArray<string>;
    readonly onSubmit: (text: string) => Promise<boolean>;
})
{
    const field = useRef<HTMLTextAreaElement>(null);
    const [text, setText] = useState("");
    const [cursor, setCursor] = useState(0);
    const [toolbar, setToolbar] = useState(true);
    const [sending, setSending] = useState(false);
    const query = mentionQuery(text, cursor);
    const suggestions = query === undefined ? [] : names.filter((name) => name.startsWith(query.query) && name !== query.query);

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
        <div data-slot="channel-composer" className="relative flex flex-col rounded-lg border border-border bg-background focus-within:border-ring">
            {suggestions.length === 0 || query === undefined
                ? null
                : (
                    <ul role="listbox" aria-label="부를 에이전트" className="absolute bottom-full left-0 mb-1 flex min-w-56 flex-col rounded-lg border border-border bg-popover p-1 shadow-md">
                        {suggestions.map((name) => (
                            <li key={name} role="option" aria-selected={false}>
                                <button
                                    type="button"
                                    className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted"
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => edit((value) => applyMention(value, query.start, cursor, name))}
                                >
                                    <span aria-hidden className="flex size-5 items-center justify-center rounded-[4px] bg-muted text-[10px] font-semibold">{name.slice(0, 1)}</span>
                                    {name}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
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
                placeholder={placeholder}
                rows={2}
                value={text}
                onChange={(event) =>
                {
                    setText(event.target.value);
                    setCursor(event.target.selectionStart);
                }}
                onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
                onKeyDown={(event) =>
                {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing)
                    {
                        event.preventDefault();
                        send();
                    }
                }}
                className="min-h-14 resize-none bg-transparent px-3 py-2 outline-none placeholder:text-muted-foreground"
            />
            <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
                <Button type="button" variant="ghost" size="icon-xs" aria-label="첨부" disabled><Plus aria-hidden /></Button>
                <Button type="button" variant={toolbar ? "secondary" : "ghost"} size="icon-xs" aria-label="서식 줄" aria-pressed={toolbar} onClick={() => setToolbar((open) => !open)}>
                    <span aria-hidden className="text-[length:var(--ui-text-xs)] font-semibold">Aa</span>
                </Button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="이모지" disabled><Smile aria-hidden /></Button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="멘션" onClick={() => edit((value, start, end) => ({ value: `${value.slice(0, start)}@${value.slice(end)}`, start: start + 1, end: start + 1 }))}>
                    <AtSign aria-hidden />
                </Button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="더 보기" disabled><MoreHorizontal aria-hidden /></Button>
                <Button type="button" size="icon-sm" className="ml-auto" aria-label="보내기" disabled={text.trim() === "" || sending} onClick={send}><Send aria-hidden /></Button>
            </div>
        </div>
    );
}
