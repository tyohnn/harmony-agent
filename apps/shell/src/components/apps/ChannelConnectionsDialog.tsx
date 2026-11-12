"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { ChannelTogglePanel } from "./ChannelTogglePanel";
import { ConnectionList } from "./ConnectionList";

/**
 * 채널이 쓰는 앱의 연결을 채널 머리의 ⋮ 메뉴에서 연다. 프로젝트 채널은 설정 화면이 없어 이 창이 연결을 맺는 자리다
 * (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 *
 * ⚠ 위에는 이 채널의 켜기 설정(`ChannelTogglePanel`, 2026-11-11)이 서고 아래에 연결이 선다. 비공개 채널은 그 채널의 연결을 사람 참여자가 맺고, 공개 채널은 조직 전체 연결을 쓴다. 배포가 앱에 제 계정을 가졌으면 그 계정이 먼저다(내 연결의 「에이전트」).
 * ⚠ 열린 동안 주소에 `?connections=1` 을 둔다. 「연결하기」가 인가 서버에 다녀오면 이 주소로 돌아와 창이 다시 열리고 결과가 그 줄에 선다.
 *    대화 안의 앱 화면도 이 주소로 보낸다.
 */
export const CONNECTIONS_PARAM = "connections";

/** 지금 주소가 연결 창을 연 채로 왔는가 */
export const connectionsRequested = (search: string): boolean => new URLSearchParams(search).has(CONNECTIONS_PARAM);

/** 창을 열고 닫을 때 주소의 `?connections=1` 을 맞춘다. 다른 매개변수와 `app-connect` 결과는 연 동안 둔다 */
export const syncConnectionsParam = (open: boolean): void =>
{
    const url = new URL(window.location.href);

    if (open)
    {
        url.searchParams.set(CONNECTIONS_PARAM, "1");
    }
    else
    {
        url.searchParams.delete(CONNECTIONS_PARAM);
        url.searchParams.delete("app-connect");
    }

    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
};

export function ChannelConnectionsDialog({ channel, open, onOpenChange }: {
    /** 채널의 열쇠(`team:<번호>` · `project:<번호>`) */
    readonly channel: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    const [kind, id] = channel.split(":");

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto sm:max-w-lg">
                <DialogHeader><DialogTitle>연결</DialogTitle></DialogHeader>
                {open && (kind === "team" || kind === "project") && id !== undefined ? <ChannelTogglePanel kind={kind} id={id} /> : null}
                {open ? <ConnectionList target={channel} note="이 연결로 가져온 내용은 채널의 멤버 모두가 봐요." orgNote="공개 채널은 조직 전체 연결을 써요." /> : null}
            </DialogContent>
        </Dialog>
    );
}
