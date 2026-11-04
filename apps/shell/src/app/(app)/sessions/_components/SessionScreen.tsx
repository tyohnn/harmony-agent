"use client";

import { use, useMemo, useState } from "react";

import { ChatPane } from "@os-playground/blocks/chat-shell";
import { Conversation } from "@os-playground/blocks/conversation";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { fold, type Decision } from "@os-playground/session";

import { resultLine, statusNote, toConversation } from "@/lib/conversation";
import { paths } from "@/lib/paths";
import { useSessionEvents } from "@/lib/useSessionEvents";

/**
 * 세션 하나. 사건을 받아 화면 상태로 접고 대화 블록으로 그린다.
 *
 * ⚠ 승인의 답을 보낸 뒤에는 다음 사건이 올 때까지 단추를 잠근다. 같은 물음에 두 번 답하면 서버가 둘째를 404 로 버린다.
 */
export function SessionScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const { events, lost } = useSessionEvents(id);
    const view = useMemo(() => fold(events), [events]);
    const [answering, setAnswering] = useState<string | null>(null);
    const [failure, setFailure] = useState<string | null>(null);

    const respond = (requestId: string, decision: Decision): void =>
    {
        setAnswering(requestId);
        setFailure(null);

        void fetch(paths.permissionsApi(id), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ requestId, decision }),
        })
            .then((response) =>
            {
                if (!response.ok)
                {
                    setFailure("답을 넘기지 못했어요. 이미 답한 물음일 수 있어요.");
                }
            })
            .catch(() => setFailure("답을 넘기지 못했어요. 창의 서버가 떠 있는지 확인해 주세요."))
            .finally(() => setAnswering(null));
    };

    const turns = toConversation(view, respond, answering !== null);
    const first = view.turns.find((turn) => turn.kind === "said");
    const summary = resultLine(view);
    const problem = lost ? "세션을 찾을 수 없어요. 창의 서버가 다시 떴다면 새 세션을 열어 주세요." : (view.error ?? failure);

    return (
        <ChatPane title={first?.text ?? "세션"} lead={<SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />} note={statusNote(view)} scroll={false}>
            <Conversation turns={turns} contentClassName="mx-auto w-full max-w-3xl px-4 py-6" />
            {summary === undefined && problem === null
                ? null
                : (
                    <div className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-4 pb-4 text-[length:var(--ui-text-xs)]">
                        {problem === null ? null : <p role="alert" className="text-destructive">{problem}</p>}
                        {summary === undefined ? null : <p className="text-muted-foreground">{summary}</p>}
                    </div>
                )}
        </ChatPane>
    );
}
