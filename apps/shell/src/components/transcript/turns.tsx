"use client";

import { useEffect, useState } from "react";

import { Bubble, BubbleContent } from "@os-playground/ui/components/bubble";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { FileText, ShieldCheck, X } from "@os-playground/ui/icons";
import { approvalItems, approvalTitle, type Attachment, type ChangedFile, type Decision, type QueuedMessage } from "@os-playground/session";

import { elapsed } from "@/lib/format";

/**
 * 대화의 줄들. 사람의 말 · 승인 카드 · 바뀐 파일 카드 · 도는 중 표시 · 대기열의 말 · 알림이다.
 *
 * ⚠ **첨부와 발췌는 말풍선 위에 따로 선다**(실물 앱의 화면 사진). 그림은 작은 그림으로, 발췌는 「발췌」 표가 붙은 카드로 선다.
 * ⚠ 승인 카드의 단추 이름은 「허용」 · 「항상 허용」 · 「거부」다. 실물의 코디네이터가 「허용」이 보이면 누르라고 안내한다.
 *    「항상 허용」은 SDK 가 다시 묻지 않을 규칙을 줄 때만 선다.
 * ⚠ 긴 명령과 고칠 글은 자르지 않고 줄을 바꿔 다 보인다.
 */
export function Excerpts({ excerpts, onRemove }: { readonly excerpts: ReadonlyArray<string>; readonly onRemove?: (index: number) => void })
{
    return excerpts.map((excerpt, index) => (
        <div key={index} data-slot="excerpt" className="relative flex w-44 flex-col gap-2 rounded-lg border border-border bg-card p-3 text-[length:var(--ui-text-xs)] text-muted-foreground">
            <p className="line-clamp-5 whitespace-pre-wrap">{excerpt}</p>
            <span className="w-fit rounded-full border border-border px-2 py-0.5 text-foreground">발췌</span>
            {onRemove === undefined
                ? null
                : (
                    <button type="button" aria-label="발췌 빼기" className="absolute top-1 right-1 rounded p-0.5 hover:bg-muted" onClick={() => onRemove(index)}>
                        <X className="size-3" aria-hidden />
                    </button>
                )}
        </div>
    ));
}

export function AttachmentTiles({ attachments, sessionFile }: { readonly attachments: ReadonlyArray<Attachment>; readonly sessionFile: (path: string) => string })
{
    return attachments.map((attachment) => (attachment.kind === "image"
        ? <img key={attachment.path} src={sessionFile(attachment.path)} alt={attachment.name} className="h-32 w-44 rounded-lg border border-border object-cover" />
        : (
            <div key={attachment.path} className="flex h-16 w-44 items-center gap-2 rounded-lg border border-border bg-card px-3 text-[length:var(--ui-text-xs)]">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{attachment.name}</span>
            </div>
        )));
}

export function SaidTurn({ text, attachments, excerpts, sessionFile }: {
    readonly text: string;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly excerpts: ReadonlyArray<string>;
    readonly sessionFile: (path: string) => string;
})
{
    return (
        <div className="flex flex-col items-end gap-2">
            {attachments.length + excerpts.length === 0
                ? null
                : (
                    <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
                        <AttachmentTiles attachments={attachments} sessionFile={sessionFile} />
                        <Excerpts excerpts={excerpts} />
                    </div>
                )}
            {text === "" ? null : <Bubble variant="default" className="max-w-[80%]"><BubbleContent className="whitespace-pre-wrap">{text}</BubbleContent></Bubble>}
        </div>
    );
}

