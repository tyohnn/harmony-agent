/**
 * 에이전트끼리 전하는 말의 사슬(10c-4). 코디네이터는 세션 사이에서 말을 전하고(`thread.send` · `thread.open`), 스레드의 에이전트는
 * 코디네이터에게 말을 보낸다(`coordinator.send`). 사람이 끼지 않은 채 그 말이 오가는 턴은 사람의 메시지 하나 뒤에 세 번까지다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * ⚠ **사슬은 전한 말에 실려 다닌다.** 전한 말의 꼬리표(`@os-playground/session` 의 `Relay`)에 처음 턴의 번호(`origin`)와 몇 번째로
 *    전한 말인지(`hops`)를 싣는다. 그 말로 시작한 턴이 다시 전하면 하나를 더한다. 그래서 DB 를 거슬러 세지 않아도 된다.
 * ⚠ **전한 말로 시작하지 않은 턴은 새 사슬을 세운다.** 사람의 메시지 · 스케줄러 · 웹훅 · 스레드 끝 알림이 연 턴이 그렇다. 사람이 스레드에 한마디
 *    하면 그 뒤로 다시 세 번까지 전할 수 있다.
 * ⚠ **보낸 수가 아니라 깊이를 센다.** 코디네이터가 한 턴에서 스레드 셋에 나눠 보내도 셋 모두 같은 횟수다. 일을 나눠 맡기는 것이
 *    코디네이터의 몫이라 막지 않는다. 막는 것은 둘이 서로 주고받으며 끝없이 실행되는 고리다.
 */

/** 사슬. 처음 턴의 번호와 그 뒤 에이전트끼리 전한 횟수다 */
export interface RelayChain
{
    readonly origin: string;
    readonly hops: number;
}

/** 사람의 메시지 하나 뒤에 에이전트끼리 전하는 턴의 상한 */
export const RELAY_LIMIT = 3;

/** 턴의 번호. 세션과 그 세션에서 몇 번째 말(0 부터)로 시작한 차례인지다 */
export const turnRef = (sessionId: string, turnIndex: number): string => `${sessionId}#${turnIndex}`;

/**
 * 지금 턴이 선 사슬. 턴을 연 말에 꼬리표가 있으면 그 사슬을 잇고, 없으면(사람의 메시지 · 시계 · 웹훅) 이 턴(`ref`)에서 새로 선다.
 */
export const chainOf = (opening: { readonly relay?: RelayChain } | undefined, ref: string): RelayChain =>
    opening?.relay === undefined ? { origin: ref, hops: 0 } : { origin: opening.relay.origin, hops: opening.relay.hops };

export type RelayVerdict =
    | { readonly kind: "ok"; readonly chain: RelayChain; readonly left: number }
    | { readonly kind: "too_many"; readonly origin: string; readonly hops: number; readonly limit: number };

/** 지금 턴에서 한 번 더 전한다. 상한을 넘으면 거절하고 지금 횟수와 상한을 돌려준다 */
export const nextRelay = (current: RelayChain): RelayVerdict =>
{
    const hops = current.hops + 1;

    return hops > RELAY_LIMIT
        ? { kind: "too_many", origin: current.origin, hops: current.hops, limit: RELAY_LIMIT }
        : { kind: "ok", chain: { origin: current.origin, hops }, left: RELAY_LIMIT - hops };
};
