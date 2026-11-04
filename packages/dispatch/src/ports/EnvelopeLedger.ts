import { Context, Effect, Schema } from "effect";

import type { Envelope, EnvelopeDraft, Settlement } from "../domain/envelope.ts";

/**
 * 발송 봉투의 장부 포트 (2026-10-30).
 *
 * ⚠ **판정을 하지 않는다.** 무엇을 집을지는 `isClaimable`, 어떻게 닫을지는 `settle` 이 정하고 이 포트는 그대로
 *    적기만 한다.
 * ⚠ **봉투를 업무 쓰기와 같은 트랜잭션에서 쌓는 일은 이 포트의 몫이 아니다.** 그것은 각 도메인의 저장소가
 *    자기 트랜잭션 안에서 같은 표에 쌓는다. 이 포트의 `enqueue` 는 쌓을 업무 쓰기가 따로 없는 자리(이관 ·
 *    재발송 단추)에서 쓴다.
 * ⚠ **봉투를 지우는 연산이 없다.** 장부다.
 */
export class EnvelopeLedgerError extends Schema.TaggedError<EnvelopeLedgerError>()(
    "EnvelopeLedgerError",
    { message: Schema.String },
)
{}

/** `sending` 이 아닌 봉투를 닫으려 했다(INV-DISPATCH-02). 늦게 온 답이다 */
export class EnvelopeNotClaimed extends Schema.TaggedError<EnvelopeNotClaimed>()(
    "EnvelopeNotClaimed",
    { id: Schema.String },
)
{}

export class EnvelopeLedger extends Context.Service<EnvelopeLedger, {
    /**
     * 봉투를 쌓는다. 같은 열쇠가 이미 있으면 새로 쌓지 않고 있던 봉투를 돌려준다(INV-DISPATCH-03).
     */
    readonly enqueue: (
        drafts: ReadonlyArray<EnvelopeDraft>,
        now: string,
    ) => Effect.Effect<ReadonlyArray<Envelope>, EnvelopeLedgerError>;

    /**
     * 집을 수 있는 봉투를 오래된 것부터 `limit` 통까지 집는다. 집은 봉투는 `sending` 이 되고 시도 수가 하나 는다.
     *
     * ⚠ **주어진 종류만 집는다.** 앱마다 처리기를 가진 종류가 다르다. 처리기가 없는 종류를 집으면 그 봉투는
     *    임대가 풀릴 때까지 아무도 보내지 못한다.
     * ⚠ **두 발송기가 동시에 집어도 봉투 하나는 한쪽만 집는다**(INV-DISPATCH-01).
     */
    readonly claim: (input: {
        readonly kinds: ReadonlyArray<string>;
        readonly limit: number;
        readonly now: string;
    }) => Effect.Effect<ReadonlyArray<Envelope>, EnvelopeLedgerError>;

    /** 집은 봉투를 닫는다. `sending` 이 아니면 거절한다(INV-DISPATCH-02) */
    readonly settle: (input: {
        readonly id: string;
        readonly settlement: Settlement;
        readonly now: string;
    }) => Effect.Effect<Envelope, EnvelopeLedgerError | EnvelopeNotClaimed>;

    /** 이 때 뒤에 dead 가 된 봉투. 하루 한 번의 요약이 쓴다 */
    readonly deadSince: (since: string) => Effect.Effect<ReadonlyArray<Envelope>, EnvelopeLedgerError>;

    /**
     * 한 행을 가리키는 봉투. 오래된 것부터 온다. 화면이 발송 이력을 보일 때 쓴다.
     *
     * ⚠ **열람권을 보지 않는다.** 부르는 쪽이 그 행을 볼 수 있는지 먼저 판정한 뒤에 부른다.
     */
    readonly bySubject: (input: {
        readonly kind: string;
        readonly subjectId: string;
    }) => Effect.Effect<ReadonlyArray<Envelope>, EnvelopeLedgerError>;
}>()("@os-playground/dispatch/ports/EnvelopeLedger")
{}
