import { describe, expect, it } from "vitest";

import { broadcastChangeBus, chooseChangeBus, type BroadcastChannel } from "./changeBus";

/**
 * 「바뀌었음」 버스의 Supabase Broadcast 어댑터. 서버끼리 조직 번호만 주고받는다.
 */
const A = "00000000-0000-4000-8000-0000000000aa";

const fakeChannel = (): BroadcastChannel & { readonly sent: Array<unknown>; readonly deliver: (payload: unknown) => void } =>
{
    let handler: (payload: unknown) => void = () => undefined;
    const sent: Array<unknown> = [];

    return {
        sent,
        listen: (onMessage) =>
        {
            handler = onMessage;
        },
        send: async (payload) =>
        {
            sent.push(payload);
        },
        deliver: (payload) => handler(payload),
    };
};

describe("버스 고르기", () =>
{
    it("비우면 Vercel 에서 Supabase 주소와 서버 열쇠가 있을 때만 Broadcast 다", () =>
    {
        expect(chooseChangeBus({ VERCEL: "1", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" })).toEqual({ kind: "supabase", url: "https://x.supabase.co", key: "sb_secret_x" });
        expect(chooseChangeBus({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" })).toEqual({ kind: "memory" });
        expect(chooseChangeBus({ VERCEL: "1" })).toEqual({ kind: "memory" });
    });

    it("CHANGE_BUS 로 고르되 열쇠가 없으면 메모리로 돈다", () =>
    {
        expect(chooseChangeBus({ CHANGE_BUS: "memory", VERCEL: "1", SUPABASE_URL: "u", SUPABASE_SECRET_KEY: "k" })).toEqual({ kind: "memory" });
        expect(chooseChangeBus({ CHANGE_BUS: "supabase", SUPABASE_URL: "u", SUPABASE_SERVICE_ROLE_KEY: "k" })).toEqual({ kind: "supabase", url: "u", key: "k" });
        expect(chooseChangeBus({ CHANGE_BUS: "supabase" })).toEqual({ kind: "memory" });
    });
});

describe("Broadcast 버스", () =>
{
    it("알림은 이 서버의 구독자에게 바로 가고, 조직 번호만 실어 다른 서버로 보낸다", () =>
    {
        const channel = fakeChannel();
        const bus = broadcastChangeBus(channel);
        const seen: Array<string> = [];

        bus.subscribe(A, () => seen.push(A));
        bus.publish(A);

        expect(seen).toEqual([A]);
        expect(channel.sent).toEqual([{ tenantId: A }]);
    });

    it("다른 서버가 보낸 알림을 그 조직의 구독자에게 나눠 준다", () =>
    {
        const channel = fakeChannel();
        const bus = broadcastChangeBus(channel);
        const seen: Array<string> = [];

        bus.subscribe(A, () => seen.push(A));
        channel.deliver({ tenantId: A });

        expect(seen).toEqual([A]);
        expect(channel.sent).toEqual([]);
    });

    it("모양이 틀린 알림은 버린다", () =>
    {
        const channel = fakeChannel();
        const bus = broadcastChangeBus(channel);
        const seen: Array<string> = [];

        bus.subscribe(A, () => seen.push(A));
        channel.deliver(null);
        channel.deliver({ tenantId: 3 });
        channel.deliver({ tenant: A });

        expect(seen).toEqual([]);
    });

    it("보내기가 실패해도 이 서버의 알림은 가고 실패는 넘긴다", async () =>
    {
        const errors: Array<unknown> = [];
        const bus = broadcastChangeBus({ listen: () => undefined, send: () => Promise.reject(new Error("끊김")) }, (error) => errors.push(error));
        const seen: Array<string> = [];

        bus.subscribe(A, () => seen.push(A));
        bus.publish(A);
        await Promise.resolve();

        expect(seen).toEqual([A]);
        expect(errors).toHaveLength(1);
    });
});
