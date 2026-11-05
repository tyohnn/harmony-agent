"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import type { TurnOptions } from "@os-playground/session";

import { Composer } from "@/components/composer/Composer";
import { storedOptions, storeOptions, useCapabilities } from "@/components/session/useCapabilities";
import { listInstances, type InstanceChoice } from "@/lib/agentsApi";
import { onDraft, takeDraft } from "@/lib/draft";
import { paths } from "@/lib/paths";
import * as api from "@/lib/sessionApi";

/**
 * 새 세션. 가운데에 입력칸 하나가 서고, 첫 말을 보내면 세션을 열고 그 세션의 화면으로 간다.
 *
 * ⚠ 세션 화면과 같은 입력칸이다. 모델 · 노력 · 권한 방식 · 첨부를 여기서도 고른다.
 * ⚠ 프로젝트 화면에서 열면 그 프로젝트의 스레드로 선다(`projectId`).
 * ⚠ 「누구에게」로 고용한 인스턴스를 고르면 그 인스턴스의 홈 폴더에서, 그 정의의 지금 버전으로 연다(5단계). 고르면 입력칸의
 *    모델 · 노력 · 권한 방식을 정의의 값으로 채운다. 주소의 `?instance=<번호>` 가 처음 고를 인스턴스다(사용자 지정의 「새 세션」).
 * ⚠ **입력칸 위의 줄(「누구에게」 · 설명)은 흐름에서 빼어 입력칸 위에 띄운다.** 「누구에게」는 배포 목록을 받은 뒤에야 서는데,
 *    흐름 안에 두면 가운데 맞춤이 다시 계산되어 입력칸이 아래로 밀린다. 그때 열어 둔 메뉴는 단추를 따라 움직이지만 마우스는 그
 *    자리에 남으므로, 노력 메뉴 같은 곁 메뉴가 닫힌다.
 */
export function NewSession({ projectId, heading }: { readonly projectId?: string; readonly heading?: string })
{
    const router = useRouter();
    const capabilities = useCapabilities();
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [error, setError] = useState<string | null>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [instances, setInstances] = useState<ReadonlyArray<InstanceChoice>>([]);
    const [instanceId, setInstanceId] = useState<string>("");

    const choose = (id: string, from: ReadonlyArray<InstanceChoice>): void =>
    {
        const chosen = from.find((instance) => instance.id === id);

        setInstanceId(chosen === undefined ? "" : chosen.id);

        if (chosen !== undefined)
        {
            setOptions((current) => ({ ...current, model: chosen.model, ...(chosen.effort === undefined ? {} : { effort: chosen.effort }), ...(chosen.mode === undefined ? {} : { mode: chosen.mode }) }));
        }
    };

    useEffect(() =>
    {
        void listInstances().then((found) =>
        {
            setInstances(found);
            choose(new URLSearchParams(window.location.search).get("instance") ?? "", found);
        });
    }, []);

    const instance = instances.find((candidate) => candidate.id === instanceId);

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
                <div className="relative flex w-full max-w-2xl flex-col gap-3">
                    <div className="absolute inset-x-0 bottom-full flex flex-col gap-3 pb-3">
                        {projectId !== undefined || instances.length === 0
                            ? null
                            : (
                                <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                                    누구에게
                                    <NativeSelect aria-label="누구에게" value={instanceId} onChange={(event) => choose(event.target.value, instances)}>
                                        <NativeSelectOption value="">기본 세션</NativeSelectOption>
                                        {instances.map((candidate) => <NativeSelectOption key={candidate.id} value={candidate.id}>{`${candidate.name} · ${candidate.agentName} v${candidate.version}`}</NativeSelectOption>)}
                                    </NativeSelect>
                                </label>
                            )}
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                            {heading ?? (instance === undefined ? "본보기 저장소(할일 메모)를 복사한 폴더에서 일해요." : `「${instance.name}」의 홈 폴더에서 일해요. 메모리가 세션 사이에 남아요.`)}
                        </p>
                    </div>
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

                            const id = await api.startSession({ text: draft.text, uploads: draft.uploads, excerpts, options, ...(projectId === undefined ? {} : { projectId }), ...(instanceId === "" ? {} : { instanceId }) });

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
