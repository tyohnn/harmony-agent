"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";

/**
 * 구성원이 아닌 사람의 입력칸 자리(12b). 에이전트를 부르려면 그 채널의 구성원이어야 해서, 공개 채널이면 한 번에 들어오는 단추를 세우고
 * 비공개 채널이면(소유자가 들여다보는 때) 누가 더해야 하는지만 알린다. Slack 의 「채널 미리 보기」 막대를 따른다.
 */
export function JoinBar({ canJoin, onJoin }: {
    readonly canJoin: boolean;
    /** 들어온다. 들어왔으면 `true` */
    readonly onJoin: () => Promise<boolean>;
})
{
    const [joining, setJoining] = useState(false);

    if (!canJoin)
    {
        return <p role="note" className="rounded-lg border border-border px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">구성원이 더해 주면 메시지를 보낼 수 있어요.</p>;
    }

    return (
        <div role="region" aria-label="채널 참여" className="flex items-center gap-3 rounded-lg border border-border px-4 py-3">
            <p className="min-w-0 flex-1 text-[length:var(--ui-text-sm)] text-muted-foreground">참여하면 메시지를 보내고 에이전트를 부를 수 있어요.</p>
            <Button
                size="sm"
                disabled={joining}
                onClick={() =>
                {
                    setJoining(true);
                    void onJoin().then(() => setJoining(false));
                }}
            >
                채널에 참여
            </Button>
        </div>
    );
}
