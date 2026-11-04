"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Option, Schema } from "effect";

import { ChatPane } from "@os-playground/blocks/chat-shell";
import { PromptInput } from "@os-playground/blocks/prompt-input";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

import { paths } from "@/lib/paths";

/** 새 세션의 입력칸. 첫 말을 보내면 세션을 열고 그 세션의 화면으로 간다 */
const Started = Schema.Struct({ id: Schema.String });

export function NewSession()
{
    const router = useRouter();
    const [prompt, setPrompt] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = (): void =>
    {
        const text = prompt.trim();

        if (text === "" || sending)
        {
            return;
        }

        setSending(true);
        setError(null);

        void fetch(paths.sessionsApi(), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ prompt: text }),
        })
            .then(async (response) =>
            {
                const started = Schema.decodeUnknownOption(Started)(await response.json());

                if (!response.ok || Option.isNone(started))
                {
                    setError("세션을 열지 못했어요. 다시 보내 주세요.");
                    setSending(false);

                    return;
                }

                router.push(paths.session(started.value.id));
            })
            .catch(() =>
            {
                setError("세션을 열지 못했어요. 창의 서버가 떠 있는지 확인해 주세요.");
                setSending(false);
            });
    };

    return (
        <ChatPane title="새 세션" lead={<SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />} scroll={false}>
            <div className="flex flex-1 flex-col items-center justify-center px-4">
                <div className="flex w-full max-w-2xl flex-col gap-3">
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">본보기 저장소(할일 메모)를 복사한 폴더에서 일해요.</p>
                    <PromptInput value={prompt} onValueChange={setPrompt} onSubmit={submit} disabled={sending} placeholder="예: README 의 오타를 고쳐 줘" />
                    {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                </div>
            </div>
        </ChatPane>
    );
}
