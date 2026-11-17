"use client";

import { startTransition, useOptimistic } from "react";

import { saveToggleAction } from "@/app/(app)/_lib/sessionActions";
import { withToggle, type ToggleKind, type Toggles } from "@/lib/toggles";

/** 「+」 메뉴의 커넥터 · 스킬. 읽지 못했으면 `toggles` 가 `null` 이다 */
export interface TogglesHandle
{
    readonly toggles: Toggles | null | undefined;
    readonly flip: (item: { readonly kind: ToggleKind; readonly id: string }, on: boolean) => void;
}

interface Flip
{
    readonly item: { readonly kind: ToggleKind; readonly id: string };
    readonly on: boolean;
}

/**
 * DM · DM 스레드 · 첫 메시지 화면의 「+」 메뉴가 쓰는 켜고 끄기(2026-11-11). 후보는 서버가 읽어 넘기고(`initial`), 그 배포와의 DM 이 로드하는 것이다.
 * `initial` 이 `undefined` 면 이 화면에는 없는 메뉴라 핸들도 `undefined` 이고, 「+」 메뉴는 옛 커넥터 목록을 그린다. 읽지 못했으면 `null` 이다.
 *
 * ⚠ 스위치는 창구의 답을 기다리지 않고 먼저 그린다(`useOptimistic`). 창구가 받지 않으면 transition 이 끝날 때 서버 값으로 돌아온다.
 * ⚠ 받으면 액션이 `refresh()` 로 서버가 그린 값을 맞춘다(`saveToggleAction`). 같은 transition 이라 맞춘 값이 올 때까지 먼저 그린 값이 선다.
 */
export const useToggles = (initial: Toggles | null | undefined): TogglesHandle | undefined =>
{
    const [toggles, apply] = useOptimistic(initial, (current: Toggles | null | undefined, change: Flip) => (current === undefined || current === null ? current : withToggle(current, change.item, change.on)));

    if (initial === undefined)
    {
        return undefined;
    }

    return {
        toggles,
        flip: (item, on) =>
        {
            if (toggles === undefined || toggles === null)
            {
                return;
            }

            // ⚠ 끈 것은 그 배포와의 DM 에만 걸린다. 창구가 선택한 배포(하모니면 그 번호)로 보낸다
            startTransition(async () =>
            {
                apply({ item, on });
                await saveToggleAction(toggles.instanceId, item, on);
            });
        },
    };
};
