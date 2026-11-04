"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import type { TurnOptions } from "@os-playground/session";

import { Composer } from "@/components/composer/Composer";
import { storedOptions, storeOptions, useCapabilities } from "@/components/session/useCapabilities";
import { onDraft, takeDraft } from "@/lib/draft";
import { paths } from "@/lib/paths";
import * as api from "@/lib/sessionApi";

/**
 * 새 세션. 가운데에 입력칸 하나가 서고, 첫 말을 보내면 세션을 열고 그 세션의 화면으로 간다.
 *
 * ⚠ 세션 화면과 같은 입력칸이다. 모델 · 노력 · 권한 방식 · 첨부를 여기서도 고른다.
 * ⚠ 프로젝트 화면에서 열면 그 프로젝트의 스레드로 선다(`projectId`).
 */
export function NewSession({ projectId, heading }: { readonly projectId?: string; readonly heading?: string })
{
    const router = useRouter();
    const capabilities = useCapabilities();
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [error, setError] = useState<string | null>(null);
    const [draft, setDraft] = useState<string | null>(null);

    // ⚠ 검색 창의 「작성」이 넘긴 글을 한 번 읽어 입력칸에 담는다. 읽은 뒤에 입력칸을 다시 세워 그 글로 시작한다
    useEffect(() =>
    {
        setDraft(takeDraft());

        return onDraft(() => setDraft(takeDraft()));
    }, []);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">새 세션</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center px-4">
                <div className="flex w-full max-w-2xl flex-col gap-3">
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{heading ?? "본보기 저장소(할일 메모)를 복사한 폴더에서 일해요."}</p>
                    <Composer
                        key={draft ?? ""}
                        busy={false}
                        autoFocus
                        initialText={draft ?? ""}
                        options={options}
                        onOptionsChange={(next) =>
                        {
                            setOptions(next);
                            storeOptions(next);
                        }}
                        excerpts={excerpts}
                        onExcerptsChange={setExcerpts}
                        slashCommands={capabilities.slashCommands}
                        connectors={capabilities.mcpServers}
                        onSubmit={async (draft) =>
                        {
                            setError(null);

                            const id = await api.startSession({ text: draft.text, uploads: draft.uploads, excerpts, options, ...(projectId === undefined ? {} : { projectId }) });

                            if (id === undefined)
                            {
                                setError("세션을 열지 못했어요. 다시 보내 주세요.");

                                return false;
                            }

                            router.push(paths.session(id));

                            return true;
                        }}
                    />
                    {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                </div>
            </div>
        </div>
    );
}
