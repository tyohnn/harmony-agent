"use client";

import { useEffect, useState } from "react";

import { withToggle, type ToggleKind, type Toggles } from "@/lib/toggles";
import { readToggles, saveToggle } from "@/lib/togglesApi";

/** 「+」 메뉴의 커넥터 · 스킬. `toggles` 가 `undefined` 면 아직 읽는 중이고, 읽지 못했으면 `null` 이다 */
export interface TogglesHandle
{
    readonly toggles: Toggles | null | undefined;
    readonly flip: (item: { readonly kind: ToggleKind; readonly id: string }, on: boolean) => void;
}

/**
 * DM · DM 스레드 · 첫 말 화면의 「+」 메뉴가 쓰는 켜고 끄기(2026-11-11). `enabled` 일 때 그 배포(주지 않으면 하모니)와의 DM 후보를 읽는다.
 * 끄면 `undefined` 라 「+」 메뉴는 옛 커넥터 목록을 그린다.
 *
 * ⚠ 스위치는 창구의 답을 기다리지 않고 먼저 바꾼다. 창구가 받지 않으면 되돌린다.
 */
export const useToggles = (enabled: boolean, instanceId?: string): TogglesHandle | undefined =>
{
    const [toggles, setToggles] = useState<Toggles | null | undefined>(undefined);

    useEffect(() =>
    {
        let cancelled = false;

        if (enabled)
        {
            setToggles(undefined);
            void readToggles(instanceId).then((found) =>
            {
                if (!cancelled)
                {
                    setToggles(found ?? null);
                }
            });
        }

        return () =>
        {
            cancelled = true;
        };
    }, [enabled, instanceId]);

    if (!enabled)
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

            setToggles((current) => (current === undefined || current === null ? current : withToggle(current, item, on)));
            // ⚠ 끈 것은 그 배포와의 DM 에만 걸린다. 창구가 고른 배포(하모니면 그 번호)로 보낸다
            void saveToggle(toggles.instanceId, item, on).then((saved) =>
            {
                if (!saved)
                {
                    setToggles((current) => (current === undefined || current === null ? current : withToggle(current, item, !on)));
                }
            });
        },
    };
};
