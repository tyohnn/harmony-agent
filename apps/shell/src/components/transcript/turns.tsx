"use client";

import { useEffect, useState } from "react";

import { Bubble, BubbleContent } from "@os-playground/ui/components/bubble";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Check, ChevronRight, Circle, CircleDashed, FileText, ShieldCheck, Terminal, X } from "@os-playground/ui/icons";
import { approvalItems, approvalTitle, personName, wideningNote, type Activity, type AllowRule, type Attachment, type ChangedFile, type Decision, type QueuedMessage, type RelayedBy as RelayedByView, type Todo, type Widening } from "@os-playground/session";

import { alwaysAllowNote } from "@/lib/permissionRules";
import { hasFinal } from "@/lib/templates";

import { runningLine } from "./runningLine";

/**
 * 대화의 줄들. 사용자 메시지 · 승인 카드 · 바뀐 파일 카드 · 작업 카드 · 실행 중 표시 · 대기열의 말 · 알림이다.
 *
 * ⚠ **첨부와 발췌는 말풍선 위에 따로 선다**(실물 앱의 화면 사진). 그림은 작은 그림으로, 발췌는 「발췌」 표가 붙은 카드로 선다.
 * ⚠ 승인 카드의 단추 이름은 「허용」 · 「항상 허용」 · 「거부」다. 실물의 코디네이터가 「허용」이 보이면 누르라고 안내한다.
 *    「항상 허용」은 서버가 받을 규칙을 질문에 실었을 때만 서고, 누르면 적힐 규칙의 글을 단추 위에 보인다(2026-11-11).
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
                    <button type="button" aria-label="발췌 제거" className="absolute top-1 right-1 rounded p-0.5 hover:bg-muted" onClick={() => onRemove(index)}>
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

/**
 * 에이전트가 전한 메시지(10c-4)의 머리. 사용자 메시지와 같은 자리에 서지만 누가 전했는지를 「카피가 전했어요」로 단다. 이름 뒤의 이 · 가는
 * 받침으로 선택한다. 코디네이터가 스레드에 전한 메시지는 스레드 칸에, 스레드의 에이전트가 코디네이터에게 전한 메시지는 채널 세션에 선다.
 */
function RelayedBy({ relay }: { readonly relay: RelayedByView })
{
    return (
        <p data-slot="relayed-by" className="text-[length:var(--ui-text-xs)] text-muted-foreground">
            <span className="font-medium text-foreground">{relay.name}</span>{hasFinal(relay.name) ? "이" : "가"} 전했어요
        </p>
    );
}

/**
 * 사람이 채널에서 남겨 코디네이터의 채널 세션(10c-5)에 온 말의 머리. 채널 세션에는 여러 사용자 메시지가 오므로 남긴 사람의 이름을 단다.
 * 이름 뒤에 조사를 붙이지 않는다(「나」에는 「가」가 맞지 않는다).
 */
function LeftBy({ person }: { readonly person: string })
{
    return <p data-slot="left-by" className="text-[length:var(--ui-text-xs)] font-medium text-muted-foreground">{person}</p>;
}

