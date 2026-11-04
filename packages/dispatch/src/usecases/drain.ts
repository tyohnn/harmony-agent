import { Cause, DateTime, Effect } from "effect";

import { Clock } from "@os-playground/core/ports/Clock";

import {
    DEFAULT_RETRY,
    isStale,
    settle,
    type Envelope,
    type RetryPolicy,
    type SendAnswer,
    type Settlement,
} from "../domain/envelope.ts";
import { redactError } from "../domain/deadDigest.ts";
import { EnvelopeLedger } from "../ports/EnvelopeLedger.ts";

/**
 * 발송기 한 회차 (2026-10-30).
 *
 * 처리기가 있는 종류의 봉투를 묶음으로 집어 종류마다 그 처리기에 넘기고, 답으로 봉투를 닫는다. 무엇을 어디로
 * 보낼지는 처리기가 정하고, 언제 다시 해 볼지는 `settle` 이 정한다. 여기서는 그 둘을 잇기만 한다.
 *
 * ⚠ **발송기는 던지지 않는다.** 본 작업은 이미 커밋되었다. 어긋난 것은 봉투의 `last_error` 에 남고 하루 한 번의
 *    요약이 그것을 센다.
 * ⚠ **집은 봉투를 sending 으로 남기지 않는다.** 처리기가 결함으로 터지거나 끝내 답하지 않아도 깨진 답과 같게
 *    받아 미룬다. 그렇지 않으면 임대가 풀릴 때까지 아무도 그 봉투를 보내지 않는다.
 */
export interface EnvelopeHandler
{
    readonly kind: string;
    /** 주지 않으면 `DEFAULT_RETRY` 다 */
    readonly policy?: RetryPolicy;
    /** 고객에게 닿는 봉투인가. 그 실패는 오류 수준으로 남긴다 */
    readonly customerFacing: boolean;
    /** 봉투 하나를 보낸다. 답은 넷 가운데 하나이고 실패로 올리지 않는다 */
    readonly send: (envelope: Envelope) => Effect.Effect<SendAnswer>;
}

export interface DrainIO
{
    readonly handlers: ReadonlyArray<EnvelopeHandler>;
}

export interface DrainSummary
{
    readonly claimed: number;
    readonly sent: number;
    readonly retried: number;
    readonly skipped: number;
    readonly dead: number;
}

/** 한 번에 집는 봉투의 수 */
const BATCH = 10;

/**
 * 한 회차가 새 묶음을 집는 마지막 때. 묶음 하나는 봉투 열 통이 저마다 `HANDLER_TIMEOUT` 을 다 써도 5분 안에
 * 끝나므로 cron 의 `maxDuration`(300초) 안에 든다.
 */
export const BUDGET_MS = 60 * 1000;

/**
 * 처리기 하나를 기다리는 가장 긴 시간.
 *
 * ⚠ **`LEASE_MS` 보다 훨씬 짧아야 한다.** 살아 있는 발송기가 붙잡은 봉투를 다른 발송기가 멈춘 것으로 보고
 *    다시 집으면 같은 것이 두 번 나간다.
 */
const HANDLER_TIMEOUT = "20 seconds";

export const STALE_REASON = "쌓은 지 하루가 지나 보내지 않는다";

/** 닫은 결과를 어느 수준으로 남길지. 보냈거나 미룬 것은 남기지 않는다 */
export const failureLevel = (handler: Pick<EnvelopeHandler, "customerFacing">, settlement: Settlement): "error" | "warning" | null =>
{
    switch (settlement.kind)
    {
        case "dead":
            return handler.customerFacing ? "error" : "warning";
        case "retry":
            return handler.customerFacing ? "warning" : null;
        default:
            return null;
    }
};

const answerOf = (handler: EnvelopeHandler, envelope: Envelope): Effect.Effect<SendAnswer> =>
    handler.send(envelope).pipe(
        Effect.timeoutOption(HANDLER_TIMEOUT),
        Effect.map((answer): SendAnswer =>
            answer._tag === "Some"
                ? answer.value
                : { kind: "failed", message: `처리기가 ${HANDLER_TIMEOUT} 안에 답하지 않았다` }),
        Effect.catchCause((cause) =>
            Effect.succeed<SendAnswer>({ kind: "failed", message: `처리기가 깨졌다: ${String(Cause.squash(cause))}` })),
    );