export function ApprovalCard({ toolName, input, canAlwaysAllow, pending, onAnswer }: {
    readonly toolName: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly canAlwaysAllow: boolean;
    readonly pending: boolean;
    readonly onAnswer: (decision: Decision) => void;
})
{
    const items = approvalItems(input, { full: true });

    return (
        <Card data-slot="approval" className="gap-3 border-warning px-4 py-4">
            <p className="flex items-center gap-2 font-medium">
                <ShieldCheck className="size-4 text-warning" aria-hidden />
                {approvalTitle(toolName, input)}
            </p>
            {items.length === 0
                ? null
                : (
                    <dl className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]">
                        {items.map((item) => (
                            <div key={item.label} className="flex flex-col gap-1">
                                <dt className="text-muted-foreground">{item.label}</dt>
                                <dd><pre className="max-h-60 overflow-auto rounded-md bg-muted px-3 py-2 font-mono text-[length:var(--ui-text-xs)] whitespace-pre-wrap break-all">{item.value}</pre></dd>
                            </div>
                        ))}
                    </dl>
                )}
            <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={pending} onClick={() => onAnswer("allow")}>허용</Button>
                {canAlwaysAllow ? <Button size="sm" variant="outline" disabled={pending} onClick={() => onAnswer("always")}>항상 허용</Button> : null}
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => onAnswer("deny")}>거부</Button>
                <span className="ml-auto text-[length:var(--ui-text-xs)] text-muted-foreground">{toolName}</span>
            </div>
        </Card>
    );
}

/** 바뀐 파일 카드. 실물 앱처럼 파일마다 +/− 를 보이고 맨 아래 「모두 보기」에 합을 적는다 */
export function ChangesCard({ files, onOpen }: { readonly files: ReadonlyArray<ChangedFile>; readonly onOpen: (path?: string) => void })
{
    const shown = files.slice(0, 5);
    const added = files.reduce((sum, file) => sum + file.added, 0);
    const removed = files.reduce((sum, file) => sum + file.removed, 0);
    const count = (file: { added: number; removed: number }) => (
        <span className="ml-auto shrink-0 font-mono tabular-nums">
            <span className="text-success">+{file.added}</span> <span className="text-destructive">−{file.removed}</span>
        </span>
    );

    return (
        <Card data-slot="changes" className="gap-0 py-1">
            {shown.map((file) => (
                <button key={file.path} type="button" className="flex items-center gap-3 px-4 py-2 text-left text-[length:var(--ui-text-sm)] hover:bg-muted/60" onClick={() => onOpen(file.path)}>
                    <span className="text-muted-foreground">{"<>"}</span>
                    <span className="truncate">{file.path.split("/").at(-1)}</span>
                    {count(file)}
                </button>
            ))}
            <button type="button" className="flex items-center gap-3 px-4 py-2 text-left text-[length:var(--ui-text-sm)] hover:bg-muted/60" onClick={() => onOpen()}>
                <span>모두 보기</span>
                {count({ added, removed })}
            </button>
        </Card>
    );
}

/** 도는 중 표시. 실물 앱처럼 「1분 25초 · 생각 중」을 적고 점이 깜박인다 */
export function RunningIndicator({ since, label }: { readonly since: number; readonly label: string })
{
    const [now, setNow] = useState(since);

    useEffect(() =>
    {
        setNow(Date.now());

        const timer = setInterval(() => setNow(Date.now()), 1000);

        return () => clearInterval(timer);
    }, [since]);

    return (
        <p data-slot="running" role="status" className="flex items-center gap-3 text-[length:var(--ui-text-sm)] text-muted-foreground">
            <span aria-hidden className="flex gap-1">
                <span className="size-1.5 animate-pulse rounded-full bg-warning" />
                <span className="size-1.5 animate-pulse rounded-full bg-warning [animation-delay:200ms]" />
            </span>
            {elapsed(now - since)} · {label}
        </p>
    );
}

/** 대기열의 말. 말풍선 아래에 「지금 보내기」와 빼기 단추가 선다 */
export function QueuedTurn({ queued, onSendNow, onRemove }: { readonly queued: QueuedMessage; readonly onSendNow: () => void; readonly onRemove: () => void })
{
    return (
        <div data-slot="queued" className="flex flex-col items-end gap-1">
            <div className="flex max-w-[80%] flex-wrap justify-end gap-2"><Excerpts excerpts={queued.excerpts} /></div>
            <Bubble variant="default" className="max-w-[80%] opacity-70"><BubbleContent className="whitespace-pre-wrap">{queued.text}</BubbleContent></Bubble>
            <div className="flex items-center gap-1 text-[length:var(--ui-text-xs)] text-muted-foreground">
                <span>대기 중</span>
                <Button variant="link" size="xs" onClick={onSendNow}>지금 보내기</Button>
                <Button variant="ghost" size="icon-xs" aria-label="대기열에서 빼기" onClick={onRemove}><X aria-hidden /></Button>
            </div>
        </div>
    );
}
