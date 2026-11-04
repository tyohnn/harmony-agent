"use client";

import { use, useMemo, useState } from "react";

import { ChatPane, ChatRail, ChatSplit } from "@os-playground/blocks/chat-shell";
import { Conversation } from "@os-playground/blocks/conversation";
import { PromptInput } from "@os-playground/blocks/prompt-input";
import { Button } from "@os-playground/ui/components/button";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { fold, type Decision } from "@os-playground/session";

import { resultLine, statusNote, toConversation } from "@/lib/conversation";
import { paths } from "@/lib/paths";
import { useSessionEvents } from "@/lib/useSessionEvents";

import { EventLog } from "./EventLog";

/**
 * 세션 하나. 사건을 받아 화면 상태로 접고 대화 블록으로 그린다. 차례가 끝나면 아래 칸에서 이어 말한다.
 *
 * ⚠ 승인의 답을 보낸 뒤에는 다음 사건이 올 때까지 단추를 잠근다. 같은 물음에 두 번 답하면 서버가 둘째를 404 로 버린다.
 * ⚠ 이어 말하는 칸은 차례가 도는 동안 잠근다. 서버도 도는 차례가 있으면 409 로 답한다.
 * ⚠ 사건 곁칸(`EventLog`)은 머리의 단추로 연다. 개발 도구라 처음에는 닫아 둔다.
 * ⚠ **기둥에 `h-full` 을 준다.** 곁칸을 열면 기둥이 너비 손잡이의 칸 안에 서는데, 그 칸은 높이를 묶지 않아 대화가 길면 아래의
 *    입력칸이 화면 밖으로 밀렸다(2026-11-04 화면 사진).
 */
const post = async (url: string, body: unknown): Promise<Response> =>
    await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function SessionScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const { events, lost } = useSessionEvents(id);
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const [answering, setAnswering] = useState(false);
    const [sending, setSending] = useState(false);
    const [draft, setDraft] = useState("");
    const [failure, setFailure] = useState<string | null>(null);
    const [panel, setPanel] = useState(false);

    const respond = (requestId: string, decision: Decision): void =>
    {
        setAnswering(true);
        setFailure(null);

        void post(paths.permissionsApi(id), { requestId, decision })
            .then((response) => setFailure(response.ok ? null : "답을 넘기지 못했어요. 이미 답한 물음일 수 있어요."))
            .catch(() => setFailure("답을 넘기지 못했어요. 창의 서버가 떠 있는지 확인해 주세요."))
            .finally(() => setAnswering(false));
    };

    const busy = view.status === "starting" || view.status === "running" || view.status === "waiting";

    const send = (): void =>
    {
        const text = draft.trim();

        if (text === "" || busy || sending)
        {
            return;
        }

        setSending(true);
        setFailure(null);

        void post(paths.messagesApi(id), { text })
            .then((response) =>
            {
                if (response.ok)
                {
                    setDraft("");

                    return;
                }

                setFailure(response.status === 409 ? "도는 차례가 끝난 뒤에 보내 주세요." : "말을 보내지 못했어요. 다시 보내 주세요.");
            })
            .catch(() => setFailure("말을 보내지 못했어요. 창의 서버가 떠 있는지 확인해 주세요."))
            .finally(() => setSending(false));
    };

    const turns = toConversation(view, respond, answering);
    const first = view.turns.find((turn) => turn.kind === "said");
    const summary = resultLine(view);
    const problem = lost ? "세션을 찾을 수 없어요. 새 세션을 열어 주세요." : (view.error ?? failure);

    const pane = (
        <ChatPane
            title={first?.text ?? "세션"}
            lead={<SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />}
            note={statusNote(view)}
            actions={(
                <Button variant="ghost" size="sm" aria-pressed={panel} onClick={() => setPanel((open) => !open)}>
                    사건 {events.length}
                </Button>
            )}
            scroll={false}
            className="h-full"
        >
            <Conversation turns={turns} className="min-h-0" contentClassName="mx-auto w-full max-w-3xl px-4 py-6" />
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-4">
                {problem === null ? null : <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{problem}</p>}
                {summary === undefined ? null : <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">{summary}</p>}
                <PromptInput value={draft} onValueChange={setDraft} onSubmit={send} disabled={busy || sending || lost} rows={2} placeholder="이어서 말하기" />
            </div>
        </ChatPane>
    );

    return <ChatSplit pane={pane} {...(panel ? { side: <ChatRail><EventLog events={events} /></ChatRail> } : {})} />;
}
