import { Effect, Layer } from "effect";

import { isClaimable, type Envelope } from "../domain/envelope.ts";
import { EnvelopeLedger, EnvelopeNotClaimed } from "../ports/EnvelopeLedger.ts";

/**
 * 장부의 메모리 구현. 계약이 Postgres 구현과 함께 잰다.
 *
 * ⚠ **집는 판정은 `isClaimable` 을 그대로 쓴다.** Postgres 구현의 SQL 이 같은 봉투를 고르는지는 계약이 잰다.
 */
export const makeEnvelopeLedgerMemory = () =>
{
    const rows: Array<Envelope> = [];
    let next = 1;

    const replace = (updated: Envelope): Envelope =>
    {
        rows[rows.findIndex((one) => one.id === updated.id)] = updated;

        return updated;
    };

    return EnvelopeLedger.of({
        enqueue: (drafts, now) =>
            Effect.sync(() =>
                drafts.map((draft) =>
                {
                    const existing = rows.find((one) => one.idempotencyKey === draft.idempotencyKey);

                    if (existing !== undefined)
                    {
                        return existing;
                    }

                    const created: Envelope = {
                        id: String(next++),
                        kind: draft.kind,
                        subjectId: draft.subjectId,
                        payload: draft.payload,
                        idempotencyKey: draft.idempotencyKey,
                        status: "pending",
                        attempts: 0,
                        notBefore: draft.notBefore ?? now,
                        claimedAt: null,
                        lastError: null,
                        result: null,
                        createdAt: now,
                        settledAt: null,
                    };

                    rows.push(created);

                    return created;
                })),

        claim: ({ kinds, limit, now }) =>
            Effect.sync(() =>
                rows
                    .filter((one) => kinds.includes(one.kind) && isClaimable(one, now))
                    .sort((left, right) => Number(left.id) - Number(right.id))
                    .slice(0, limit)
                    .map((one) => replace({ ...one, status: "sending", claimedAt: now, attempts: one.attempts + 1 }))),

        settle: ({ id, settlement, now }) =>
        {
            const row = rows.find((one) => one.id === id);

            if (row === undefined || row.status !== "sending")
            {
                return Effect.fail(new EnvelopeNotClaimed({ id }));
            }

            switch (settlement.kind)
            {
                case "sent":
                    return Effect.succeed(replace({ ...row, status: "sent", result: settlement.result, lastError: null, settledAt: now }));
                case "retry":
                    return Effect.succeed(replace({ ...row, status: "pending", notBefore: settlement.notBefore, lastError: settlement.error, result: null }));
                case "skipped":
                    return Effect.succeed(replace({ ...row, status: "skipped", lastError: settlement.reason, result: null, settledAt: now }));
                case "dead":
                    return Effect.succeed(replace({ ...row, status: "dead", lastError: settlement.error, result: null, settledAt: now }));
            }
        },

        deadSince: (since) =>
            Effect.sync(() => rows.filter((one) => one.status === "dead" && one.settledAt !== null && one.settledAt > since)),

        bySubject: ({ kind, subjectId }) =>
            Effect.sync(() => rows.filter((one) => one.kind === kind && one.subjectId === subjectId)),
    });
};

export const envelopeLedgerMemoryLayer = (): Layer.Layer<EnvelopeLedger> =>
    Layer.sync(EnvelopeLedger, makeEnvelopeLedgerMemory);
