import { afterAll, assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Pool } from "pg";

import type { EnvelopeDraft } from "@os-playground/dispatch/domain/envelope";
import { EnvelopeLedger } from "@os-playground/dispatch/ports/EnvelopeLedger";
import { envelopeLedgerContract } from "@os-playground/dispatch/testing/contracts/ledger";

import { closePostgresPools, poolExecutor } from "../connection.ts";
import { localDb } from "../testing/local-db.ts";
import { envelopeLedgerPostgresLayer, insertEnvelopes, makeEnvelopeLedgerPostgres } from "./EnvelopeLedgerPostgres.ts";

/**
 * 발송 장부의 Postgres 계약. 메모리 구현과 같은 계약 한 벌이 `web_app` 롤로 붙어 돈다.
 *
 * ⚠ **앱의 롤로 붙는다.** 발송기가 도는 web 의 롤이 쌓고 집고 닫으므로, 어댑터가 권한 없는 칸을 하나라도 건드리면
 *    여기서 permission denied 로 드러난다.
 */
const web = localDb("WEB_DATABASE_URL");
const agent = localDb("AGENT_DATABASE_URL");

afterAll(async () =>
{
    await closePostgresPools();
});

if (!web.ok || !agent.ok)
{
    describe("발송 장부 (postgres)", () =>
    {
        throw new Error(web.ok ? (agent.ok ? "" : agent.reason) : web.reason);
    });
}
else
{
    const webDb = web.url;
    const agentDb = agent.url;

    // 계약이 INV-DISPATCH-02 · INV-DISPATCH-03 을 유일 제약과 닫는 문장 위에서 잰다
    envelopeLedgerContract("postgres web_app", () => envelopeLedgerPostgresLayer({ connectionString: webDb }));

    const NOW = "2026-10-30T10:00:00.000Z";

    const freshKind = (): string => `test.k${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;

    const draft = (kind: string): EnvelopeDraft => ({
        kind,
        subjectId: "1",
        payload: {},
        idempotencyKey: `${kind}:${crypto.randomUUID()}`,
    });

    const denied = (promise: Promise<unknown>) =>
        Effect.promise(() => promise.then(() => "allowed", (error: unknown) => String(error)));

    describe("발송 장부 (postgres)", () =>
    {
        it.effect("INV-DISPATCH-01 발송기 둘이 동시에 집어도 봉투 하나는 한쪽만 집는다", () =>
            Effect.gen(function*()
            {
                const kind = freshKind();
                const leftPool = new Pool({ connectionString: webDb, max: 4 });
                const rightPool = new Pool({ connectionString: webDb, max: 4 });
                const left = makeEnvelopeLedgerPostgres(poolExecutor(leftPool));
                const right = makeEnvelopeLedgerPostgres(poolExecutor(rightPool));

                yield* left.enqueue(Array.from({ length: 20 }, () => draft(kind)), NOW);

                const claims = yield* Effect.all(
                    [left, right, left, right].map((ledger) => ledger.claim({ kinds: [kind], limit: 7, now: NOW })),
                    { concurrency: "unbounded" },
                );
                const ids = claims.flat().map((one) => one.id);
                yield* Effect.promise(() => Promise.all([leftPool.end(), rightPool.end()]));

                assert.strictEqual(ids.length, 20);
                assert.strictEqual(new Set(ids).size, 20);
            }));

        it.effect("업무 쓰기가 되돌려지면 함께 쌓은 봉투도 남지 않는다", () =>
            Effect.gen(function*()
            {
                const kind = freshKind();
                const pool = new Pool({ connectionString: webDb, max: 2 });
                const sql = poolExecutor(pool);

                const outcome = yield* Effect.promise(() =>
                    sql.transact(async (tx) =>
                    {
                        await insertEnvelopes(tx, [draft(kind)], NOW);
                        throw new Error("업무 쓰기가 깨졌다");
                    }).then(() => "committed", () => "rolled back").finally(() => pool.end()));

                const left = yield* (yield* EnvelopeLedger).claim({ kinds: [kind], limit: 10, now: NOW });

                assert.strictEqual(outcome, "rolled back");
                assert.strictEqual(left.length, 0);
            }).pipe(Effect.provide(envelopeLedgerPostgresLayer({ connectionString: webDb }))));

        it.effect("앱의 롤은 봉투를 지우거나 쌓은 값을 고치지 못한다", () =>
            Effect.gen(function*()
            {
                const kind = freshKind();
                const [created] = yield* (yield* EnvelopeLedger).enqueue([draft(kind)], NOW);
                const pool = new Pool({ connectionString: webDb, max: 1 });

                assert.include(yield* denied(pool.query("delete from dispatch.envelope where id = $1", [created!.id])), "permission denied");
                assert.include(yield* denied(pool.query("update dispatch.envelope set payload = '{}' where id = $1", [created!.id])), "permission denied");
                assert.include(yield* denied(pool.query("update dispatch.envelope set kind = 'x.y' where id = $1", [created!.id])), "permission denied");
                assert.include(yield* denied(pool.query("update dispatch.envelope set idempotency_key = 'k' where id = $1", [created!.id])), "permission denied");
                yield* Effect.promise(() => pool.end());
            }).pipe(Effect.provide(envelopeLedgerPostgresLayer({ connectionString: webDb }))));

        it.effect("닫힌 봉투는 앱의 롤이 다시 열지 못한다", () =>
            Effect.gen(function*()
            {
                const ledger = yield* EnvelopeLedger;
                const kind = freshKind();

                yield* ledger.enqueue([draft(kind)], NOW);
                const [claimed] = yield* ledger.claim({ kinds: [kind], limit: 1, now: NOW });
                yield* ledger.settle({ id: claimed!.id, settlement: { kind: "sent", result: null }, now: NOW });

                const pool = new Pool({ connectionString: webDb, max: 1 });
                const reopened = yield* denied(pool.query(
                    "update dispatch.envelope set status = 'pending', settled_at = null where id = $1",
                    [claimed!.id],
                ));
                yield* Effect.promise(() => pool.end());

                assert.include(reopened, "DP001");
            }).pipe(Effect.provide(envelopeLedgerPostgresLayer({ connectionString: webDb }))));

        it.effect("발송기가 돌지 않는 agent 의 롤은 장부에 닿지 못한다", () =>
            Effect.gen(function*()
            {
                const pool = new Pool({ connectionString: agentDb, max: 1 });

                assert.include(yield* denied(pool.query("select 1 from dispatch.envelope limit 1")), "permission denied");
                yield* Effect.promise(() => pool.end());
            }));
    });
}
