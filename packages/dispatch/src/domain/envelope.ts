/**
 * 발송 봉투 하나와 그것을 집고 닫는 규칙 (2026-10-30).
 *
 * 봉투는 커밋 뒤에 밖으로 나갈 것 하나다. 슬랙 글 한 통, 메일 한 통, 에이전트 호출 한 번이 저마다 봉투
 * 하나다. 무엇을 어떻게 보낼지는 종류(`kind`)마다 그 도메인의 처리기가 정하고, 이 파일은 언제 집고 언제
 * 다시 해 보고 언제 그만두는지만 정한다.
 *
 * ⚠ **봉투 하나는 채널 하나다.** 슬랙과 메일을 한 봉투에 담으면 슬랙은 나가고 메일만 깨진 때를 봉투의
 *    상태 하나로 적을 수 없다.
 * ⚠ **저장소의 `claim` 은 `isClaimable` 과 같은 봉투를 골라야 한다.** 둘이 갈라지면 메모리에서는 집히는
 *    봉투가 배포에서는 영영 남는다. 같은 계약이 두 구현을 함께 잰다.
 */
const MINUTE = 60 * 1000;

export const ENVELOPE_STATUSES = ["pending", "sending", "sent", "skipped", "dead"] as const;

export type EnvelopeStatus =
    /** 보낼 차례를 기다린다. 미뤄진 봉투도 `notBefore` 가 뒤로 간 pending 이다 */
    | "pending"
    /** 발송기가 집었다. `claimedAt` 이 집은 때다 */
    | "sending"
    | "sent"
    /** 보내지 않고 닫았다. 하루가 지났거나 처리기가 보낼 까닭이 없다고 했다 */
    | "skipped"
    /** 다시 해도 같거나 다시 해 볼 간격을 다 썼다. 사람이 본다 */
    | "dead";

export const isEnvelopeStatus = (value: string): value is EnvelopeStatus =>
    (ENVELOPE_STATUSES as ReadonlyArray<string>).includes(value);

export interface Envelope
{
    readonly id: string;
    /** 종류. `<도메인>.<무엇>` 꼴이다(`billing.invoice_mail`) */
    readonly kind: string;
    /** 봉투가 가리키는 도메인의 행. 그 도메인의 표가 이 봉투를 거꾸로 가리킬 때도 있다 */
    readonly subjectId: string | null;
    /** 보낼 때 필요한 값. 처리기가 읽는다 */
    readonly payload: Readonly<Record<string, unknown>>;
    readonly idempotencyKey: string;
    readonly status: EnvelopeStatus;
    /** 집은 횟수. 집을 때 하나 는다 */
    readonly attempts: number;
    /** 이 때가 되기 전에는 집지 않는다 */
    readonly notBefore: string;
    readonly claimedAt: string | null;
    readonly lastError: string | null;
    /** 보낸 뒤 처리기가 남긴 것. 메일의 받는 쪽 id, 에이전트 실행 id 같은 것이다 */
    readonly result: Readonly<Record<string, unknown>> | null;
    readonly createdAt: string;
    /** sent · skipped · dead 로 닫힌 때 */
    readonly settledAt: string | null;
}

/** 쌓을 봉투. 상태와 시도 수는 저장소가 정한다 */
export interface EnvelopeDraft
{
    readonly kind: string;
    readonly subjectId: string | null;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly idempotencyKey: string;
    /** 주지 않으면 쌓은 때다 */
    readonly notBefore?: string;
}

/**
 * 이만큼 지나도 닫히지 않은 `sending` 은 발송기가 멈춘 것으로 보고 다시 집는다.
 *
 * ⚠ **가장 긴 회차(cron 의 `maxDuration` 300초)보다 길어야 한다.** 짧으면 살아 있는 발송기가 붙잡은 봉투를
 *    다른 발송기가 다시 집어 같은 메일이 두 번 나간다.
 */
export const LEASE_MS = 10 * MINUTE;

/**
 * 쌓은 지 이만큼 지난 봉투는 보내지 않고 닫는다.
 *
 * ⚠ **발송기를 켜는 날을 위한 값이다.** 꺼진 동안 쌓인 봉투를 켜자마자 한꺼번에 보내면 며칠 전 접수의 확인
 *    메일이 가고 지난 청구서가 나간다. 기본 재시도 간격의 합(2시간 36분)보다 넉넉히 길다.
 */
