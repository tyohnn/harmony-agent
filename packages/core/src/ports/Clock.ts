import { Context, DateTime, Effect, Layer } from "effect";

/**
 * 현재 시각 포트.
 *
 * 포트로 두는 까닭은 둘이다.
 *  1. 테스트에서 시간을 고정해야 유스케이스가 결정적으로 검증된다.
 *  2. Next 16 `cacheComponents` 는 렌더 중 `Date.now()` 같은 sync-IO 를
 *     blocking route 로 판정한다. 시각을 포트로 밀어내면 그 호출이
 *     렌더 트리가 아니라 어댑터 경계에 머문다.
 *
 * ⚠ 도메인과 유스케이스는 `Date` · `Date.now()` 를 직접 부르지 않는다. Effect 의 `DateTime` 으로 받는다.
 */
export class Clock extends Context.Service<Clock, {
    readonly now: Effect.Effect<DateTime.Utc>;
}>()("@os-playground/core/ports/Clock")
{
    /** 운영용 구현이다. Effect 런타임의 Clock 으로 현재 시각을 읽는다 */
    static readonly layer = Layer.effect(
        Clock,
        Effect.gen(function*()
        {
            return Clock.of({
                now: DateTime.now,
            });
        }),
    );
}
