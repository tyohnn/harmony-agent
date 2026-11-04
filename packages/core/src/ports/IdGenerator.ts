import { Context, Crypto, Effect, Layer } from "effect";

/**
 * 줄의 id 를 만드는 포트.
 *
 * 새 줄의 id 는 **앱이 커밋 전에 만든다.** 방금 만든 줄에 다른 줄을 걸어야 할 때가 있고, 멱등 재시도가 같은 id 를
 * 내야 하기 때문이다. 그래서 DB 기본값(`gen_random_uuid()` · `uuidv7()`)에 기대지 않고 Postgres 판과도 상관없다.
 *
 * 포트로 두는 까닭은 `Clock` 과 같다. 테스트가 결정적이어야 하고, Next 16 `cacheComponents` 는 렌더 중
 * `crypto.randomUUID()` 를 sync-IO 로 판정한다. 생성은 어댑터 경계(executor)에 머문다.
 *
 * 운영 Layer 는 uuid v7 이다. 앞 48비트가 밀리초 시각이라 B-tree 삽입이 시간순으로 모이고(v4 의 조각화가 없다),
 * 시각은 Effect 의 Clock 에서 읽어 `TestClock` 으로 고정할 수 있다.
 */
export class IdGenerator extends Context.Service<IdGenerator, {
    readonly next: Effect.Effect<string>;
}>()("@os-playground/core/ports/IdGenerator")
{
    /** 운영용이다. Web Crypto 의 난수와 Effect Clock 의 시각으로 uuid v7 을 만든다 */
    static readonly layer = Layer.effect(
        IdGenerator,
        Effect.gen(function*()
        {
            const crypto = Crypto.make({
                randomBytes: (size) => globalThis.crypto.getRandomValues(new Uint8Array(size)),
                // DOM lib 의 BufferSource 는 ArrayBuffer 위의 뷰만 받는다. SharedArrayBuffer 일 가능성을 지우려고 복사한다
                digest: (algorithm, data) =>
                    Effect.promise(async () => new Uint8Array(await globalThis.crypto.subtle.digest(algorithm, new Uint8Array(data)))),
            });

            return IdGenerator.of({
                // Crypto 의 v7 은 PlatformError 채널을 갖지만 난수와 시각 읽기는 실패할 길이 없다. 결함으로만 다룬다.
                next: Effect.orDie(crypto.randomUUIDv7),
            });
        }),
    );
}
