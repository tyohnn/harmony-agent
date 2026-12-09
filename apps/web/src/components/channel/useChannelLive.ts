"use client";

import { useChangeSignal } from "@/components/screen/useChangeSignal";
import type { ChannelKind } from "@/lib/channelApi";
import { paths } from "@/lib/paths";

/** 채널이 바뀌었다는 신호를 구독한다(`GET …/changes`, 규칙은 `useChangeSignal`) */
export function useChannelLive(kind: ChannelKind, id: string, digest: string): void
{
    useChangeSignal(paths.channelChangesApi(kind, id, digest));
}
