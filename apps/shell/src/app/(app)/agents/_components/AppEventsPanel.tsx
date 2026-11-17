"use client";

import { useState, useTransition } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";

import type { AppEventChoice, DeploymentRow } from "@/lib/agentsApi";
import { ErrorText } from "@/components/screen/ErrorText";

import { subscribeAppEventsAction, unsubscribeAppEventsAction } from "../../_lib/deploymentActions";

/**
 * 배포 카드의 「앱 이벤트」(8b). 설치한 앱이 보내는 MCP Events 가운데 이 배포를 실행할 것을 선택하고 구독하거나 끊는다.
 *
 * ⚠ 구독하는 동안 앱이 이 셸의 콜백에 확인 요청을 보내므로 버튼을 누르면 답이 올 때까지 기다린다. 구독 · 끊기는 Server Action 이고 끝나면
 *    서버가 다시 그린다. 앱 목록은 서버가 읽어 넘긴다(`agents/_lib/loadAgents.ts` 의 `loadAppEventChoices`).
 * ⚠ 구독하지 못하는 앱(배포 실행 권한이 없는 앱 · 이벤트를 보내지 않는 앱 · 연결할 수 없는 앱)은 이유만 한 줄 보인다.
 */
const UNAVAILABLE: Readonly<Record<NonNullable<AppEventChoice["unavailable"]>, string>> = {
    permission: "설치할 때 배포 실행 권한을 받지 않은 앱이에요.",
    unsupported: "이벤트를 보내지 않는 앱이에요.",
    unreachable: "앱에 연결하지 못했어요.",
};

const same = (left: ReadonlyArray<string>, right: ReadonlySet<string>): boolean => left.length === right.size && left.every((name) => right.has(name));

function AppRow({ deploymentId, choice, archived }: { readonly deploymentId: string; readonly choice: AppEventChoice; readonly archived: boolean })
{
    const subscribed = choice.subscription?.eventNames ?? [];
    const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(subscribed));
    const [busy, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const toggle = (name: string, checked: boolean): void =>
        setChosen((current) =>
        {
            const next = new Set(current);

            if (checked)
            {
                next.add(name);
            }
            else
            {
                next.delete(name);
            }

            return next;
        });

    const run = (work: () => Promise<string | null>): void =>
    {
        setError(null);
        // 액션이 끝나면 서버가 다시 그린다(`refresh()`). 화면은 실패한 이유만 든다
        startTransition(async () =>
        {
            setError(await work());
        });
    };

    const subscribe = (): void => run(async () =>
    {
        const sent = await subscribeAppEventsAction(deploymentId, choice.appId, [...chosen]);

        return sent.ok ? null : sent.error;
    });
    const unsubscribe = (): void => run(async () =>
    {
        const sent = await unsubscribeAppEventsAction(deploymentId, choice.appId);

        return sent.ok ? null : "구독을 끊지 못했어요. 다시 해 주세요.";
    });

    return (
        <li data-app={choice.appId} className="flex flex-col gap-2 py-2">
            <div className="flex items-center gap-2">
                <span className="font-medium">{choice.appName}</span>
                {choice.subscription?.status === "active" ? <Badge variant="secondary">구독 중</Badge> : null}
            </div>
            {choice.unavailable === undefined
                ? (
                    <>
                        <div className="flex flex-col gap-1.5">
                            {choice.events.map((event) => (
                                <label key={event.name} className="flex items-center gap-2">
                                    <Checkbox checked={chosen.has(event.name)} disabled={archived || busy} onCheckedChange={(checked) => toggle(event.name, checked)} />
                                    <code className="font-mono">{event.name}</code>
                                    {event.description === undefined ? null : <span className="truncate text-muted-foreground">{event.description}</span>}
                                </label>
                            ))}
                        </div>
                        <div className="flex gap-1">
                            <Button size="sm" variant="outline" disabled={archived || busy || chosen.size === 0 || same(subscribed, chosen)} onClick={subscribe}>
                                {choice.subscription === undefined ? "구독하기" : "구독 바꾸기"}
                            </Button>
                            {choice.subscription === undefined ? null : <Button size="sm" variant="ghost" disabled={busy} onClick={unsubscribe}>구독 끊기</Button>}
                        </div>
                    </>
                )
                : <p className="text-muted-foreground">{UNAVAILABLE[choice.unavailable]}</p>}
            {error === null ? null : <ErrorText>{error}</ErrorText>}
        </li>
    );
}

export function AppEventsPanel({ deployment, choices }: { readonly deployment: DeploymentRow; readonly choices: ReadonlyArray<AppEventChoice> | undefined })
{
    if (choices === undefined)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">앱 이벤트를 불러오지 못했어요.</p>;
    }

    return (
        <div data-slot="app-events" className="rounded-md bg-muted/40 px-3 py-1 text-[length:var(--ui-text-sm)]">
            {choices.length === 0
                ? <p className="py-2 text-muted-foreground">설치한 앱이 없어요.</p>
                : (
                    <ul aria-label="앱 이벤트" className="flex flex-col divide-y">
                        {choices.map((choice) => (
                            <AppRow
                                key={`${choice.appId}:${choice.subscription?.eventNames.join(",") ?? ""}`}
                                deploymentId={deployment.id}
                                choice={choice}
                                archived={deployment.status === "archived"}
                            />
                        ))}
                    </ul>
                )}
        </div>
    );
}
