import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { memoryChangeBus, type ChangeBus } from "@os-playground/kernel";

/**
 * 「바뀌었음」 버스의 어댑터 선택와 Supabase Broadcast 어댑터(2026-11-11). 서버가 여럿인 운영(Vercel)에서 한 인스턴스의 쓰기가 다른 인스턴스의
 * 채널 신호 창구(`…/changes`)에 닿게 한다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `CHANGE_BUS` | `supabase` · `memory`. 비우면 Vercel 에서 Supabase 주소와 서버 키가 있을 때 `supabase`, 아니면 `memory` |
 * | `SUPABASE_URL` · `SUPABASE_SECRET_KEY`(또는 `SUPABASE_SERVICE_ROLE_KEY`) | Broadcast 에 붙을 주소와 서버 키. 드라이브 바이트 저장소와 같은 값이다 |
 *
 * ⚠ **서버끼리만 쓰는 private 채널 하나(이름은 서버 키에서 짓는다)에 조직 번호 · 로그 번호와 서명만 싣는다.** 브라우저는 이 채널을 구독하지 않고, 화면은 늘 서버의 신호 창구를 지난다.
 * ⚠ 알림은 이 서버의 구독자에게 먼저 바로 가고(Broadcast 는 보낸 쪽에 되돌려 주지 않는다), 다른 서버에는 Broadcast 로 간다.
 * ⚠ **받은 알림은 서버끼리만 아는 서명을 확인한 뒤에만 나눠 준다**(보안 리뷰). 서명 키와 채널 이름은 서버 키에서 짓는다(`changeKeys`).
 *    Realtime 의 private 채널 규칙이 언젠가 열려도, 브라우저가 채널 이름을 알 수 없고 가짜 알림은 버려진다. 60초보다 오래된 알림도 버린다.
 * ⚠ Broadcast 에 붙지 못해도 이 서버 안의 알림은 실행된다. 알림은 힌트일 뿐이라, 신호 창구가 15초마다 조직의 로그를 커서 뒤로 읽어 다른 서버의 쓰기도 늦게나마 잡는다(2026-11-19).
 */
export type ChangeBusChoice =
    | { readonly kind: "memory" }
    | { readonly kind: "supabase"; readonly url: string; readonly key: string };

export const chooseChangeBus = (env: Readonly<Record<string, string | undefined>>): ChangeBusChoice =>
{
    const url = env.SUPABASE_URL ?? "";
    const key = (env.SUPABASE_SECRET_KEY ?? "") === "" ? (env.SUPABASE_SERVICE_ROLE_KEY ?? "") : (env.SUPABASE_SECRET_KEY ?? "");
    const ready = url !== "" && key !== "";
    const wanted = env.CHANGE_BUS ?? (env.VERCEL === "1" ? "supabase" : "memory");

    return wanted === "supabase" && ready ? { kind: "supabase", url, key } : { kind: "memory" };
};

/** 서버 키에서 지은 채널 이름과 서명 키. 같은 서버 키를 가진 인스턴스만 같은 값을 짓는다 */
export interface ChangeKeys
{
    readonly topic: string;
    readonly secret: string;
}

export const changeKeys = (serverKey: string): ChangeKeys =>
{
    const derive = (label: string): string => createHash("sha256").update(`os-changes:${label}:${serverKey}`).digest("base64url");

    return { topic: `os-changes-${derive("topic").slice(0, 24)}`, secret: derive("hmac") };
};

/** 알림 하나. 조직 번호 · 로그 번호 · 보낸 때(ms) · 서명이다 */
export interface SignedChange
{
    readonly tenantId: string;
    readonly seq: number;
    readonly at: number;
    readonly sig: string;
}

const signatureOf = (secret: string, tenantId: string, seq: number, at: number): string => createHmac("sha256", secret).update(`${tenantId}.${seq}.${at}`).digest("base64url");

export const signChange = (secret: string, tenantId: string, seq: number, at: number): SignedChange => ({ tenantId, seq, at, sig: signatureOf(secret, tenantId, seq, at) });

const MAX_AGE_MS = 60_000;

/** 받은 알림을 확인해 조직 번호와 로그 번호를 돌려준다. 모양 · 서명 · 때가 맞지 않으면 `undefined` 다 */
export const verifiedChange = (secret: string, payload: unknown, now: number): { readonly tenantId: string; readonly seq: number } | undefined =>
{
    if (typeof payload !== "object" || payload === null || !("tenantId" in payload) || !("seq" in payload) || !("at" in payload) || !("sig" in payload))
    {
        return undefined;
    }

    const { tenantId, seq, at, sig }: { readonly tenantId: unknown; readonly seq: unknown; readonly at: unknown; readonly sig: unknown } = payload;

    if (typeof tenantId !== "string" || tenantId === "" || typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 1 || typeof at !== "number" || typeof sig !== "string" || Math.abs(now - at) > MAX_AGE_MS)
    {
        return undefined;
    }

    const expected = Buffer.from(signatureOf(secret, tenantId, seq, at));
    const given = Buffer.from(sig);

    return expected.length === given.length && timingSafeEqual(expected, given) ? { tenantId, seq } : undefined;
};

/** Broadcast 채널에서 이 어댑터가 쓰는 만큼. 시험이 가짜 채널을 넣는다 */
export interface BroadcastChannel
{
    readonly listen: (onMessage: (payload: unknown) => void) => void;
    readonly send: (payload: SignedChange) => Promise<unknown>;
}

export const broadcastChangeBus = (channel: BroadcastChannel, secret: string, options: { readonly now?: () => number; readonly onError?: (error: unknown) => void } = {}): ChangeBus =>
{
    const local = memoryChangeBus();
    const now = options.now ?? Date.now;
    const onError = options.onError ?? (() => undefined);

    channel.listen((payload) =>
    {
        const change = verifiedChange(secret, payload, now());

        if (change !== undefined)
        {
            local.publish(change.tenantId, change.seq);
        }
    });

    return {
        publish: (tenantId, seq) =>
        {
            local.publish(tenantId, seq);
            channel.send(signChange(secret, tenantId, seq, now())).catch(onError);
        },
        subscribe: local.subscribe,
    };
};
