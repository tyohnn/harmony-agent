import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { isClaimable, type EnvelopeDraft } from "../../domain/envelope.ts";
import { EnvelopeLedger } from "../../ports/EnvelopeLedger.ts";

/**
 * 발송 장부의 계약. 메모리 구현과 Postgres 구현이 **같은 코드로** 돈다.
 *
 * ⚠ **종류를 검사마다 새로 짓는다.** Postgres 는 여러 검사가 한 표를 함께 쓰므로, 집기가 남의 봉투까지 집어
 *    온다. 종류로 걸러 이 검사의 봉투만 본다.
 */
export type MakeLedgerLayer = () => Layer.Layer<EnvelopeLedger>;

const NOW = "2026-10-30T10:00:00.000Z";

const at = (minutes: number): string => new Date(Date.parse(NOW) + minutes * 60 * 1000).toISOString();

const freshKind = (): string => `test.k${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;

const draft = (kind: string, patch: Partial<EnvelopeDraft> = {}): EnvelopeDraft => ({
    kind,
    subjectId: "7",
    payload: { to: "kim@example.test" },
    idempotencyKey: `${kind}:${crypto.randomUUID()}`,
    ...patch,
});

export const envelopeLedgerContract = (name: string, makeLayer: MakeLedgerLayer) =>
{
    describe(`발송 장부 (${name})`, () =>
    {
        it.effect("INV-DISPATCH-03 같은 열쇠로 두 번 쌓으면 앞의 봉투를 돌려준다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();
                const one = draft(kind);

                const [first] = yield* ledger.enqueue([one], NOW);
                const [again] = yield* ledger.enqueue([{ ...one, payload: { to: "other@example.test" } }], at(1));

                assert.strictEqual(again?.id, first?.id);
                assert.deepStrictEqual(again?.payload, { to: "kim@example.test" });
                assert.strictEqual((yield* ledger.bySubject({ kind, subjectId: "7" })).length, 1);
            }).pipe(Effect.provide(makeLayer())));

        it.effect("쌓은 봉투는 pending 이고 시도 수가 0 이다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const [created] = yield* ledger.enqueue([draft(freshKind())], NOW);

                assert.strictEqual(created?.status, "pending");
                assert.strictEqual(created?.attempts, 0);
                assert.strictEqual(created?.notBefore, NOW);
                assert.strictEqual(created?.createdAt, NOW);
            }).pipe(Effect.provide(makeLayer())));

        it.effect("오래된 봉투부터 묶음 크기만큼 집는다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();
                const created = yield* ledger.enqueue([draft(kind), draft(kind), draft(kind)], NOW);

                const claimed = yield* ledger.claim({ kinds: [kind], limit: 2, now: NOW });

                assert.deepStrictEqual(claimed.map((one) => one.id), created.slice(0, 2).map((one) => one.id));
            }).pipe(Effect.provide(makeLayer())));

        it.effect("집은 봉투는 sending 이 되고 시도 수가 하나 늘어난다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();

                yield* ledger.enqueue([draft(kind)], NOW);
                const [claimed] = yield* ledger.claim({ kinds: [kind], limit: 10, now: at(1) });

                assert.strictEqual(claimed?.status, "sending");
                assert.strictEqual(claimed?.attempts, 1);
                assert.strictEqual(claimed?.claimedAt, at(1));
            }).pipe(Effect.provide(makeLayer())));

        it.effect("주어진 종류의 봉투만 집는다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const mine = freshKind();
                const other = freshKind();

                yield* ledger.enqueue([draft(mine), draft(other)], NOW);
                const claimed = yield* ledger.claim({ kinds: [mine], limit: 10, now: NOW });

                assert.deepStrictEqual(claimed.map((one) => one.kind), [mine]);
            }).pipe(Effect.provide(makeLayer())));

        it.effect("집는 문장이 순수 규칙과 같은 봉투를 고른다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();
                const [sent, later, stuck, closed, fresh] = yield* ledger.enqueue([
                    draft(kind),
                    draft(kind, { notBefore: at(30) }),
                    draft(kind),
                    draft(kind),
                    draft(kind),
                ], NOW);

                // 10:00 에 셋을 집고 하나는 보내고 하나는 닫는다. 남은 하나는 집힌 채 멈춘다
                yield* ledger.claim({ kinds: [kind], limit: 3, now: NOW });
                yield* ledger.settle({ id: sent!.id, settlement: { kind: "sent", result: null }, now: NOW });
                yield* ledger.settle({ id: closed!.id, settlement: { kind: "skipped", reason: "x" }, now: NOW });
                // 10:09 에 마지막 하나를 집는다. 10:16 에는 아직 임대 안이다
                yield* ledger.claim({ kinds: [kind], limit: 1, now: at(9) });

                const now = at(16);
                const before = yield* ledger.bySubject({ kind, subjectId: "7" });
                const expected = before.filter((one) => isClaimable(one, now)).map((one) => one.id);
                const claimed = yield* ledger.claim({ kinds: [kind], limit: 10, now });

                assert.deepStrictEqual(expected, [stuck!.id]);
                assert.deepStrictEqual(claimed.map((one) => one.id), expected);
                assert.notInclude(expected, later!.id);
                assert.notInclude(expected, fresh!.id);
            }).pipe(Effect.provide(makeLayer())));

        it.effect("미룬 봉투는 pending 으로 돌아가고 그 때가 되어야 다시 집힌다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();

                yield* ledger.enqueue([draft(kind)], NOW);
                const [claimed] = yield* ledger.claim({ kinds: [kind], limit: 1, now: NOW });
                const settled = yield* ledger.settle({
                    id: claimed!.id,
                    settlement: { kind: "retry", notBefore: at(5), error: "503" },
                    now: NOW,
                });

                assert.strictEqual(settled.status, "pending");
                assert.strictEqual(settled.lastError, "503");
                assert.strictEqual(settled.settledAt, null);
                assert.strictEqual((yield* ledger.claim({ kinds: [kind], limit: 1, now: at(4) })).length, 0);
                assert.strictEqual((yield* ledger.claim({ kinds: [kind], limit: 1, now: at(5) }))[0]?.attempts, 2);
            }).pipe(Effect.provide(makeLayer())));

        it.effect("보낸 봉투는 남긴 것과 닫힌 때를 함께 적는다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();

                yield* ledger.enqueue([draft(kind)], NOW);
                const [claimed] = yield* ledger.claim({ kinds: [kind], limit: 1, now: NOW });
                const settled = yield* ledger.settle({
                    id: claimed!.id,
                    settlement: { kind: "sent", result: { providerMessageId: "m1" } },
                    now: at(1),
                });

                assert.strictEqual(settled.status, "sent");
                assert.deepStrictEqual(settled.result, { providerMessageId: "m1" });
                assert.strictEqual(settled.settledAt, at(1));
            }).pipe(Effect.provide(makeLayer())));

        it.effect("INV-DISPATCH-02 sending 이 아닌 봉투를 닫으려 하면 거절한다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();

                const [pending] = yield* ledger.enqueue([draft(kind)], NOW);
                const unclaimed = yield* ledger.settle({ id: pending!.id, settlement: { kind: "sent", result: null }, now: NOW }).pipe(Effect.flip);

                const [claimed] = yield* ledger.claim({ kinds: [kind], limit: 1, now: NOW });
                yield* ledger.settle({ id: claimed!.id, settlement: { kind: "sent", result: null }, now: NOW });
                const late = yield* ledger.settle({ id: claimed!.id, settlement: { kind: "dead", error: "늦은 답" }, now: at(1) }).pipe(Effect.flip);

                assert.strictEqual(unclaimed._tag, "EnvelopeNotClaimed");
                assert.strictEqual(late._tag, "EnvelopeNotClaimed");
                assert.strictEqual((yield* ledger.bySubject({ kind, subjectId: "7" }))[0]?.status, "sent");
            }).pipe(Effect.provide(makeLayer())));

        it.effect("이 때 뒤에 dead 가 된 봉투만 돌려준다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();

                yield* ledger.enqueue([draft(kind), draft(kind)], NOW);
                const [early, late] = yield* ledger.claim({ kinds: [kind], limit: 2, now: NOW });
                yield* ledger.settle({ id: early!.id, settlement: { kind: "dead", error: "a" }, now: at(1) });
                yield* ledger.settle({ id: late!.id, settlement: { kind: "dead", error: "b" }, now: at(10) });

                const since = (yield* ledger.deadSince(at(5))).filter((one) => one.kind === kind);

                assert.deepStrictEqual(since.map((one) => one.id), [late!.id]);
            }).pipe(Effect.provide(makeLayer())));
    });
};
