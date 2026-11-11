"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Textarea } from "@os-playground/ui/components/textarea";
import { ArrowLeft, Circle, CircleCheck, GitBranch, Loader, Reply } from "@os-playground/ui/icons";
import type { Call } from "@os-playground/session";

import { completeDmThread, listDmThreads, openDmThread, repliesByTurn, threadGroups, threadOfCall, type DmKind, type DmThreadRow } from "@/lib/dmThreads";
import { paths } from "@/lib/paths";

/**
 * DM 스레드의 화면 조각(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * - 본문: 에이전트가 `thread.open` 으로 연 자리의 스레드 카드(`ThreadCards`), 사람이 답에서 연 스레드의 「답글 n개」와 「스레드에서 답하기」(`ReplyThreads`, 대화 상자는 `useStartThread` 하나).
 * - 오른쪽 「스레드」 곁칸: 내 답변 대기 중 · 진행 중 · 해결됨(`ThreadPanel`). 해결됨은 접혀 선다.
 * - 세션 머리: DM 의 「스레드 n」, 스레드 화면의 DM 으로 돌아가기와 「완료하기」(`DmHeaderExtra` · `ThreadBar`).
 *
 * ⚠ 묶음 · 카드 · 답글 수를 가리는 규칙은 `lib/dmThreads.ts` 에 있다. 여기서는 그 결과를 그리기만 한다.
 */
export function useDmThreads(sessionId: string, enabled: boolean, revision: number): ReadonlyArray<DmThreadRow>
{
    const [threads, setThreads] = useState<ReadonlyArray<DmThreadRow>>([]);

    // ⚠ DM 의 사건이 늘 때마다(스레드 카드 · 끝남 알림) 다시 읽는다
    useEffect(() =>
    {
        let cancelled = false;

        if (enabled)
        {
            void listDmThreads(sessionId).then((found) =>
            {
                if (!cancelled)
                {
                    setThreads(found);
                }
            });
        }

        return () =>
        {
            cancelled = true;
        };
    }, [sessionId, enabled, revision]);

    return threads;
}

function StatusIcon({ thread }: { readonly thread: Pick<DmThreadRow, "done" | "status"> | undefined })
{
    if (thread?.done === true)
    {
        return <CircleCheck aria-label="해결됨" className="shrink-0 text-success" />;
    }

    return thread?.status === "running" || thread?.status === "starting"
        ? <Loader aria-label="진행 중" className="shrink-0 animate-spin text-muted-foreground" />
        : <Circle aria-label="내 답변 대기 중" className="shrink-0 text-warning" />;
}

/** 본문의 스레드 카드. `thread.open` 호출 하나가 카드 하나다 */
export function ThreadCards({ calls, threads }: { readonly calls: ReadonlyArray<Call>; readonly threads: ReadonlyArray<DmThreadRow> })
{
    const opened = calls.flatMap((call) =>
    {
        const thread = threadOfCall(call);

        return thread === undefined ? [] : [thread];
    });

    return opened.map((thread) => (
        <Link
            key={thread.id}
            data-slot="thread-card"
            href={paths.session(thread.id)}
            className="mt-2 flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-[length:var(--ui-text-sm)] hover:bg-muted"
        >
            <StatusIcon thread={threads.find((row) => row.id === thread.id)} />
            <span className="min-w-0 truncate">{thread.title}</span>
        </Link>
    ));
}

/** 답 아래의 「답글 n개」와 「스레드에서 답하기」. 그 답에서 연 스레드가 여럿이면 첫 스레드로 간다. 대화 상자는 화면에 하나(`useStartThread`)다 */
export function ReplyThreads({ turn, threads, onStart }: { readonly turn: number; readonly threads: ReadonlyArray<DmThreadRow>; readonly onStart: (turn: number) => void })
{
    const replies = repliesByTurn(threads).get(turn);
    const first = replies?.threads[0];

    return (
        <div data-slot="reply-threads" className="mt-1 flex items-center justify-end gap-1">
            {replies === undefined || first === undefined || replies.count === 0
                ? null
                : (
                    <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.session(first)} />}>
                        <Reply data-icon="inline-start" aria-hidden />
                        {`답글 ${replies.count}개`}
                    </Button>
                )}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onStart(turn)}>
                <GitBranch data-icon="inline-start" aria-hidden />
                스레드에서 답하기
            </Button>
        </div>
    );
}

