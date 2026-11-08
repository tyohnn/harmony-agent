"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Textarea } from "@os-playground/ui/components/textarea";
import { AtSign, FileText, Mic, Square, X } from "@os-playground/ui/icons";
import { modelOf, type TurnOptions } from "@os-playground/session";

import { Excerpts } from "@/components/transcript/turns";
import { keyAction, MAX_UPLOAD_BYTES, placeholderFor, slashMatches } from "@/lib/composer";
import { addMention, mentionKey, mentionMatches, withoutQuery, type Mention, type MentionCandidate } from "@/lib/mentions";
import { readUpload, type Upload } from "@/lib/sessionApi";

import { ContextRing, ModeMenu, ModelMenu, PlusMenu } from "./menus";
import { useDictation } from "./useDictation";

/**
 * 입력칸. 실물 클로드 코드 앱의 입력칸을 따른다(화면 사진, 2026-11-04).
 *
 * - 위: 붙인 그림 · 파일 · 발췌. 각각 빼는 단추가 있다
 * - 가운데 줄: 「+」 메뉴 · 글 · (도는 동안) 멈춤 ■ 또는 보내기 ↵ · 받아쓰기
 * - 아래: 모델과 노력 · 권한 방식 · 문맥 고리
 *
 * ⚠ ⌘U 는 파일을 고르고, 그림은 붙여 넣거나 끌어다 놓아도 붙는다. 20MB 가 넘는 파일은 붙이지 않고 알린다.
 * ⚠ 「/」 로 시작하면 슬래시 명령을 찾는다. ↑ ↓ 로 고르고 ↵ 나 Tab 으로 넣는다.
 * ⚠ 「@」 를 치면 파일 · 채널 · 앱을 찾는다(`mentionCandidates` 를 준 입력칸만). 고른 것은 위의 칩으로 서고 말과 함께 보낸다.
 * ⚠ 보낸 뒤에만 비운다. 보내지 못하면 적은 글과 첨부가 그대로 남는다.
 */
export interface ComposerProps
{
    readonly busy: boolean;
    readonly options: TurnOptions;
    readonly onOptionsChange: (options: TurnOptions) => void;
    readonly excerpts: ReadonlyArray<string>;
    readonly onExcerptsChange: (excerpts: ReadonlyArray<string>) => void;
    readonly slashCommands: ReadonlyArray<string>;
    readonly connectors: ReadonlyArray<{ readonly name: string; readonly status: string }>;
    readonly contextTokens?: number;
    /** `@` 로 고를 수 있는 것. 주지 않으면 `@` 를 찾지 않는다 */
    readonly mentionCandidates?: ReadonlyArray<MentionCandidate>;
    readonly onSubmit: (draft: { readonly text: string; readonly uploads: ReadonlyArray<Upload>; readonly mentions: ReadonlyArray<Mention> }, how: "send" | "queue") => Promise<boolean>;
    readonly onInterrupt?: () => void;
    readonly autoFocus?: boolean;
    /** 처음 입력칸에 담아 둘 글. 검색 창의 「작성」(Tab)이 찾던 글을 넘긴다 */
    readonly initialText?: string;
}

interface Attached
{
    readonly id: number;
    readonly upload: Upload;
    readonly preview?: string;
}

