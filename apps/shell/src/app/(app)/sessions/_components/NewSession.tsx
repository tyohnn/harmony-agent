"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import type { TurnOptions } from "@os-playground/session";

import { Composer } from "@/components/composer/Composer";
import { useMentionCandidates } from "@/components/composer/useMentionCandidates";
import { storedOptions, storeOptions, useCapabilities } from "@/components/session/useCapabilities";
import { listInstances, type InstanceChoice } from "@/lib/agentsApi";
import { onDraft, takeDraft } from "@/lib/draft";
import { paths } from "@/lib/paths";
import * as api from "@/lib/sessionApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 새로 만들기. 가운데에 입력칸 하나가 서고, 첫 말을 보내면 받는 이와의 DM 에 잇고 그 DM 의 화면으로 간다.
 *
 * ⚠ 세션 화면과 같은 입력칸이다. 모델 · 노력 · 권한 방식 · 첨부 · 멘션(`@`)을 여기서도 고른다.
 * ⚠ **받는 이는 늘 배포다(2026-11-08).** 배포 없이 여는 세션은 걷었다. 처음 고르는 받는 이는 주소의 `?instance=<번호>`, 없으면 하모니다.
 *    고르면 입력칸의 모델 · 노력 · 권한 방식을 정의의 값으로 채운다. DM 은 (배포, 사람)마다 하나라 이미 있으면 그 DM 에 잇는다.
 * ⚠ **입력칸 위의 줄(「누구에게」 · 설명)은 흐름에서 빼어 입력칸 위에 띄운다.** 「누구에게」는 배포 목록을 받은 뒤에야 서는데,
 *    흐름 안에 두면 가운데 맞춤이 다시 계산되어 입력칸이 아래로 밀린다. 그때 열어 둔 메뉴는 단추를 따라 움직이지만 마우스는 그
 *    자리에 남으므로, 노력 메뉴 같은 곁 메뉴가 닫힌다.
 */
export function NewSession()
{
    const router = useRouter();
    const capabilities = useCapabilities();
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [error, setError] = useState<string | null>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [instances, setInstances] = useState<ReadonlyArray<InstanceChoice>>([]);
    const [instanceId, setInstanceId] = useState<string>("");
    const mentionCandidates = useMentionCandidates(true);

    // ⚠ 정의의 모델 · 노력 · 권한 방식은 사람이 받는 이를 골랐을 때(주소의 `?instance=` · 「누구에게」)만 채운다. 저절로 고른 하모니는
    //    입력칸의 값을 그대로 둔다. 목록이 늦게 와서 사람이 그사이 고른 모델을 덮지 않게 한다
    const choose = (id: string, from: ReadonlyArray<InstanceChoice>): void =>
    {
        const picked = from.find((instance) => instance.id === id);
        const chosen = picked ?? from.find((instance) => instance.harmony === true) ?? from[0];

        setInstanceId(chosen === undefined ? "" : chosen.id);

        if (picked !== undefined)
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
                <span className="font-medium">새로 만들기</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center px-4">
                <div className="relative flex w-full max-w-2xl flex-col gap-3">
                    <div className="absolute inset-x-0 bottom-full flex flex-col gap-3 pb-3">
                        {instances.length === 0
                            ? null
                            : (
                                <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                                    누구에게
                                    <NativeSelect aria-label="누구에게" value={instanceId} onChange={(event) => choose(event.target.value, instances)}>
                                        {instances.map((candidate) => <NativeSelectOption key={candidate.id} value={candidate.id}>{`${candidate.name} · ${candidate.agentName} v${candidate.version}`}</NativeSelectOption>)}
                                    </NativeSelect>
                                </label>
                            )}
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                            {instance === undefined ? "말을 받을 에이전트를 불러오고 있어요." : `「${instance.name}」에게 보내요. 지난 DM에 이어져요.`}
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
                        mentionCandidates={mentionCandidates ?? []}
                        onSubmit={async (draft) =>
                        {
                            setError(null);

                            const id = instanceId === "" ? undefined : await api.startSession({ text: draft.text, uploads: draft.uploads, excerpts, mentions: draft.mentions, options, instanceId });

                            if (id === undefined)
                            {
                                setError(instanceId === "" ? "말을 받을 에이전트가 없어요. 에이전트를 먼저 배포해 주세요." : "보내지 못했어요. 다시 보내 주세요.");

                                return false;
                            }

                            router.push(paths.session(id));

                            return true;
                        }}
                    />
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                </div>
            </div>
        </div>
    );
}
