import { DateTime, Effect, Layer } from "effect";

import { Clock } from "../ports/Clock.ts";

/**
 * 테스트용 Clock 어댑터다. 고정된 시각을 돌려준다.
 *
 * 도메인 테스트는 이 Layer 하나만 갈아 끼우면 도커도 DB 도 없이 돈다. 시간은 `tdd` 스킬의 `mocking.md` 가 모킹을
 * 허락하는 시스템 경계이고, 여기서는 모킹하지 않고 **주입**한다.
 *
 * `fromDateUnsafe` 는 테스트 픽스처에만 쓴다. 잘못된 리터럴이면 곧바로 터지는 편이 Invalid Date 로 조용히 흘러가는
 * 것보다 낫다. 운영 코드에서는 쓰지 않는다.
 */
export const makeTestClock = (iso: string): Layer.Layer<Clock> =>
    Layer.succeed(
        Clock,
        Clock.of({
            now: Effect.succeed(DateTime.fromDateUnsafe(new Date(iso))),
        }),
    );
