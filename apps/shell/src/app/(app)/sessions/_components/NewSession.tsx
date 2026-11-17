"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { TurnOptions } from "@os-playground/session";

import { Composer } from "@/components/composer/Composer";
import { HarmonySuggestions, HarmonyWelcome } from "@/components/harmony/HarmonyWelcome";
import { useToggles } from "@/components/composer/useToggles";
import { startDraft } from "@/components/session/sendDraft";
import { DEFAULT_OPTIONS, storedOptions, storeOptions } from "@/components/session/turnOptions";
import type { InstanceChoice } from "@/lib/agentsApi";
import { HARMONY_PLACEHOLDER } from "@/lib/harmonyFace";
import { onDraft, takeDraft } from "@/lib/draft";
import { sessionsLanding } from "@/lib/nav";
import type { NavSession } from "@/lib/navLists";
import { paths } from "@/lib/paths";
import { withRecipientOptions } from "@/lib/recipient";
import type { MentionCandidate } from "@/lib/mentions";
import type { Toggles } from "@/lib/toggles";
import { ErrorText } from "@/components/screen/ErrorText";
import { MobileSidebarTrigger } from "@/components/screen/MobileSidebarTrigger";

/**
 * 받는 이에게 첫 메시지를 보낼 화면. 머리에 받는 이의 이름이 서고 가운데에 입력칸 하나가 서며, 첫 메시지를 보내면 받는 이와의 DM 에 잇고 그 DM 의 화면으로 간다.
 *
 * ⚠ 세션 화면과 같은 입력칸이다. 모델 · 노력 · 권한 방식 · 첨부 · 멘션(`@`)을 여기서도 선택한다.
 * ⚠ **받는 이는 늘 배포다(2026-11-08).** 배포 없이 여는 세션은 걷었다. 처음 선택하는 받는 이는 주소의 `?instance=<번호>`, 없으면 하모니다.
 * ⚠ **받는 이 없이 연 `/sessions`(「홈」)는 세션이 가장 최근에 움직인 프로젝트로 보낸다(2026-11-17, `sessionsLanding`).** 프로젝트가 없을 때만 하모니와의 DM 으로 가고, DM 세션이 있으면 그 세션으로 가고, 없으면 이 화면에서
 *    하모니를 받는 이로 선택한다. 주소는 `?instance=` 로 바꾸지 않는다(아래 효과의 주석).
 *    선택하면 입력칸의 모델 · 노력 · 권한 방식을 정의의 값으로 채운다. DM 은 (배포, 사람)마다 하나라 이미 있으면 그 DM 에 잇는다.
 * ⚠ **받는 이는 이 화면에서 선택하지 않는다(2026-11-11).** 「누구에게」 선택는 걷었다. 받는 이는 사이드바의 「다이렉트 메시지」 줄이 주소의
 *    `?instance=` 로 정하고, 머리에 그 이름이 선다. 정해진 받는 이는 화면 뿌리의 `data-recipient` 에도 적는다(e2e 가 기다린다. 화면이 브라우저에서 살아난 뒤부터 적는다).
 * ⚠ **값은 모두 페이지가 서버에서 읽어 넘긴다(2026-11-12, `../_lib/loadNewSession.ts`).** 인사의 이름은 약속째(`name`, `../_lib/loadName.ts`), 배포 목록 · 받는 이 ·
 *    `@` 후보 · 「+」 메뉴는 값으로 받는다. 받는 이는 주소의 `?instance=` 이므로 사이드바에서 다른 DM 을 선택하면 서버가 새 값을 읽어 넘긴다. 말 보내기는 Server Action 이다
 *    (`components/session/sendDraft.ts`, 첨부가 있는 첫 메시지만 브라우저가 창구를 호출한다).
 * ⚠ **입력칸 위의 줄(설명)은 흐름에서 빼어 입력칸 위에 띄운다.** 배포 목록을 받은 뒤에야 서는데, 흐름 안에 두면 가운데 맞춤이 다시
 *    계산되어 입력칸이 아래로 밀린다. 그때 열어 둔 메뉴는 단추를 따라 움직이지만 마우스는 그 자리에 남으므로, 노력 메뉴 같은 곁 메뉴가 닫힌다.
 */
