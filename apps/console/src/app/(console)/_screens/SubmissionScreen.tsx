"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@os-playground/ui/components/alert-dialog";
import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { CHECK_NAMES, eventText, SUBMISSION_STATUS, SubmissionScreenView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 제출 하나(7c-3 · 7c-4). 개발자와 심사자가 함께 본다. 검사 · 1차 검토와 심사의 이벤트 · 테스트 케이스 · 스킬의 본문을 보이고, 할 수 있는 이에게만 단추가
 * 선다: 심사자는 심사 시작 · 승인 · 거절(이유), 개발자는 제출 취소 · 게시.
 *
 * ⚠ 리뷰 계정은 심사자에게만 풀려 온다. 개발자에게는 넣었는지만 보인다.
 */
const Moved = Schema.Unknown;

function Cases({ title, cases }: { readonly title: string; readonly cases: SubmissionScreenView["submission"]["review"]["positive"] })
{
    return (
        <section aria-label={title} className="flex flex-col gap-1">
            <h3 className="text-[length:var(--ui-text-sm)] font-medium">{title}</h3>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-[length:var(--ui-text-sm)]">
                {cases.map((entry, index) => <li key={index}>「{entry.prompt}」{entry.tool === undefined ? "" : ` → ${entry.tool}`} → {entry.expected}</li>)}
            </ol>
        </section>
    );
}

export function SubmissionScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [view, setView] = useState<SubmissionScreenView | undefined | null>(null);
    const [note, setNote] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback((): void =>
    {
        void read(SubmissionScreenView, paths.submissionApi(id)).then(setView);
    }, [id]);

    useEffect(load, [load]);

    if (view === null)
    {
        return <ScreenFrame title="제출"><div aria-busy /></ScreenFrame>;
    }

    if (view === undefined)
    {
        return <ScreenFrame title="제출"><ErrorText>제출을 찾지 못했어요.</ErrorText></ScreenFrame>;
    }

    const act = (action: "withdraw" | "start" | "approve" | "reject" | "publish"): void =>
    {
        setBusy(true);
        setError(null);
        void send(Moved, paths.submissionActionApi(id, action), json("POST", note.trim() === "" ? {} : { note })).then((sent) =>
        {
            setBusy(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setNote("");
            load();
        });
    };

    const { submission, version } = view;
    const status = SUBMISSION_STATUS[submission.status];
    const reviewer = view.role?.reviewer === true;
    const owner = view.role?.owner === true;
    const deciding = reviewer && (submission.status === "submitted" || submission.status === "in_review");

    return (
        <ScreenFrame title={`${version.read.displayName} ${version.read.version}`}>
            <div className="-mt-3 flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                <span data-slot="submission-status"><StatusBadge tone={status.tone} label={status.label} /></span>
                <span>{view.publisherName ?? "개발자"}</span>
                <span aria-hidden>·</span>
                <code>{version.read.appId}</code>
                {submission.needsReviewer ? <span>심사자가 직접 봐요.</span> : <span>검사만으로 승인했어요.</span>}
                {submission.status === "published" ? <Link href={paths.storeApp(version.read.appId)} className="underline-offset-4 hover:underline">스토어에서 보기</Link> : null}
            </div>
            <Card className="gap-2 px-4 py-4">
                <h2 className="font-medium">심사 기록</h2>
                <ol aria-label="심사 기록" className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]">
                    {view.events.map((event, index) => (
                        <li key={index} data-event={event.kind}>
                            <span className="font-medium">{eventText(event)}</span>
                            {event.note === undefined ? null : <p className="text-muted-foreground">{event.note}</p>}
                        </li>
                    ))}
                </ol>
            </Card>
            <Card className="gap-2 px-4 py-4">
                <h2 className="font-medium">검사</h2>
                <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
                    {submission.checks.map((check) => <li key={check.name}><Badge variant={check.ok ? "secondary" : "destructive"}>{check.ok ? "통과" : "고칠 것"}</Badge> {CHECK_NAMES[check.name] ?? check.name}</li>)}
                </ul>
            </Card>
            <Card className="gap-3 px-4 py-4">
                <h2 className="font-medium">리뷰 정보</h2>
                <p className="text-[length:var(--ui-text-sm)]">{submission.review.releaseNotes}</p>
                <Cases title="성공 케이스" cases={submission.review.positive} />
                <Cases title="실패 케이스" cases={submission.review.negative} />
                {submission.review.videoUrl === undefined ? null : <a href={submission.review.videoUrl} target="_blank" rel="noreferrer" className="text-[length:var(--ui-text-sm)] underline-offset-4 hover:underline">데모 영상</a>}
                {view.account === undefined
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{view.hasAccount ? "리뷰 계정을 넣었어요. 심사자에게만 보여요." : "리뷰 계정이 없어요."}</p>
                    : <p className="text-[length:var(--ui-text-sm)]"><span className="text-muted-foreground">리뷰 계정</span> <span data-slot="review-account" className="block whitespace-pre-line">{view.account}</span></p>}
            </Card>
            {Object.keys(view.skillFiles).length === 0
                ? null
                : (
                    <Card className="gap-2 px-4 py-4">
                        <h2 className="font-medium">스킬</h2>
                        {Object.entries(view.skillFiles).map(([path, body]) => <details key={path}><summary className="text-[length:var(--ui-text-sm)]">{path}</summary><pre className="overflow-x-auto whitespace-pre-wrap text-[length:var(--ui-text-xs)]">{body}</pre></details>)}
                    </Card>
                )}
            {deciding
                ? (
                    <section aria-label="결정" className="flex flex-col gap-3">
                        <Field>
                            <FieldLabel htmlFor="review-note">메모 (거절할 때는 사유)</FieldLabel>
                            <Textarea id="review-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
                        </Field>
                        <div className="flex gap-2">
                            {submission.status === "submitted" ? <Button variant="ghost" disabled={busy} onClick={() => act("start")}>심사 시작</Button> : null}
                            <Button disabled={busy} onClick={() => act("approve")}>승인</Button>
                            <Button variant="outline" disabled={busy} onClick={() => act("reject")}>거절</Button>
                        </div>
                    </section>
                )
                : null}
            {owner
                ? (
                    <div className="flex gap-2">
                        {submission.status === "approved" ? <Button disabled={busy} onClick={() => act("publish")}>스토어에 게시</Button> : null}
                        {submission.status === "submitted" || submission.status === "in_review" ? (
                            <AlertDialog>
                                <AlertDialogTrigger render={<Button variant="ghost" disabled={busy} />}>제출 취소</AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>제출을 취소할까요?</AlertDialogTitle>
                                        <AlertDialogDescription>심사가 멈추고, 다시 심사받으려면 새로 내야 해요.</AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>닫기</AlertDialogCancel>
                                        <AlertDialogAction variant="destructive" onClick={() => act("withdraw")}>취소하기</AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                            </AlertDialog>
                        ) : null}
                    </div>
                )
                : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </ScreenFrame>
    );
}
