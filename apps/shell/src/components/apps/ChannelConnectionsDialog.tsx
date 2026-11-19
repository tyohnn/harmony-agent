"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { PendingLines } from "@/components/screen/Pending";
import type { ChannelToggles } from "@/lib/toggles";

import { ChannelTogglePanel } from "./ChannelTogglePanel";

/**
 * 채널의 커넥터 · 스킬 켜기(`ChannelTogglePanel`, 2026-11-11)를 채널 머리의 ⋮ 메뉴에서 연다. 프로젝트 채널은 설정 화면이 없어 이 창이 켜기의 자리다.
 *
 * ⚠ 채널의 연결은 2026-11-18 에 걷었다. 연결은 사람마다만이고, 그 채널의 턴은 실행 주체(프로젝트를 만든 사람 · 말을 보낸 사람)의 앱과 연결로 실행된다
 *    (`docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). 연결은 앱 상세에서 맺는다.
 * ⚠ 열린 동안 주소에 `?connections=1` 을 둔다. 켜기는 서버가 그 주소를 보고 읽어 넘긴다(`(app)/_lib/loadChannelDialogs.ts`). 읽는 동안은 `values` 가 없다.
 */
export const CONNECTIONS_PARAM = "connections";

export function ChannelConnectionsDialog({ kind, id, values, open, onOpenChange }: {
    readonly kind: "team" | "project";
    readonly id: string;
    /** 서버가 읽은 켜기. 창을 막 열어 서버가 읽는 동안은 없다 */
    readonly values: { readonly toggles: ChannelToggles | undefined } | undefined;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto sm:max-w-lg">
                <DialogHeader><DialogTitle>연결</DialogTitle></DialogHeader>
                {values === undefined ? <PendingLines lines={3} /> : <ChannelTogglePanel kind={kind} id={id} view={values.toggles} />}
            </DialogContent>
        </Dialog>
    );
}
