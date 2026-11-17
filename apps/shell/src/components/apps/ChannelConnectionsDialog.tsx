"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { PendingCardList, PendingLines } from "@/components/screen/Pending";
import type { Sent } from "@/lib/request";
import type { ChannelToggles } from "@/lib/toggles";

import { ChannelTogglePanel } from "./ChannelTogglePanel";
import { ConnectionList } from "./ConnectionList";
import type { ConnectionListing } from "./connectionRows";

/**
 * 채널이 쓰는 앱의 연결을 채널 헤더의 ⋮ 메뉴에서 연다. 프로젝트 채널은 설정 화면이 없어 이 다이얼로그가 연결을 맺는 곳이다
 * (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 *
 * ⚠ 위에는 이 채널의 켜기 설정(`ChannelTogglePanel`, 2026-11-11)이 서고 아래에 연결이 선다. 비공개 채널은 그 채널의 연결을 사람 참여자가 맺고, 공개 채널은 조직 전체 연결을 쓴다. 배포가 앱에 제 계정을 가졌으면 그 계정이 먼저다(내 연결의 「에이전트」).
 * ⚠ 열린 동안 주소에 `?connections=1` 을 둔다. 「연결하기」가 인가 서버에 다녀오면 이 주소로 돌아와 다이얼로그가 다시 열리고 결과가 그 줄에 선다.
 *    대화 안의 앱 화면도 이 주소로 보낸다. 켜기와 연결 목록은 서버가 그 주소를 보고 읽어 넘긴다(`(app)/_lib/loadChannelDialogs.ts`). 읽는 동안은 `values` 가 없다.
 */
export const CONNECTIONS_PARAM = "connections";

export function ChannelConnectionsDialog({ kind, id, values, open, onOpenChange }: {
    readonly kind: "team" | "project";
    readonly id: string;
    /** 서버가 읽은 켜기와 연결. 다이얼로그를 막 열어 서버가 읽는 동안은 없다 */
    readonly values: { readonly toggles: ChannelToggles | undefined; readonly listed: Sent<ConnectionListing> } | undefined;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto sm:max-w-lg">
                <DialogHeader><DialogTitle>연결</DialogTitle></DialogHeader>
                {values === undefined
                    ? (
                        <>
                            <PendingLines lines={3} />
                            <PendingCardList label="앱 연결" tile detail={false} />
                        </>
                    )
                    : (
                        <>
                            <ChannelTogglePanel kind={kind} id={id} view={values.toggles} />
                            <ConnectionList target={`${kind}:${id}`} initial={values.listed} note="이 연결로 가져온 내용은 채널의 멤버 모두가 봐요." orgNote="공개 채널은 조직 전체 연결을 써요." />
                        </>
                    )}
            </DialogContent>
        </Dialog>
    );
}
