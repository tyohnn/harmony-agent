import { memoryChangeBus, type ChangeBus } from "@os-playground/kernel";

/**
 * 「바뀌었음」 버스의 어댑터 고르기와 Supabase Broadcast 어댑터(2026-11-11). 서버가 여럿인 운영(Vercel)에서 한 인스턴스의 쓰기가 다른 인스턴스의
 * 채널 신호 창구(`…/changes`)에 닿게 한다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `CHANGE_BUS` | `supabase` · `memory`. 비우면 Vercel 에서 Supabase 주소와 서버 열쇠가 있을 때 `supabase`, 아니면 `memory` |
 * | `SUPABASE_URL` · `SUPABASE_SECRET_KEY`(또는 `SUPABASE_SERVICE_ROLE_KEY`) | Broadcast 에 붙을 주소와 서버 열쇠. 드라이브 바이트 저장소와 같은 값이다 |
 *
 * ⚠ **서버끼리만 쓰는 private 채널 하나(`os-changes`)에 조직 번호만 싣는다.** 브라우저는 이 채널을 구독하지 않고, 화면은 늘 서버의 신호 창구를 지난다.
 * ⚠ 알림은 이 서버의 구독자에게 먼저 바로 가고(Broadcast 는 보낸 쪽에 되돌려 주지 않는다), 다른 서버에는 Broadcast 로 간다.
 * ⚠ Broadcast 에 붙지 못해도 이 서버 안의 알림은 돈다. 신호 창구가 60초마다 한 번 다시 견주므로 다른 서버의 쓰기도 늦게나마 닿는다.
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

/** Broadcast 채널에서 이 어댑터가 쓰는 만큼. 시험이 가짜 채널을 넣는다 */
export interface BroadcastChannel
{
    readonly listen: (onMessage: (payload: unknown) => void) => void;
    readonly send: (payload: { readonly tenantId: string }) => Promise<unknown>;
}

const tenantOf = (payload: unknown): string | undefined =>
{
    if (typeof payload !== "object" || payload === null || !("tenantId" in payload))
    {
        return undefined;
    }

    const value: unknown = payload.tenantId;

    return typeof value === "string" && value !== "" ? value : undefined;
};

export const broadcastChangeBus = (channel: BroadcastChannel, onError: (error: unknown) => void = () => undefined): ChangeBus =>
{
    const local = memoryChangeBus();

    channel.listen((payload) =>
    {
        const tenantId = tenantOf(payload);

        if (tenantId !== undefined)
        {
            local.publish(tenantId);
        }
    });

    return {
        publish: (tenantId) =>
        {
            local.publish(tenantId);
            channel.send({ tenantId }).catch(onError);
        },
        subscribe: local.subscribe,
    };
};
