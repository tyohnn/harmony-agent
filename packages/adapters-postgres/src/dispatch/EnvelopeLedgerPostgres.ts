// ⚠ 이 import 가 게이트다. DB 자격증명을 다루는 모듈은 클라이언트 번들로 새면 빌드가 깨져야 한다.
import "server-only";

import { Effect, Layer } from "effect";

import {
    isEnvelopeStatus,
    leaseExpiredBefore,
    type Envelope,
    type EnvelopeDraft,
    type EnvelopeStatus,
} from "@os-playground/dispatch/domain/envelope";
import { EnvelopeLedger, EnvelopeLedgerError, EnvelopeNotClaimed } from "@os-playground/dispatch/ports/EnvelopeLedger";

import { poolExecutor, postgresPool, type SqlExecutor } from "../connection.ts";

/**
 * EnvelopeLedger 의 Postgres 구현. `dispatch.envelope` 한 표다. 
 *
 * ⚠ **집기는 한 문장이다.** `for update skip locked` 로 고르고 같은 문장에서 `sending` 으로 바꾼다. 트랜잭션 모드
 *    풀러에서는 문장 하나가 트랜잭션 하나라, 고르는 것과 바꾸는 것을 두 문장으로 나누면 그 사이에 잠금이 풀려 두
 *    발송기가 같은 봉투를 집는다(INV-DISPATCH-01).
 * ⚠ **집는 문장이 `isClaimable` 을 SQL 로 옮긴 것이다.** 임대가 풀린 때는 `leaseExpiredBefore` 하나에서 온다. 둘이 갈라지면 메모리에서는
 *    집히는 봉투가 배포에서는 영영 남는다. 같은 계약이 두 구현을 함께 잰다.
 * ⚠ **닫기는 `sending` 인 봉투만 바꾼다**(INV-DISPATCH-02). 늦게 온 답이 다시 집힌 뒤의 결과를 덮지 않게 한다.
 * ⚠ **쌓기는 열쇠가 부딪히면 있던 봉투를 돌려준다**(INV-DISPATCH-03). `do update` 로 받아 오면 UPDATE 권한이
 *    없는 롤이 쌓을 수 없으므로, `do nothing` 으로 넣고 같은 문장에서 있던 줄을 함께 읽는다.
 */
type EnvelopeRow = {
    id: string;
    kind: string;
    subject_id: string | null;
    payload: Record<string, unknown>;
    idempotency_key: string;
    status: string;
    attempts: number;
    not_before: Date;
    claimed_at: Date | null;
    last_error: string | null;
    result: Record<string, unknown> | null;
    created_at: Date;
    settled_at: Date | null;
};

const COLUMNS = `id::text as id, kind, subject_id, payload, idempotency_key, status, attempts, not_before, claimed_at,
                 last_error, result, created_at, settled_at`;

/** 갱신하는 표와 고른 줄이 같은 이름을 가져 `returning` 에서 표를 밝힌다 */
const QUALIFIED = COLUMNS.split(",")
    .map((column) => column.trim())
    .map((column) => (column.startsWith("id::text") ? "envelope.id::text as id" : `envelope.${column}`))
    .join(", ");

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());

/** CHECK(`envelope_status_check`)가 다섯 값 밖을 막지만, 어긋난 값이 오면 조용히 넘기지 않고 깨진다 */
const statusOf = (value: string): EnvelopeStatus =>
{
    if (!isEnvelopeStatus(value))
    {
        throw new Error(`모르는 봉투 상태: ${value}`);
    }

    return value;
};

const toEnvelope = (row: EnvelopeRow): Envelope => ({
    id: row.id,
    kind: row.kind,
    subjectId: row.subject_id,
    payload: row.payload,
    idempotencyKey: row.idempotency_key,
    status: statusOf(row.status),
    attempts: row.attempts,
    notBefore: row.not_before.toISOString(),
    claimedAt: iso(row.claimed_at),
    lastError: row.last_error,
    result: row.result,
    createdAt: row.created_at.toISOString(),
    settledAt: iso(row.settled_at),
});

const byId = (left: Envelope, right: Envelope): number => Number(left.id) - Number(right.id);

const NUMERIC = /^\d+$/;

/**
 * 봉투를 쌓는 문장. 도메인의 저장소가 자기 트랜잭션 안에서 같은 문장으로 쌓는다.
 *
 * ⚠ **열쇠가 같은 봉투는 넣지 않고 있던 것을 돌려준다.** 돌려주는 순서는 넘긴 순서다.
 */
export const insertEnvelopes = async (
    sql: SqlExecutor,
    drafts: ReadonlyArray<EnvelopeDraft>,
    now: string,
): Promise<ReadonlyArray<Envelope>> =>
{
    if (drafts.length === 0)
    {
        return [];
    }

    const result = await sql.query<EnvelopeRow>(
        `with draft as (
             select *
               from unnest($1::text[], $2::text[], $3::jsonb[], $4::text[], $5::timestamptz[])
                 with ordinality as one(kind, subject_id, payload, idempotency_key, not_before, ord)
         ),
         inserted as (
             insert into dispatch.envelope (kind, subject_id, payload, idempotency_key, not_before, created_at)
             select kind, subject_id, payload, idempotency_key, coalesce(not_before, $6::timestamptz), $6::timestamptz
               from draft
              order by ord
             on conflict (idempotency_key) do nothing
             returning ${COLUMNS}
         ),
         existing as (
             select ${COLUMNS}
               from dispatch.envelope
              where idempotency_key in (select idempotency_key from draft)
         )
         select * from inserted
         union all
         select * from existing where idempotency_key not in (select idempotency_key from inserted)`,
        [
            drafts.map((one) => one.kind),
            drafts.map((one) => one.subjectId),
            drafts.map((one) => JSON.stringify(one.payload)),
            drafts.map((one) => one.idempotencyKey),
            drafts.map((one) => one.notBefore ?? null),
            now,
        ],
    );

    const byKey = new Map(result.rows.map((row) => [row.idempotency_key, toEnvelope(row)]));

    return drafts.flatMap((one) =>
    {
        const found = byKey.get(one.idempotencyKey);

        return found === undefined ? [] : [found];
    });
};