export function SaidTurn({ text, attachments, excerpts, relay, person, sessionFile }: {
    readonly text: string;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly excerpts: ReadonlyArray<string>;
    readonly relay?: RelayedByView;
    /** 사람이 채널에서 남긴 말이면 그 사람의 이름 */
    readonly person?: string;
    readonly sessionFile: (path: string) => string;
})
{
    return (
        <div className="flex flex-col items-end gap-2">
            {relay === undefined ? null : <RelayedBy relay={relay} />}
            {person === undefined ? null : <LeftBy person={person} />}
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

/**
 * 승인 카드. DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 것(`widening`)이면 그 자리의 이름으로 묻고, 다른 사람도 보게 된다는 한 줄을 함께
 * 세운다(2026-11-06).
 */
export function ApprovalCard({ toolName, input, canAlwaysAllow, rules, pending, onAnswer, note, widening }: {
    readonly toolName: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly canAlwaysAllow: boolean;
    /** 「항상 허용」으로 답하면 적힐 규칙. 옛 질문에는 없다 */
    readonly rules?: ReadonlyArray<AllowRule>;
    readonly widening?: Widening;
    readonly pending: boolean;
    readonly onAnswer: (decision: Decision) => void;
    /** 단추 대신 설 한 줄(`approvalNote`). 남이 시작한 턴이면 기다리는 중(12b), 다른 사람이 만든 프로젝트면 보기만 한다(2026-11-18) */
    readonly note?: string;
})
{
    const items = approvalItems(input, { full: true }, widening);
    const always = canAlwaysAllow && note === undefined ? alwaysAllowNote(rules) : undefined;

    return (
        <Card data-slot="approval" {...(widening === undefined ? {} : { "data-widening": widening.place })} className="gap-3 border-warning px-4 py-4">
            <p className="flex items-center gap-2 font-medium">
                <ShieldCheck className="size-4 text-warning" aria-hidden />
                {approvalTitle(toolName, input, widening)}
            </p>
            {widening === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{wideningNote(widening)}</p>}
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
            {always === undefined
                ? null
                : (
                    <div data-slot="always-allow-rules" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)] text-muted-foreground">
                        <p>{always.text}</p>
                        <ul className="flex flex-col gap-1">
                            {always.items.map((item) => <li key={item}><code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[length:var(--ui-text-xs)] break-all text-foreground">{item}</code></li>)}
                        </ul>
                    </div>
                )}
            <div className="flex flex-wrap items-center gap-2">
                {note === undefined
                    ? (
                        <>
                            <Button size="sm" disabled={pending} onClick={() => onAnswer("allow")}>허용</Button>
                            {canAlwaysAllow ? <Button size="sm" variant="outline" disabled={pending} onClick={() => onAnswer("always")}>항상 허용</Button> : null}
                            <Button size="sm" variant="ghost" disabled={pending} onClick={() => onAnswer("deny")}>거부</Button>
                        </>
                    )
                    : <p role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{note}</p>}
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

/**
 * 실행되는 턴의 작업 카드. 실물의 「마지막 메시지 이전의 플랜」 카드를 따른다(화면 사진, 2026-11-05).
 *
 * ⚠ 끝낸 작업은 채운 체크 원, 진행 중인 작업은 점선 원, 남은 작업은 빈 원을 단다. 줄은 길면 말줄임으로 자른다.
 * ⚠ 보일 작업은 `planSnapshot` 이 선택한다. 목록 전체는 「계획」 사이드 패널에 있다.
 */
export function PlanCard({ todos }: { readonly todos: ReadonlyArray<Todo> })
{
    return (
        <Card data-slot="plan" className="gap-2 px-4 py-3 text-[length:var(--ui-text-sm)]">
            <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">마지막 메시지 이전의 플랜</p>
            <ul className="flex flex-col gap-1.5">
                {todos.map((todo, index) => (
                    <li key={todo.id ?? index} data-status={todo.status} className="flex min-w-0 items-center gap-2">
                        <TodoMark status={todo.status} />
                        <span className={todo.status === "completed" ? "truncate text-muted-foreground" : "truncate"}>{todo.content}</span>
                    </li>
                ))}
            </ul>
        </Card>
    );
}

function TodoMark({ status }: { readonly status: string })
{
    if (status === "completed")
    {
        return (
            <span role="img" aria-label="끝남" className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted-foreground text-card">
                <Check className="size-2.5" strokeWidth={3} aria-hidden />
            </span>
        );
    }

    return (
        <span role="img" aria-label={status === "in_progress" ? "진행 중" : "남음"} className="flex size-4 shrink-0 text-muted-foreground">
            {status === "in_progress" ? <CircleDashed className="size-4" aria-hidden /> : <Circle className="size-4" aria-hidden />}
        </span>
    );
}

/** 실행 중의 깜박이는 점 셋. 하위 에이전트의 페이지는 글 없이 이것만 맨 아래에 세운다 */
export function RunningDots()
{
    return (
        <span aria-hidden className="flex shrink-0 gap-1">
            <span className="size-1.5 animate-pulse rounded-full bg-warning motion-reduce:animate-none" />
            <span className="size-1.5 animate-pulse rounded-full bg-warning [animation-delay:300ms] motion-reduce:animate-none" />
            <span className="size-1.5 animate-pulse rounded-full bg-warning [animation-delay:600ms] motion-reduce:animate-none" />
        </span>
    );
}

/**
 * 턴의 끝에 서는 백그라운드 칩. 실물의 「백그라운드 명령어 1개 완료, 2개 실행 중 ›」 카드를 따른다(화면 사진, 2026-11-05).
 * 왼쪽에 아이콘, 오른쪽에 › 가 서고 누르면 백그라운드 작업 사이드 패널이 열린다. 글은 `backgroundChip` 이 짓는다.
 */
export function BackgroundChip({ text, onOpen }: { readonly text: string; readonly onOpen: () => void })
{
    return (
        <button
            type="button"
            data-slot="background-chip"
            className="flex w-full items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-left text-[length:var(--ui-text-sm)] hover:bg-muted/60"
            onClick={onOpen}
        >
            <Terminal className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{text}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
    );
}

/**
 * 실행 중 표시. 점이 깜박이고 그 뒤에 한 줄이 선다(`runningLine`). 걸린 시간은 1초마다 다시 잰다.
 *
 * ⚠ 지금 시각은 효과 안에서만 읽는다. 렌더 중에 시계를 읽으면 서버와 브라우저의 그림이 어긋난다.
 * ⚠ 펼칠 표(▸)는 아직 아무것도 펼치지 않는다. 실물이 무엇을 펼치는지 사진으로 확인하지 못했다.
 */
export function RunningIndicator({ since, activity, turnTokens }: { readonly since: number; readonly activity: Activity; readonly turnTokens: number })
{
    const [now, setNow] = useState(since);

    useEffect(() =>
    {
        setNow(Date.now());

        const timer = setInterval(() => setNow(Date.now()), 1000);

        return () => clearInterval(timer);
    }, [since]);

    const line = runningLine(activity, now - since, turnTokens);

    return (
        <p data-slot="running" role="status" className="flex min-w-0 items-center gap-3 text-[length:var(--ui-text-sm)] text-muted-foreground">
            <RunningDots />
            {line.kind === "tool"
                ? (
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{line.label}</span>{" "}
                        <span className="shrink-0 tabular-nums">{line.time}</span>{" "}
                        {line.more ? <ChevronRight className="size-3.5 shrink-0" aria-hidden /> : null}
                    </span>
                )
                : <span className="truncate tabular-nums">{line.text}</span>}
        </p>
    );
}

/**
 * 대기열의 말. 실물처럼 말풍선 오른쪽 아래에 「지금 보내기」가 작은 흐린 링크로 선다.
 *
 * ⚠ 제거 단추는 실물 사진에 없어서 그 줄에 마우스를 올리거나 키보드로 닿을 때만 보인다.
 * ⚠ 「대기 중」은 화면에 보이지 않고 화면 읽기 프로그램에만 읽힌다. 흐린 말풍선이 그 상태를 보인다.
 * ⚠ 손잡이(`controls`)를 주지 않으면(다른 사람이 만든 프로젝트의 세션, 2026-11-18) 「지금 보내기」와 제거 단추를 세우지 않는다.
 */
export function QueuedTurn({ queued, controls }: { readonly queued: QueuedMessage; readonly controls?: { readonly onSendNow: () => void; readonly onRemove: () => void } })
{
    return (
        <div data-slot="queued" className="group flex flex-col items-end gap-1">
            {queued.relay === undefined ? null : <RelayedBy relay={queued.relay} />}
            {queued.person === undefined ? null : <LeftBy person={queued.person} />}
            {queued.excerpts.length === 0 ? null : <div className="flex max-w-[80%] flex-wrap justify-end gap-2"><Excerpts excerpts={queued.excerpts} /></div>}
            <Bubble variant="default" className="max-w-[80%] opacity-70"><BubbleContent className="whitespace-pre-wrap">{queued.text}</BubbleContent></Bubble>
            <div className="flex items-center gap-1 text-[length:var(--ui-text-xs)]">
                <span className="sr-only">대기 중</span>
                {controls === undefined ? null : <QueueControls {...controls} />}
            </div>
        </div>
    );
}

function QueueControls({ onSendNow, onRemove }: { readonly onSendNow: () => void; readonly onRemove: () => void })
{
    return (
        <>
            <Button
                variant="ghost"
                size="icon-xs"
                aria-label="대기열에서 제거"
                className="text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                onClick={onRemove}
            >
                <X aria-hidden />
            </Button>
            <Button variant="link" size="xs" className="h-auto px-0 text-muted-foreground hover:text-foreground" onClick={onSendNow}>지금 보내기</Button>
        </>
    );
}