/** 「스레드에서 답하기」의 대화 상자 하나와 그것을 여는 함수. 화면이 하나만 세우고 답마다 차례만 넘긴다 */
export function useStartThread(sessionId: string): { readonly start: (turn: number) => void; readonly dialog: ReactNode }
{
    const router = useRouter();
    const [turn, setTurn] = useState<number | null>(null);
    const [text, setText] = useState("");
    const [failed, setFailed] = useState(false);
    const close = (): void =>
    {
        setTurn(null);
        setFailed(false);
    };

    const dialog = (
        <Dialog open={turn !== null} onOpenChange={(open) => (open ? undefined : close())}>
            <DialogContent>
                <DialogHeader><DialogTitle>스레드에서 답하기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-3"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();

                        if (turn === null)
                        {
                            return;
                        }

                        void openDmThread(sessionId, text, turn).then((id) =>
                        {
                            setFailed(id === undefined);

                            if (id !== undefined)
                            {
                                close();
                                setText("");
                                router.push(paths.session(id));
                            }
                        });
                    }}
                >
                    <Textarea aria-label="스레드에 보낼 말" rows={4} value={text} autoFocus onChange={(event) => setText(event.target.value)} />
                    {failed ? <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">스레드를 열지 못했어요. 다시 보내 주세요.</p> : null}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={close}>닫기</Button>
                        <Button type="submit" disabled={text.trim() === ""}>보내기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );

    return { start: setTurn, dialog };
}

function ThreadRow({ thread }: { readonly thread: DmThreadRow })
{
    return (
        <li>
            <Link href={paths.session(thread.id)} className="flex flex-col gap-0.5 rounded-md px-3 py-2 hover:bg-muted">
                <span className="flex min-w-0 items-center gap-2">
                    {/* ⚠ 상태는 묶음 제목이 이미 말해서 줄의 아이콘은 읽지 않는다 */}
                    <span aria-hidden className="flex"><StatusIcon thread={thread} /></span>
                    <span className="min-w-0 truncate">{thread.title}</span>
                    {thread.replies === 0 ? null : <span className="ml-auto shrink-0 text-[length:var(--ui-text-xs)] tabular-nums text-muted-foreground">{`답글 ${thread.replies}개`}</span>}
                </span>
                {thread.summary === "" ? null : <span className="truncate pl-6 text-[length:var(--ui-text-xs)] text-muted-foreground">{thread.summary}</span>}
            </Link>
        </li>
    );
}

function Group({ label, threads, folded }: { readonly label: string; readonly threads: ReadonlyArray<DmThreadRow>; readonly folded?: boolean })
{
    const [open, setOpen] = useState(folded !== true);

    if (threads.length === 0)
    {
        return null;
    }

    return (
        <section aria-label={label} className="flex flex-col gap-1">
            <button type="button" className="px-3 text-left text-[length:var(--ui-text-sm)] text-muted-foreground" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
                {`${label} · ${threads.length}`}
            </button>
            {open ? <ul className="flex flex-col">{threads.map((thread) => <ThreadRow key={thread.id} thread={thread} />)}</ul> : null}
        </section>
    );
}

/** 오른쪽 「스레드」 곁칸 */
export function ThreadPanel({ threads }: { readonly threads: ReadonlyArray<DmThreadRow> })
{
    const groups = threadGroups(threads);

    return threads.length === 0
        ? <p className="px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 스레드가 없어요.</p>
        : (
            <div className="flex flex-col gap-4 py-3">
                <Group label="내 답변 대기 중" threads={groups.waiting} />
                <Group label="진행 중" threads={groups.running} />
                <Group label="해결됨" threads={groups.done} folded />
            </div>
        );
}

/** 스레드 화면의 머리에 서는 DM 으로 돌아가기와 「완료하기」. 끝내지 못하면 그 자리에 알린다 */
export function ThreadBar({ threadId, parent, done }: { readonly threadId: string; readonly parent: string; readonly done: boolean })
{
    const [completing, setCompleting] = useState(false);
    const [failed, setFailed] = useState(false);

    return (
        <>
            {failed ? <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">완료하지 못했어요. 다시 눌러 주세요.</span> : null}
            <Button variant="ghost" size="sm" aria-label="DM으로 돌아가기" nativeButton={false} render={<Link href={paths.session(parent)} />}>
                <ArrowLeft data-icon="inline-start" aria-hidden />
                DM
            </Button>
            <Button
                variant="ghost"
                size="sm"
                disabled={done || completing}
                onClick={() =>
                {
                    setCompleting(true);
                    void completeDmThread(threadId).then((ok) => setFailed(!ok)).finally(() => setCompleting(false));
                }}
            >
                <CircleCheck data-icon="inline-start" aria-hidden />
                {done ? "완료됨" : "완료하기"}
            </Button>
        </>
    );
}

/** 세션 머리에 서는 DM 의 조각. DM 이면 「스레드 n」, DM 스레드면 돌아가기와 「완료하기」, 그 밖이면 아무것도 없다 */
export function DmHeaderExtra({ kind, threadId, threadCount, threadsOpen, done, onToggleThreads }: {
    readonly kind: DmKind;
    readonly threadId: string;
    readonly threadCount: number;
    readonly threadsOpen: boolean;
    readonly done: boolean;
    readonly onToggleThreads: () => void;
})
{
    if (kind.kind === "dm")
    {
        return <Button variant={threadsOpen ? "secondary" : "ghost"} size="sm" aria-pressed={threadsOpen} onClick={onToggleThreads}>{`스레드 ${threadCount}`}</Button>;
    }

    return kind.kind === "thread" ? <ThreadBar threadId={threadId} parent={kind.parent} done={done} /> : null;
}