const nowIso = Effect.gen(function*()
{
    const clock = yield* Clock;

    return DateTime.formatIso(yield* clock.now);
});

/** 로그에 남길 오류 한 줄. 받는 쪽의 답에 섞여 온 주소와 번호를 가린다 */
const errorOf = (settlement: Settlement): string | null =>
{
    switch (settlement.kind)
    {
        case "retry":
        case "dead":
            return redactError(settlement.error);
        case "skipped":
            return redactError(settlement.reason);
        case "sent":
            return null;
    }
};

const deliver = (envelope: Envelope, handler: EnvelopeHandler) =>
    Effect.gen(function*()
    {
        const ledger = yield* EnvelopeLedger;
        const started = yield* nowIso;

        const settlement: Settlement = isStale(envelope, started)
            ? { kind: "skipped", reason: STALE_REASON }
            : settle(yield* answerOf(handler, envelope), envelope.attempts, yield* nowIso, handler.policy ?? DEFAULT_RETRY);

        const level = failureLevel(handler, settlement);
        // ⚠ 봉투의 값과 받는 쪽의 답을 그대로 남기지 않는다. 종류와 번호와 가린 오류 한 줄만 남긴다
        const note = { id: envelope.id, kind: envelope.kind, attempts: envelope.attempts, outcome: settlement.kind, error: errorOf(settlement) };

        if (level === "error")
        {
            yield* Effect.logError("발송기: 고객에게 닿는 봉투를 보내지 못했다", note);
        }
        else if (level === "warning")
        {
            yield* Effect.logWarning("발송기: 봉투를 보내지 못했다", note);
        }

        return yield* ledger.settle({ id: envelope.id, settlement, now: yield* nowIso }).pipe(
            Effect.as(settlement.kind),
            Effect.catch((error) =>
                Effect.as(Effect.logWarning(`발송기: 봉투 ${envelope.id} 를 닫지 못했다: ${String(error)}`), null)),
        );
    });

/** 한 회차. 처리기가 있는 종류만 집고, 시간을 다 쓰거나 집을 것이 없을 때까지 묶음을 되풀이한다 */
export const drain = (io: DrainIO): Effect.Effect<DrainSummary, never, Clock | EnvelopeLedger> =>
    Effect.gen(function*()
    {
        const ledger = yield* EnvelopeLedger;
        const handlers = new Map(io.handlers.map((handler) => [handler.kind, handler]));
        const kinds = [...handlers.keys()];
        const started = Date.parse(yield* nowIso);
        const summary = { claimed: 0, sent: 0, retried: 0, skipped: 0, dead: 0 };

        if (kinds.length === 0)
        {
            return summary;
        }

        while (Date.parse(yield* nowIso) - started < BUDGET_MS)
        {
            const batch = yield* ledger.claim({ kinds, limit: BATCH, now: yield* nowIso }).pipe(
                Effect.catch((error) => Effect.as(Effect.logWarning(`발송기: 봉투를 집지 못했다: ${String(error)}`), [])),
            );

            if (batch.length === 0)
            {
                break;
            }

            summary.claimed += batch.length;

            for (const envelope of batch)
            {
                const handler = handlers.get(envelope.kind);

                // 집은 것은 처리기가 있는 종류뿐이다. 저장소가 어긋나 남의 종류를 집었으면 임대가 풀리게 둔다
                if (handler === undefined)
                {
                    yield* Effect.logWarning(`발송기: 처리기가 없는 종류의 봉투를 집었다: ${envelope.kind} ${envelope.id}`);
                    continue;
                }

                const outcome = yield* deliver(envelope, handler);

                switch (outcome)
                {
                    case "sent":
                        summary.sent += 1;
                        break;
                    case "retry":
                        summary.retried += 1;
                        break;
                    case "skipped":
                        summary.skipped += 1;
                        break;
                    case "dead":
                        summary.dead += 1;
                        break;
                }
            }
        }

        return summary;
    });
