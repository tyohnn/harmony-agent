import { describe, expect, it } from "vitest";

import { broadcastChangeBus, changeKeys, chooseChangeBus, signChange, verifiedChange, type BroadcastChannel } from "./changeBus";

/**
 * 「바뀌었음」 버스의 Supabase Broadcast 어댑터. 서버끼리 조직 번호와 로그 번호만 주고받는다.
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

describe("버스 선택", () =>
{
    it("비우면 Vercel 에서 Supabase 주소와 서버 키가 있을 때만 Broadcast 다", () =>
    {
        expect(chooseChangeBus({ VERCEL: "1", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" })).toEqual({ kind: "supabase", url: "https://x.supabase.co", key: "sb_secret_x" });
        expect(chooseChangeBus({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" })).toEqual({ kind: "memory" });
        expect(chooseChangeBus({ VERCEL: "1" })).toEqual({ kind: "memory" });
    });

    it("CHANGE_BUS 로 선택하되 키가 없으면 메모리로 실행된다", () =>
    {
        expect(chooseChangeBus({ CHANGE_BUS: "memory", VERCEL: "1", SUPABASE_URL: "u", SUPABASE_SECRET_KEY: "k" })).toEqual({ kind: "memory" });
        expect(chooseChangeBus({ CHANGE_BUS: "supabase", SUPABASE_URL: "u", SUPABASE_SERVICE_ROLE_KEY: "k" })).toEqual({ kind: "supabase", url: "u", key: "k" });
        expect(chooseChangeBus({ CHANGE_BUS: "supabase" })).toEqual({ kind: "memory" });
    });
});

describe("Broadcast 버스", () =>
{
    const SECRET = changeKeys("sb_secret_x").secret;
    const NOW = 1_800_000_000_000;
    const clock = { now: () => NOW };

    it("알림은 이 서버의 구독자에게 바로 가고, 조직 번호 · 로그 번호 · 때 · 서명만 실어 다른 서버로 보낸다", () =>
    {
        const channel = fakeChannel();
        const bus = broadcastChangeBus(channel, SECRET, clock);
        const seen: Array<number> = [];

        bus.subscribe(A, (seq) => seen.push(seq));
        bus.publish(A, 7);

        expect(seen).toEqual([7]);
        expect(channel.sent).toEqual([signChange(SECRET, A, 7, NOW)]);
        expect(Object.keys(channel.sent[0] ?? {}).sort()).toEqual(["at", "seq", "sig", "tenantId"]);
    });

    it("다른 서버가 서명해 보낸 알림을 그 조직의 구독자에게 로그 번호와 함께 나눠 준다", () =>
    {
        const channel = fakeChannel();
        const bus = broadcastChangeBus(channel, SECRET, clock);
        const seen: Array<number> = [];

        bus.subscribe(A, (seq) => seen.push(seq));
        channel.deliver(signChange(SECRET, A, 12, NOW - 1_000));

        expect(seen).toEqual([12]);
        expect(channel.sent).toEqual([]);
    });

    it("서명이 없거나 다른 키로 서명했거나 모양이 틀리거나 로그 번호를 바꾼 알림은 버린다", () =>
    {
        const channel = fakeChannel();
        const bus = broadcastChangeBus(channel, SECRET, clock);
        const seen: Array<number> = [];

        bus.subscribe(A, (seq) => seen.push(seq));
        channel.deliver({ tenantId: A, seq: 1 });
        channel.deliver(signChange(changeKeys("다른 키").secret, A, 1, NOW));
        channel.deliver({ ...signChange(SECRET, A, 1, NOW), tenantId: "00000000-0000-4000-8000-0000000000bb" });
        channel.deliver({ ...signChange(SECRET, A, 1, NOW), seq: 2 });
        channel.deliver(null);

        expect(seen).toEqual([]);
    });

    it("60초보다 오래된 알림은 버린다", () =>
    {
        expect(verifiedChange(SECRET, signChange(SECRET, A, 3, NOW - 61_000), NOW)).toBeUndefined();
        expect(verifiedChange(SECRET, signChange(SECRET, A, 3, NOW - 59_000), NOW)).toEqual({ tenantId: A, seq: 3 });
    });

    it("채널 이름과 서명 키는 서버 키에서 짓고, 키가 다르면 둘 다 다르다", () =>
    {
        expect(changeKeys("가")).toEqual(changeKeys("가"));
        expect(changeKeys("가").topic).not.toBe(changeKeys("나").topic);
        expect(changeKeys("가").secret).not.toBe(changeKeys("나").secret);
        expect(changeKeys("가").topic).not.toContain("가");
    });

    it("보내기가 실패해도 이 서버의 알림은 가고 실패는 넘긴다", async () =>
    {
        const errors: Array<unknown> = [];
        const bus = broadcastChangeBus({ listen: () => undefined, send: () => Promise.reject(new Error("끊김")) }, SECRET, { ...clock, onError: (error) => errors.push(error) });
        const seen: Array<number> = [];

        bus.subscribe(A, (seq) => seen.push(seq));
        bus.publish(A, 1);
        await Promise.resolve();

        expect(seen).toEqual([1]);
        expect(errors).toHaveLength(1);
    });
});
