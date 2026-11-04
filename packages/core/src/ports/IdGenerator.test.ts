import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import { IdGenerator } from "./IdGenerator.ts";
import { makeTestIdGenerator } from "../testing/IdGeneratorTest.ts";

/**
 * IdGenerator 포트.
 *  - 앱이 늘 id 를 만든다. DB 기본값에 기대지 않는다.
 *  - 운영 Layer 는 uuid v7 이다: 버전 니블이 7, 변형 비트가 10xx, 앞 48비트가 Clock 의 밀리초다.
 *  - 테스트 Layer 는 정해진 순열을 낸다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("IdGenerator 포트", () =>
{
    it.effect("운영 Layer 는 uuid v7 형식이고 앞 48비트가 Clock 의 시각이다", () =>
        Effect.gen(function*()
        {
            // 2026-09-06T00:00:00Z. 테스트 Clock 은 0 에서 시작하므로 실제 시각으로 옮긴다.
            const millis = 1_788_652_800_000;
            yield* TestClock.setTime(millis);

            const ids = yield* IdGenerator;
            const first = yield* ids.next;
            const second = yield* ids.next;

            assert.match(first, UUID);
            assert.match(second, UUID);
            assert.notStrictEqual(first, second);

            const embedded = Number.parseInt(first.slice(0, 8) + first.slice(9, 13), 16);
            assert.strictEqual(embedded, millis);
        }).pipe(Effect.provide(IdGenerator.layer)));

    it.effect("시각이 흐르면 id 는 사전순으로 뒤에 온다", () =>
        Effect.gen(function*()
        {
            yield* TestClock.setTime(1_788_652_800_000);
            const ids = yield* IdGenerator;
            const earlier = yield* ids.next;

            yield* TestClock.adjust("1 second");
            const later = yield* ids.next;

            assert.ok(earlier < later, `${earlier} < ${later}`);
        }).pipe(Effect.provide(IdGenerator.layer)));

    it.effect("테스트 Layer 는 결정적 순열을 내고 uuid 형식을 지킨다", () =>
        Effect.gen(function*()
        {
            const ids = yield* IdGenerator;
            const a = yield* ids.next;
            const b = yield* ids.next;

            assert.strictEqual(a, "00000000-0000-7000-8000-000000000001");
            assert.strictEqual(b, "00000000-0000-7000-8000-000000000002");
            assert.match(a, UUID);
        }).pipe(Effect.provide(makeTestIdGenerator())));
});
