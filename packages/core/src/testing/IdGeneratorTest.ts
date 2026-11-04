import { Effect, Layer, Ref } from "effect";

import { IdGenerator } from "../ports/IdGenerator.ts";

/**
 * 테스트용 IdGenerator 다. 정해진 순열을 낸다.
 *
 * `00000000-0000-7000-8000-000000000001`, `…0002`, … 순서다. uuid v7 의 형식(버전 7 · 변형 10xx)은 지키되
 * 시각과 난수 대신 카운터를 쓰므로 테스트가 생성된 id 를 리터럴로 단언할 수 있다.
 * `Clock` 을 `makeTestClock` 으로 고정하는 것과 같은 자리다.
 */
export const makeTestIdGenerator = (start = 1): Layer.Layer<IdGenerator> =>
    Layer.effect(
        IdGenerator,
        Effect.gen(function*()
        {
            const counter = yield* Ref.make(start);

            return IdGenerator.of({
                next: Ref.getAndUpdate(counter, (n) => n + 1).pipe(
                    Effect.map((n) => `00000000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`),
                ),
            });
        }),
    );