export const STALE_AFTER_MS = 24 * 60 * MINUTE;

const elapsed = (from: string, now: string): number => Date.parse(now) - Date.parse(from);

/** 이 때보다 먼저 집힌 `sending` 은 임대가 풀렸다. 저장소의 집는 문장이 같은 값을 쓴다 */
export const leaseExpiredBefore = (now: string): string => new Date(Date.parse(now) - LEASE_MS).toISOString();

/** 발송기가 이 봉투를 집어도 되는가 */
export const isClaimable = (
    envelope: Pick<Envelope, "status" | "notBefore" | "claimedAt">,
    now: string,
): boolean =>
{
    switch (envelope.status)
    {
        case "pending":
            return elapsed(envelope.notBefore, now) >= 0;
        case "sending":
            return envelope.claimedAt === null || Date.parse(envelope.claimedAt) < Date.parse(leaseExpiredBefore(now));
        default:
            return false;
    }
};

/**
 * 쌓은 지 너무 오래됐는가.
 *
 * ⚠ **기준은 쌓은 때다.** 미뤄진 봉투도 처음 쌓은 때부터 센다. 미룰 때마다 새로 세면 깨진 받는 쪽을 영영
 *    두드린다.
 */
export const isStale = (envelope: Pick<Envelope, "createdAt">, now: string): boolean =>
    elapsed(envelope.createdAt, now) > STALE_AFTER_MS;

/** 깨졌을 때 다시 해 보는 간격. 간격을 다 쓴 뒤에 또 깨지면 그만둔다 */
export interface RetryPolicy
{
    readonly delaysMs: ReadonlyArray<number>;
}

/** 네 번 미루고 다섯째 시도가 깨지면 그만둔다. 종전의 알림 · 계약 메일 · 청구서 메일과 같은 간격이다 */
export const DEFAULT_RETRY: RetryPolicy = { delaysMs: [1 * MINUTE, 5 * MINUTE, 30 * MINUTE, 120 * MINUTE] };

/** 처리기가 보낸 뒤 돌려주는 답 */
export type SendAnswer =
    | { readonly kind: "sent"; readonly result?: Readonly<Record<string, unknown>> }
    /** 받는 쪽이 요청을 거절했다(그 밖의 4xx). 다시 보내도 같은 답이 난다 */
    | { readonly kind: "rejected"; readonly message: string }
    /** 닿지 못했거나 받는 쪽이 깨졌다(429 · 5xx · 시간 초과). 나중에 다시 해 본다 */
    | { readonly kind: "failed"; readonly message: string }
    /** 처리기가 보낼 까닭이 없다고 했다(취소한 청구서, 물린 계약) */
    | { readonly kind: "skip"; readonly reason: string };

/** 봉투를 닫는 방법. 저장소의 `settle` 이 한 문장으로 적는다 */
export type Settlement =
    | { readonly kind: "sent"; readonly result: Readonly<Record<string, unknown>> | null }
    | { readonly kind: "retry"; readonly notBefore: string; readonly error: string }
    | { readonly kind: "skipped"; readonly reason: string }
    | { readonly kind: "dead"; readonly error: string };

/**
 * 보낸 답으로 봉투를 닫는다.
 *
 * ⚠ **깨진 것만 다시 해 본다.** 거절은 같은 요청을 다시 보내도 같은 답이 나므로 그만두고 사람이 본다.
 *    틀린 주소를 계속 두드리지 않는다.
 * ⚠ **`attempts` 는 이번 집기까지 센 수다.** 집을 때 저장소가 하나 올린다.
 */
export const settle = (
    answer: SendAnswer,
    attempts: number,
    now: string,
    policy: RetryPolicy = DEFAULT_RETRY,
): Settlement =>
{
    switch (answer.kind)
    {
        case "sent":
            return { kind: "sent", result: answer.result ?? null };
        case "skip":
            return { kind: "skipped", reason: answer.reason };
        case "rejected":
            return { kind: "dead", error: answer.message };
        case "failed":
        {
            const delay = policy.delaysMs[attempts - 1];

            return delay === undefined
                ? { kind: "dead", error: answer.message }
                : { kind: "retry", notBefore: new Date(Date.parse(now) + delay).toISOString(), error: answer.message };
        }
    }
};