export function Composer(props: ComposerProps)
{
    const { busy, options, excerpts, slashCommands } = props;
    const [text, setText] = useState(props.initialText ?? "");
    const [attached, setAttached] = useState<ReadonlyArray<Attached>>([]);
    const [sending, setSending] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [highlight, setHighlight] = useState(0);
    const [mentions, setMentions] = useState<ReadonlyArray<Mention>>([]);
    const box = useRef<HTMLTextAreaElement>(null);
    const picker = useRef<HTMLInputElement>(null);
    const counter = useRef(0);
    const dictation = useDictation((heard) => setText((current) => (current === "" ? heard : `${current} ${heard}`)));
    const matches = slashMatches(text, slashCommands);
    const found = matches === undefined && props.mentionCandidates !== undefined ? mentionMatches(text, props.mentionCandidates, mentions) : undefined;
    const hasExtras = attached.length + excerpts.length + mentions.length > 0;

    useEffect(() => () => attached.forEach((item) => item.preview !== undefined && URL.revokeObjectURL(item.preview)), [attached]);

    const attach = async (files: ReadonlyArray<File>): Promise<void> =>
    {
        const big = files.find((file) => file.size > MAX_UPLOAD_BYTES);

        setNotice(big === undefined ? null : `「${big.name}」 파일은 20MB가 넘어 붙이지 않았어요.`);

        const read = await Promise.all(files.filter((file) => file.size <= MAX_UPLOAD_BYTES).map(async (file): Promise<Attached> => ({
            id: (counter.current += 1),
            upload: await readUpload(file),
            ...(file.type.startsWith("image/") ? { preview: URL.createObjectURL(file) } : {}),
        })));

        setAttached((current) => [...current, ...read]);
    };

    const submit = async (how: "send" | "queue"): Promise<void> =>
    {
        if ((text.trim() === "" && !hasExtras) || sending)
        {
            return;
        }

        setSending(true);

        const ok = await props.onSubmit({ text: text.trim(), uploads: attached.map((item) => item.upload), mentions }, how);

        setSending(false);

        if (ok)
        {
            setText("");
            setAttached([]);
            setMentions([]);
            props.onExcerptsChange([]);
        }
    };

    const insertSlash = (command: string): void =>
    {
        setText(`/${command} `);
        setHighlight(0);
        box.current?.focus();
    };

    const pickMention = (candidate: MentionCandidate): void =>
    {
        setMentions((current) => addMention(current, candidate));
        setText(withoutQuery);
        setHighlight(0);
        box.current?.focus();
    };

    return (
        <div className="flex flex-col gap-1">
            <div
                data-slot="composer"
                className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-3 py-2 shadow-sm focus-within:border-ring"
                onDragOver={(event: DragEvent) => event.preventDefault()}
                onDrop={(event: DragEvent) =>
                {
                    event.preventDefault();
                    void attach([...event.dataTransfer.files]);
                }}
            >
                {hasExtras
                    ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                            {mentions.map((mention) => (
                                <span key={mentionKey(mention)} data-slot="mention-chip" className="flex h-7 items-center gap-1 rounded-md border border-border bg-muted px-2 text-[length:var(--ui-text-xs)]">
                                    <AtSign className="size-3 shrink-0" aria-hidden />
                                    <span className="max-w-48 truncate">{mention.label}</span>
                                    <button type="button" aria-label={`${mention.label} 빼기`} className="rounded p-0.5 hover:bg-background" onClick={() => setMentions((current) => current.filter((other) => mentionKey(other) !== mentionKey(mention)))}>
                                        <X className="size-3" aria-hidden />
                                    </button>
                                </span>
                            ))}
                            {attached.map((item) => (
                                <div key={item.id} className="relative">
                                    {item.preview === undefined
                                        ? <div className="flex h-24 w-36 items-center gap-2 rounded-lg border border-border px-3 text-[length:var(--ui-text-xs)]"><FileText className="size-4 shrink-0" aria-hidden /><span className="truncate">{item.upload.name}</span></div>
                                        : <img src={item.preview} alt={item.upload.name} className="h-24 w-36 rounded-lg border border-border object-cover" />}
                                    <button type="button" aria-label={`${item.upload.name} 빼기`} className="absolute top-1 right-1 rounded bg-background/80 p-0.5" onClick={() => setAttached((current) => current.filter((other) => other.id !== item.id))}>
                                        <X className="size-3" aria-hidden />
                                    </button>
                                </div>
                            ))}
                            <Excerpts excerpts={excerpts} onRemove={(index) => props.onExcerptsChange(excerpts.filter((_, other) => other !== index))} />
                        </div>
                    )
                    : null}
                {matches === undefined || matches.length === 0
                    ? null
                    : (
                        <ul role="listbox" aria-label="슬래시 명령" className="flex max-h-56 flex-col overflow-y-auto rounded-lg border border-border bg-popover py-1 text-[length:var(--ui-text-sm)]">
                            {matches.map((command, index) => (
                                <li key={command} role="option" aria-selected={index === highlight}>
                                    <button type="button" className={`w-full px-3 py-1.5 text-left ${index === highlight ? "bg-muted" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={() => insertSlash(command)}>/{command}</button>
                                </li>
                            ))}
                        </ul>
                    )}
                {found === undefined
                    ? null
                    : (
                        <ul role="listbox" aria-label="멘션" className="flex max-h-56 flex-col overflow-y-auto rounded-lg border border-border bg-popover py-1 text-[length:var(--ui-text-sm)]">
                            {found.length === 0
                                ? <li className="px-3 py-1.5 text-muted-foreground">맞는 파일 · 채널 · 앱이 없어요.</li>
                                : found.map((candidate, index) => (
                                    <li key={mentionKey(candidate)} role="option" aria-selected={index === highlight}>
                                        <button type="button" className={`flex w-full min-w-0 items-baseline gap-2 px-3 py-1.5 text-left ${index === highlight ? "bg-muted" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={() => pickMention(candidate)}>
                                            <span className="truncate">{candidate.label}</span>
                                            <span className="ml-auto shrink-0 truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{candidate.detail}</span>
                                        </button>
                                    </li>
                                ))}
                        </ul>
                    )}
                <div className="flex items-end gap-2">
                    <PlusMenu onAttach={() => picker.current?.click()} onSlash={() => { setText("/"); box.current?.focus(); }} connectors={props.connectors} />
                    <Textarea
                        ref={box}
                        aria-label="메시지"
                        rows={1}
                        value={text}
                        autoFocus={props.autoFocus}
                        placeholder={placeholderFor(busy, hasExtras)}
                        className="max-h-60 min-h-9 flex-1 resize-none border-0 bg-transparent px-1 py-2 shadow-none focus-visible:ring-0"
                        onChange={(event) =>
                        {
                            setText(event.target.value);
                            setHighlight(0);
                        }}
                        onPaste={(event: ClipboardEvent) =>
                        {
                            const files = [...event.clipboardData.files];

                            if (files.length > 0)
                            {
                                event.preventDefault();
                                void attach(files);
                            }
                        }}
                        onKeyDown={(event) =>
                        {
                            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "u")
                            {
                                event.preventDefault();
                                picker.current?.click();

                                return;
                            }

                            if (matches !== undefined && matches.length > 0 && ["ArrowDown", "ArrowUp", "Tab", "Enter"].includes(event.key) && !event.shiftKey)
                            {
                                event.preventDefault();

                                if (event.key === "ArrowDown" || event.key === "ArrowUp")
                                {
                                    setHighlight((current) => (current + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
                                }
                                else
                                {
                                    insertSlash(matches[highlight] ?? matches[0] ?? "");
                                }

                                return;
                            }

                            if (found !== undefined && found.length > 0 && ["ArrowDown", "ArrowUp", "Tab", "Enter"].includes(event.key) && !event.shiftKey && !event.nativeEvent.isComposing)
                            {
                                event.preventDefault();

                                if (event.key === "ArrowDown" || event.key === "ArrowUp")
                                {
                                    setHighlight((current) => (current + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
                                }
                                else
                                {
                                    const chosen = found[highlight] ?? found[0];

                                    if (chosen !== undefined)
                                    {
                                        pickMention(chosen);
                                    }
                                }

                                return;
                            }

                            const action = keyAction({ key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, isComposing: event.nativeEvent.isComposing }, busy);

                            if (action === "send" || action === "queue")
                            {
                                event.preventDefault();
                                void submit(action);
                            }
                        }}
                    />
                    {busy && props.onInterrupt !== undefined && !hasExtras && text === ""
                        ? <Button size="icon-sm" variant="secondary" aria-label="멈추기" onClick={props.onInterrupt}><Square aria-hidden /></Button>
                        : <Button size="icon-sm" variant="ghost" aria-label={busy ? "대기열에 넣기" : "보내기"} disabled={sending || (text.trim() === "" && !hasExtras)} onClick={() => void submit(busy ? "queue" : "send")}><span aria-hidden>↵</span></Button>}
                    <Button
                        size="icon-sm"
                        variant={dictation.listening ? "secondary" : "ghost"}
                        aria-label={dictation.supported ? (dictation.listening ? "받아쓰기 멈추기" : "받아쓰기") : "이 브라우저는 받아쓰기를 지원하지 않아요"}
                        aria-pressed={dictation.listening}
                        disabled={!dictation.supported}
                        onClick={dictation.toggle}
                    >
                        <Mic aria-hidden />
                    </Button>
                </div>
                <input
                    ref={picker}
                    type="file"
                    multiple
                    hidden
                    aria-label="파일 또는 사진 추가"
                    onChange={(event) =>
                    {
                        void attach([...(event.target.files ?? [])]);
                        event.target.value = "";
                    }}
                />
            </div>
            <div className="flex items-center justify-end gap-1 text-[length:var(--ui-text-sm)]">
                {notice === null ? null : <p role="alert" className="mr-auto text-[length:var(--ui-text-xs)] text-destructive">{notice}</p>}
                <ModelMenu options={options} onChange={props.onOptionsChange} />
                <ModeMenu options={options} onChange={props.onOptionsChange} />
                <ContextRing used={props.contextTokens} window={modelOf(options.model).contextWindow} />
            </div>
        </div>
    );
}
