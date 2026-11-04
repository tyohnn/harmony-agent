import { assert, describe, it } from "@effect/vitest";
import { DateTime, Effect } from "effect";

import { Clock } from "./Clock.ts";
import { makeTestClock } from "../testing/ClockTest.ts";

/**
 * 포트를 요구하는 코드가 Layer 를 주입하는 것만으로 도커와 DB 없이 같은 답을 내는지 잰다.
 * 유스케이스 테스트도 같은 모양으로 쌓는다.
 */
describe("Clock 포트", () =>
{
    it.effect("주입된 Layer 가 고정 시각을 돌려준다", () =>
        Effect.gen(function*()
        {
            const clock = yield* Clock;
            const now = yield* clock.now;

            assert.strictEqual(
                DateTime.formatIso(now),
                "2026-09-04T00:00:00.000Z",
            );
        }).pipe(
            Effect.provide(makeTestClock("2026-09-04T00:00:00.000Z")),
        ));
});
