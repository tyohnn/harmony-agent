"use client";

import { useOptimistic, useState, useTransition } from "react";

import { PendingText } from "@os-playground/blocks/pending";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Input } from "@os-playground/ui/components/input";

import { ErrorText } from "@/components/screen/ErrorText";
import { createLinkAction, revokeLinkAction } from "@/app/(app)/_lib/browserLinkActions";
import { BrowserLinks, LINK_STATE_LABEL, linkState, type BrowserLinkSummary } from "@/lib/browserLinksApi";
import { monthDay } from "@/lib/format";
import type { Sent } from "@/lib/request";
import { useNow } from "@/lib/useNow";

/**
 * 「브라우저 연결」(2026-11-09). 사람이 자기 Chrome 에 깐 확장에 넣을 연결 코드(잇기 열쇠)를 만들고, 연결한 브라우저를 보고 끊는다
 * (`docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md`).
 *
 * ⚠ 열쇠는 만든 직후 한 번만 보인다. 장부에는 해시만 남아 다시 보여 줄 수 없다.
 * ⚠ 열쇠는 사람의 것이라 조직을 바꿔도 같은 목록이다.
 * ⚠ 상태(이어짐 · 꺼짐)는 확장이 마지막으로 물은 때로 정한다(`linkState`). 30초마다 다시 셈한다.
 * ⚠ **목록은 서버가 읽어 넘긴다**(`loadBrowserLinks`). 만들기 · 끊기는 Server Action 이고 끝나면 서버가 다시 그린다. 연결 코드는 액션의 답으로 받아
 *    이 화면의 상태에만 두므로 서버가 다시 그려도 사라지지 않는다. 끊기는 먼저 「연결 끊김」으로 그린다(`useOptimistic`). 머리(`ScreenFrame`)는 페이지가 세운다.
 */
function CopyRow({ label, value }: { readonly label: string; readonly value: string })
{
    const [copied, setCopied] = useState<"copied" | "failed" | null>(null);

    return (
        <div className="flex items-center gap-2">
            <Input readOnly aria-label={label} value={value} className="flex-1 font-mono text-[length:var(--ui-text-xs)]" onFocus={(event) => event.target.select()} />
            <Button type="button" variant="outline" onClick={() => void (navigator.clipboard?.writeText(value) ?? Promise.reject(new Error("클립보드 없음"))).then(() => setCopied("copied")).catch(() => setCopied("failed"))}>
                {copied === "copied" ? "복사했어요" : `${label} 복사하기`}
            </Button>
            {copied === "failed" ? <ErrorText size="sm">복사하지 못했어요. 칸을 눌러 직접 복사해 주세요.</ErrorText> : null}
        </div>
    );
}

function CreateForm()
{
    const [label, setLabel] = useState("");
    const [token, setToken] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    return (
        <Card className="flex flex-col gap-3 p-4">
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-[length:var(--ui-text-sm)] text-muted-foreground">
                <li>Chrome에 확장 「OS Playground 브라우저 연결」을 설치해요.</li>
                <li>이 브라우저의 이름을 적고 연결 코드를 만들어요.</li>
                <li>확장의 설정에 창 주소와 연결 코드를 붙여 넣어요.</li>
            </ol>
            <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) =>
                {
                    event.preventDefault();
                    setError(null);
                    startTransition(async () =>
                    {
                        const sent = await createLinkAction(label);

                        if (!sent.ok)
                        {
                            setError(sent.error);

                            return;
                        }

                        setLabel("");
                        setToken(sent.value.token);
                    });
                }}
            >
                <Input aria-label="브라우저 이름" placeholder="예: 회사 노트북" maxLength={60} className="min-w-64 flex-1" value={label} onChange={(event) => setLabel(event.target.value)} />
                <Button type="submit" disabled={saving || label.trim() === ""}>연결 코드 만들기</Button>
            </form>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            {token === null
                ? null
                : (
                    <div className="flex flex-col gap-1.5">
                        <CopyRow key={`origin-${token}`} label="창 주소" value={window.location.origin} />
                        <CopyRow key={token} label="연결 코드" value={token} />
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">연결 코드는 지금만 보여요. 잃어버리면 새로 만들어야 해요.</p>
                    </div>
                )}
        </Card>
    );
}

function LinkRow({ link, now, onRevoked }: { readonly link: BrowserLinkSummary; readonly now: number; readonly onRevoked: (id: string) => void })
{
    const [asking, setAsking] = useState(false);
    const state = linkState(link, now);

    return (
        <li className="flex items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 truncate font-medium">{link.label}</span>
            <Badge variant={state === "live" ? "default" : "secondary"}>{LINK_STATE_LABEL[state]}</Badge>
            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{monthDay(link.createdAt)}</span>
            {state === "revoked"
                ? null
                : (
                    <>
                        <Button type="button" variant="ghost" aria-label={`${link.label} 연결 끊기`} onClick={() => setAsking(true)}>연결 끊기</Button>
                        <AlertDialog open={asking} onOpenChange={setAsking}>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>{link.label} 브라우저의 연결을 끊을까요?</AlertDialogTitle>
                                    <AlertDialogDescription>에이전트가 이 브라우저를 더 쓰지 못해요. 다시 연결하려면 새 연결 코드를 만들어야 해요.</AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>닫기</AlertDialogCancel>
                                    <AlertDialogAction
                                        variant="destructive"
                                        onClick={() =>
                                        {
                                            setAsking(false);
                                            onRevoked(link.id);
                                        }}
                                    >
                                        연결 끊기
                                    </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </>
                )}
        </li>
    );
}

export function BrowserLinkScreen({ view }: { readonly view: Sent<typeof BrowserLinks.Type> | null })
{
    const [, startTransition] = useTransition();
    const [links, markRevoked] = useOptimistic(
        view?.ok === true ? view.value.links : undefined,
        (current: ReadonlyArray<BrowserLinkSummary> | undefined, revoked: { readonly id: string; readonly at: string }) =>
            current?.map((link) => (link.id === revoked.id ? { ...link, revokedAt: revoked.at } : link)),
    );
    const [error, setError] = useState<string | null>(null);
    const now = useNow(30_000, true);

    const revoke = (id: string): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            markRevoked({ id, at: new Date().toISOString() });

            const sent = await revokeLinkAction(id);

            setError(sent.ok ? null : sent.error);
        });
    };

    return (
        <>
            <CreateForm />
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            {view !== null && !view.ok
                ? <ErrorText size="sm">{view.error}</ErrorText>
                : (
                    <Card className="p-0">
                        <ul aria-label="연결한 브라우저" aria-busy={view === null || undefined} className="divide-y">
                            {links === undefined || now === undefined
                                ? [5, 7].map((length) => (
                                    <li key={length} aria-hidden className="flex items-center gap-3 px-4 py-3">
                                        <span className="min-w-0 flex-1 truncate font-medium"><PendingText length={length} /></span>
                                    </li>
                                ))
                                : links.length === 0
                                    ? <li className="px-4 py-3 text-muted-foreground">아직 연결한 브라우저가 없어요.</li>
                                    : links.map((link) => <LinkRow key={link.id} link={link} now={now} onRevoked={revoke} />)}
                        </ul>
                    </Card>
                )}
        </>
    );
}