/** 페이지가 서버에서 읽어 넘기는 첫 메시지 화면의 값 */
export interface NewSessionData
{
    /** 주소의 `?instance=`. 없으면 `null` */
    readonly asked: string | null;
    readonly instances: ReadonlyArray<InstanceChoice>;
    /** 받는 이 없이 연 화면만 싣는다. 마지막 프로젝트와 하모니와의 DM 세션을 찾는 데 쓴다 */
    readonly sessions: ReadonlyArray<NavSession>;
    /** 받는 이 없이 연 화면만 싣는다. 볼 수 있는 프로젝트다 */
    readonly projects: ReadonlyArray<{ readonly id: string }>;
    /** 받는 이. 배포가 하나도 없으면 `undefined` */
    readonly recipient: InstanceChoice | undefined;
    /** 사람이 받는 이를 선택했는지(주소가 가리킨 배포가 있는지) */
    readonly picked: boolean;
    readonly mentions: ReadonlyArray<MentionCandidate>;
    readonly toggles: Toggles | null | undefined;
}

export function NewSession({ name, data }: { readonly name: Promise<string | undefined>; readonly data: NewSessionData })
{
    const router = useRouter();
    const { asked, instances, sessions, projects, recipient: instance, picked, mentions, toggles: initialToggles } = data;
    const instanceId = instance?.id ?? "";
    // ⚠ 정의의 모델 · 노력 · 권한 방식은 사람이 받는 이를 선택했을 때(주소의 `?instance=`)만 채운다. 저절로 선택한 하모니는 입력칸의 값을 그대로 둔다
    const [options, setOptions] = useState<TurnOptions>(() => (picked && instance !== undefined ? withRecipientOptions(storedOptions(), instance) : storedOptions()));
    const [appliedFor, setAppliedFor] = useState(picked ? instanceId : "");
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [error, setError] = useState<string | null>(null);
    const [draft, setDraft] = useState<string | null>(null);
    // ⚠ 「+」 메뉴의 커넥터 · 스킬은 선택한 받는 이와의 DM 이 싣는 것이다(2026-11-11). 받는 이가 서기 전에는 서버가 읽지 않는다
    const toggles = useToggles(initialToggles);
    // ⚠ 검색 창이 적던 글을 넘겼는지. 넘겼으면 하모니와의 DM 세션으로 보내지 않고 이 화면에 둔다(`sessionsLanding` 의 `drafting`)
    const drafting = useRef(false);
    // ⚠ 받는 이는 값이 서버에서 오므로 문서에 처음부터 실린다. 입력칸이 눌릴 때(이 화면이 브라우저에서 살아난 뒤)부터 화면 뿌리에 적어, e2e 가 받는 이를 기다리면 입력칸도 눌린다
    const [alive, setAlive] = useState(false);

    useEffect(() => setAlive(true), []);

    // ⚠ 사이드바에서 다른 받는 이를 선택하면 주소가 바뀌어 서버가 새 값을 넘긴다. 그때 그 배포의 값으로 입력칸을 채운다(그릴 때 지난 받는 이와 견줘 맞춘다)
    if (picked && instance !== undefined && appliedFor !== instance.id)
    {
        setAppliedFor(instance.id);
        setOptions((current) => withRecipientOptions(current, instance));
    }

    useEffect(() =>
    {
        const landing = sessionsLanding(asked, { deployments: instances, sessions, projects }, { drafting: drafting.current });

        // ⚠ 받는 이 없이 연 화면만 마지막 프로젝트나 하모니와의 DM 으로 보낸다. 사람이 그사이 다른 화면으로 옮겼으면 끌고 가지 않는다
        if (landing === undefined || window.location.pathname !== paths.sessions())
        {
            return;
        }

        // ⚠ DM 세션이 없으면 이 화면이 이미 하모니를 받는 이로 선택했다. 주소에 `?instance=` 를 적으려고 이동하면, 그사이 사람이 누른
        //    다른 화면으로의 이동을 덮으므로 주소는 그대로 둔다. DM 세션이 있을 때만 그 세션으로 간다
        if (!landing.startsWith(`${paths.sessions()}?`))
        {
            router.replace(landing);
        }
    }, []);

    // ⚠ 받는 이가 하모니면 가운데 내용만 하모니의 방으로 바꾼다(인사 · 예시 프롬프트 · 입력칸의 안내, 2026-11-11). 셸과 머리는 그대로다
    const harmony = instance?.harmony === true;

    // ⚠ 검색 창의 「작성」이 넘긴 글을 한 번 읽어 입력칸에 담는다. 읽은 뒤에 입력칸을 다시 세워 그 글로 시작한다
    useEffect(() =>
    {
        const take = (): void =>
        {
            const text = takeDraft();

            drafting.current = drafting.current || text !== "";
            setDraft(text);
        };

        take();

        return onDraft(take);
    }, []);

    return (
        <div data-slot="first-message" data-recipient={alive ? instanceId : ""} className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <MobileSidebarTrigger />
                <span className="font-medium">{instance?.name ?? ""}</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center px-4">
                <div className="relative flex w-full max-w-2xl flex-col gap-3">
                    {/* ⚠ 인사와 예시 프롬프트는 받는 이의 목록이 온 뒤에 선다. 흐름에 두면 그때 입력칸이 밀리므로 입력칸의 위 · 아래에 띄운다 */}
                    <div className="absolute inset-x-0 bottom-full flex flex-col gap-3 pb-3">
                        {harmony ? <HarmonyWelcome name={name} className="pb-12" /> : null}
                        {instance === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">지난 DM에 이어서 보내요.</p>}
                    </div>
                    <Composer
                        key={draft ?? ""}
                        busy={false}
                        autoFocus
                        initialText={draft ?? ""}
                        {...(harmony ? { idlePlaceholder: HARMONY_PLACEHOLDER } : {})}
                        options={options}
                        onOptionsChange={(next) =>
                        {
                            setOptions(next);
                            storeOptions(next);
                        }}
                        excerpts={excerpts}
                        onExcerptsChange={setExcerpts}
                        connectors={[]}
                        {...(toggles === undefined ? {} : { toggles })}
                        mentionCandidates={mentions}
                        onSubmit={async (draft) =>
                        {
                            setError(null);

                            const id = instanceId === "" ? undefined : await startDraft({ text: draft.text, uploads: draft.uploads, excerpts, mentions: draft.mentions, options, instanceId });

                            if (id === undefined)
                            {
                                setError(instanceId === "" ? "보낼 에이전트가 없어요. 에이전트를 배포한 뒤 다시 보내 주세요." : "보내지 못했어요. 다시 보내 주세요.");

                                return false;
                            }

                            router.push(paths.session(id));

                            return true;
                        }}
                    />
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    {harmony ? <div className="absolute inset-x-0 top-full pt-3"><HarmonySuggestions onPick={setDraft} /></div> : null}
                </div>
            </div>
        </div>
    );
}

/**
 * 첫 메시지 화면이 서기 전(라우트의 `Suspense` 가 받는 얼굴). 머리의 받는 이 자리만 막대이고 입력칸은 실제 조각을 `fieldset disabled` 로 막아 같은 자리에 세운다.
 *
 * ⚠ 받는 이를 모르는 동안 보낸 메시지는 갈 곳이 없다. 화면 뿌리의 `data-slot="first-message"` · `data-recipient` 는 달지 않는다. 서버가 기다리는 얼굴을 숨은 사본으로 문서에 남기므로
 *    같은 표지를 달면 e2e 의 자리 찾기가 둘을 찾는다.
 */
export function NewSessionPending()
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <MobileSidebarTrigger />
                <span data-slot="skeleton" aria-hidden className="cn-skeleton h-4 w-16 animate-pulse rounded-sm" />
            </div>
            <div className="flex flex-1 flex-col items-center justify-center px-4">
                <fieldset disabled className="relative flex w-full max-w-2xl flex-col gap-3">
                    <Composer
                        busy={false}
                        options={DEFAULT_OPTIONS}
                        onOptionsChange={ignore}
                        excerpts={[]}
                        onExcerptsChange={ignore}
                        connectors={[]}
                        onSubmit={refuse}
                    />
                </fieldset>
            </div>
        </div>
    );
}

const ignore = (): void => undefined;

const refuse = async (): Promise<boolean> => false;
