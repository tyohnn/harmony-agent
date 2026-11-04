import { assert, describe, it } from "@effect/vitest";
import { DateTime, Effect, Layer } from "effect";

import { Clock } from "@os-playground/core/ports/Clock";
import { makeTestClock } from "@os-playground/core/testing/ClockTest";

import type { Envelope, SendAnswer } from "../domain/envelope.ts";
import { EnvelopeLedger } from "../ports/EnvelopeLedger.ts";
import { envelopeLedgerMemoryLayer } from "../testing/memory.ts";
import { drain, failureLevel, STALE_REASON, type EnvelopeHandler } from "./drain.ts";

const NOW = "2026-10-30T10:00:00.000Z";

const at = (minutes: number): string => new Date(Date.parse(NOW) + minutes * 60 * 1000).toISOString();

/** 고정된 시각과 메모리 장부 */
const fixed = () => Layer.merge(makeTestClock(NOW), envelopeLedgerMemoryLayer());

/** 무언가를 한 뒤 보냈다고 답한다 */
const sentAfter = (effect: () => void) => (): Effect.Effect<SendAnswer> =>
    Effect.sync(() =>
    {
        effect();

        return { kind: "sent" } as const;
    });

const handler = (kind: string, send: (envelope: Envelope) => Effect.Effect<SendAnswer>, customerFacing = false): EnvelopeHandler =>
    ({ kind, customerFacing, send });

const enqueue = (kind: string, count: number, now = NOW) =>
    Effect.gen(function*()
    {
        const ledger = yield* EnvelopeLedger;

        return yield* ledger.enqueue(
            Array.from({ length: count }, (_, index) => ({
                kind,
                subjectId: String(index),
                payload: { index },
                idempotencyKey: `${kind}:${index}:${now}`,
            })),
            now,
        );
    });

const statuses = (kind: string, count: number) =>
    Effect.gen(function*()
    {
        const ledger = yield* EnvelopeLedger;

        return yield* Effect.forEach(Array.from({ length: count }, (_, index) => String(index)), (subjectId) =>
            Effect.map(ledger.bySubject({ kind, subjectId }), (rows) => rows[0]?.status));
    });

/** 처리기가 앞당기는 시계. 한 회차의 시간 예산을 잰다 */
let clock = Date.parse(NOW);

const movingClock = Layer.succeed(Clock, Clock.of({ now: Effect.sync(() => DateTime.fromDateUnsafe(new Date(clock))) }));

describe("발송기", () =>
{
    it.effect("종류마다 맞는 처리기에 봉투를 넘긴다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("a.mail", 2);
            yield* enqueue("b.slack", 1);
            const seen: Array<string> = [];

            const summary = yield* drain({
                handlers: [
                    handler("a.mail", (one) => sentAfter(() => seen.push(`a:${one.subjectId}`))()),
                    handler("b.slack", (one) => sentAfter(() => seen.push(`b:${one.subjectId}`))()),
                ],
            });

            assert.deepStrictEqual(seen.sort(), ["a:0", "a:1", "b:0"]);
            assert.deepStrictEqual(summary, { claimed: 3, sent: 3, retried: 0, skipped: 0, dead: 0 });
        }).pipe(Effect.provide(fixed())));

    it.effect("처리기가 없는 종류의 봉투는 집지 않는다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("other.kind", 1);

            const summary = yield* drain({ handlers: [handler("a.mail", () => Effect.succeed({ kind: "sent" }))] });

            assert.strictEqual(summary.claimed, 0);
            assert.deepStrictEqual(yield* statuses("other.kind", 1), ["pending"]);
        }).pipe(Effect.provide(fixed())));

    it.effect("처리기가 실패해도 그 봉투만 미루고 나머지를 계속 보낸다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("a.mail", 3);

            const summary = yield* drain({
                handlers: [handler("a.mail", (one) => one.subjectId === "1" ? Effect.die(new Error("터짐")) : Effect.succeed({ kind: "sent" }))],
            });

            assert.deepStrictEqual(summary, { claimed: 3, sent: 2, retried: 1, skipped: 0, dead: 0 });
            assert.deepStrictEqual(yield* statuses("a.mail", 3), ["sent", "pending", "sent"]);
        }).pipe(Effect.provide(fixed())));

    it.effect("받는 쪽이 거절한 봉투는 dead 로 닫는다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("a.mail", 1);

            const summary = yield* drain({ handlers: [handler("a.mail", () => Effect.succeed({ kind: "rejected", message: "422" }))] });

            assert.strictEqual(summary.dead, 1);
            assert.deepStrictEqual(yield* statuses("a.mail", 1), ["dead"]);
        }).pipe(Effect.provide(fixed())));

    it.effect("쌓은 지 하루가 지난 봉투는 처리기를 부르지 않고 skipped 로 닫는다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("a.mail", 1, at(-25 * 60));
            let called = false;

            const summary = yield* drain({
                handlers: [handler("a.mail", sentAfter(() =>
                {
                    called = true;
                }))],
            });
            const [row] = yield* (yield* EnvelopeLedger).bySubject({ kind: "a.mail", subjectId: "0" });

            assert.isFalse(called);
            assert.strictEqual(summary.skipped, 1);
            assert.strictEqual(row?.lastError, STALE_REASON);
        }).pipe(Effect.provide(fixed())));

    it.effect("한 회차가 60초를 넘기면 다음 묶음을 집지 않는다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("a.mail", 25);

            const summary = yield* drain({
                // 봉투 하나에 4초가 걸린다. 첫 묶음 열 통이 40초, 둘째 묶음이 80초에 끝나 셋째는 집지 않는다
                handlers: [handler("a.mail", sentAfter(() =>
                {
                    clock += 4000;
                }))],
            });

            assert.strictEqual(summary.claimed, 20);
        }).pipe(Effect.provide(Layer.merge(movingClock, envelopeLedgerMemoryLayer()))));

    it.effect("한 회차가 집은 수 · 보낸 수 · 미룬 수 · 닫은 수 · dead 수를 돌려준다", () =>
        Effect.gen(function*()
        {
            yield* enqueue("a.mail", 4);
            const answers: ReadonlyArray<SendAnswer> = [
                { kind: "sent" },
                { kind: "failed", message: "503" },
                { kind: "skip", reason: "취소" },
                { kind: "rejected", message: "422" },
            ];

            const summary = yield* drain({ handlers: [handler("a.mail", (one) => Effect.succeed(answers[Number(one.subjectId)]!))] });

            assert.deepStrictEqual(summary, { claimed: 4, sent: 1, retried: 1, skipped: 1, dead: 1 });
        }).pipe(Effect.provide(fixed())));
});

describe("실패를 남기는 수준", () =>
{
    it("고객에게 닿는 봉투의 dead 는 오류 수준으로 남긴다", () =>
    {
        assert.strictEqual(failureLevel({ customerFacing: true }, { kind: "dead", error: "x" }), "error");
        assert.strictEqual(failureLevel({ customerFacing: true }, { kind: "retry", notBefore: NOW, error: "x" }), "warning");
    });

    it("내부 봉투의 dead 는 경고 수준이고 미룬 것은 남기지 않는다", () =>
    {
        assert.strictEqual(failureLevel({ customerFacing: false }, { kind: "dead", error: "x" }), "warning");
        assert.strictEqual(failureLevel({ customerFacing: false }, { kind: "retry", notBefore: NOW, error: "x" }), null);
        assert.strictEqual(failureLevel({ customerFacing: false }, { kind: "sent", result: null }), null);
    });
});
