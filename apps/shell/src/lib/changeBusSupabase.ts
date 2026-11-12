import { createClient } from "@supabase/supabase-js";

import type { BroadcastChannel } from "./changeBus";

/**
 * Supabase Realtime 의 Broadcast 채널 하나(이름은 서버 열쇠에서 지은 `changeKeys` 의 `topic`)를 「바뀌었음」 버스의 채널로 연다(`changeBus.ts` 의 `broadcastChangeBus`).
 *
 * ⚠ **서버 열쇠로 여는 private 채널이다.** 브라우저의 공개 열쇠로는 붙지 못한다. 실리는 것은 조직 번호 하나뿐이다.
 * ⚠ 보낸 쪽에 되돌려 받지 않는다(`self: false`). 이 서버의 구독자에게는 어댑터가 먼저 바로 알린다.
 * ⚠ 붙지 못하면(`CHANNEL_ERROR` · `TIMED_OUT`) 서버 기록에 남기고 이 서버 안의 알림만 돈다.
 */
export const supabaseBroadcastChannel = (url: string, key: string, topic: string): BroadcastChannel =>
{
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const channel = client.channel(topic, { config: { private: true, broadcast: { self: false } } });

    return {
        listen: (onMessage) =>
        {
            channel
                .on("broadcast", { event: "changed" }, (message: { readonly payload?: unknown }) => onMessage(message.payload))
                .subscribe((status, error) =>
                {
                    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT")
                    {
                        console.error(`[shell] 「바뀌었음」 Broadcast 채널에 붙지 못했어요(${status})`, error);
                    }
                });
        },
        send: (payload) => channel.send({ type: "broadcast", event: "changed", payload }),
    };
};