/** 열쇠로 봉투를 읽는다. 도메인의 저장소가 제 행 위에 봉투를 겹쳐 그릴 때 쓴다 */
export const envelopesByKeys = async (
    sql: SqlExecutor,
    keys: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, Envelope>> =>
{
    if (keys.length === 0)
    {
        return new Map();
    }

    const result = await sql.query<EnvelopeRow>(
        `select ${COLUMNS} from dispatch.envelope where idempotency_key = any($1::text[])`,
        [keys],
    );

    return new Map(result.rows.map((row) => [row.idempotency_key, toEnvelope(row)]));
};

export const makeEnvelopeLedgerPostgres = (sql: SqlExecutor) =>
{
    const fail = (where: string) => (cause: unknown) =>
        new EnvelopeLedgerError({ message: `${where}: ${String(cause)}` });
    // 모르는 상태의 줄(`statusOf`)은 결함이 아니라 이 포트의 오류로 돌려준다
    const decode = <A>(where: string, rows: () => A) => Effect.try({ try: rows, catch: fail(`${where}(decode)`) });

    return EnvelopeLedger.of({
        enqueue: (drafts, now) =>
            Effect.tryPromise({ try: () => insertEnvelopes(sql, drafts, now), catch: fail("enqueue") }),

        claim: ({ kinds, limit, now }) =>
            kinds.length === 0
                ? Effect.succeed([])
                : Effect.tryPromise({
                    try: () => sql.query<EnvelopeRow>(
                        `with chosen as (
                             select id
                               from dispatch.envelope
                              where kind = any($1::text[])
                                and (   (status = 'pending' and not_before <= $3::timestamptz)
                                     or (status = 'sending' and (claimed_at is null or claimed_at < $4::timestamptz)))
                              order by id
                              limit $2
                                for update skip locked
                         )
                         update dispatch.envelope envelope
                            set status = 'sending', claimed_at = $3::timestamptz, attempts = envelope.attempts + 1,
                                updated_at = $3::timestamptz
                           from chosen
                          where envelope.id = chosen.id
                         returning ${QUALIFIED}`,
                        [kinds, limit, now, leaseExpiredBefore(now)],
                    ),
                    catch: fail("claim"),
                }).pipe(Effect.flatMap((result) =>
                    // `returning` 은 순서를 약속하지 않는다. 오래된 것부터 보내도록 다시 줄 세운다
                    decode("claim", () => result.rows.map(toEnvelope).sort(byId)))),

        settle: ({ id, settlement, now }) =>
        {
            if (!NUMERIC.test(id))
            {
                return Effect.fail(new EnvelopeNotClaimed({ id }));
            }

            const [status, notBefore, lastError, result, settledAt] = ((): readonly [
                EnvelopeStatus,
                string | null,
                string | null,
                string | null,
                string | null,
            ] =>
            {
                switch (settlement.kind)
                {
                    case "sent":
                        return ["sent", null, null, settlement.result === null ? null : JSON.stringify(settlement.result), now];
                    case "retry":
                        return ["pending", settlement.notBefore, settlement.error, null, null];
                    case "skipped":
                        return ["skipped", null, settlement.reason, null, now];
                    case "dead":
                        return ["dead", null, settlement.error, null, now];
                }
            })();

            return Effect.tryPromise({
                try: () => sql.query<EnvelopeRow>(
                    `update dispatch.envelope
                        set status = $2,
                            not_before = coalesce($3::timestamptz, not_before),
                            last_error = $4,
                            result = $5::jsonb,
                            settled_at = $6::timestamptz,
                            updated_at = $7::timestamptz
                      where id = $1::bigint and status = 'sending'
                     returning ${COLUMNS}`,
                    [id, status, notBefore, lastError, result, settledAt, now],
                ),
                catch: fail("settle"),
            }).pipe(Effect.flatMap((rows): Effect.Effect<Envelope, EnvelopeLedgerError | EnvelopeNotClaimed> =>
            {
                const row = rows.rows[0];

                return row === undefined ? Effect.fail(new EnvelopeNotClaimed({ id })) : decode("settle", () => toEnvelope(row));
            }));
        },

        deadSince: (since) =>
            Effect.tryPromise({
                try: () => sql.query<EnvelopeRow>(
                    `select ${COLUMNS} from dispatch.envelope
                      where status = 'dead' and settled_at > $1::timestamptz
                      order by id`,
                    [since],
                ),
                catch: fail("deadSince"),
            }).pipe(Effect.flatMap((result) => decode("deadSince", () => result.rows.map(toEnvelope)))),

        bySubject: ({ kind, subjectId }) =>
            Effect.tryPromise({
                try: () => sql.query<EnvelopeRow>(
                    `select ${COLUMNS} from dispatch.envelope
                      where kind = $1 and subject_id = $2
                      order by id`,
                    [kind, subjectId],
                ),
                catch: fail("bySubject"),
            }).pipe(Effect.flatMap((result) => decode("bySubject", () => result.rows.map(toEnvelope)))),
    });
};

export const envelopeLedgerPostgresLayer = (config: { readonly connectionString: string }): Layer.Layer<EnvelopeLedger> =>
    Layer.sync(EnvelopeLedger, () => makeEnvelopeLedgerPostgres(poolExecutor(postgresPool(config.connectionString))));
