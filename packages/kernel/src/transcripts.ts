import { isTranscriptEntry, type TranscriptEntry, type TranscriptKey } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import type { FromRunner, ToRunner } from "./runner/wire";

/**
 * 서버 쪽의 대화 기록 옮겨 적기. 실행기가 SDK 의 `sessionStore` 로 보낸 기록을 그 턴의 세션 아래 DB 에 적고, `resume` 할 때 DB 에서 꺼내 준다
 * (실행기 쪽은 `runner/transcript.ts`).
 *
 * ⚠ **실행기가 보낸 메시지는 믿지 않는다.** 키는 그 턴의 세션 아래에서만 읽고 쓰므로, 실행기가 어떤 SDK 세션 번호를 보내도 남의 세션에는 닿지 못한다.
 *    줄은 종류가 문자열인 객체만 받고, 키와 배치의 줄 수 · 바이트에 상한을 둔다. 넘으면 적지 않고 `ok: false` 로 답한다.
 * ⚠ 세션 하나의 기록 전체에는 아직 상한이 없다. 실행기가 `uuid` 없는 줄을 끝없이 보내면 DB 가 그만큼 자란다. 이벤트(`session_event`)도 같아서 샌드박스(C-6)
 *    전에 세션마다의 상한과 알림을 함께 정한다(보안 리뷰).
 * ⚠ **쓰기는 받은 차례대로 하나씩 한다.** SDK 는 배치를 차례대로 보내고 DB 는 받은 차례를 지킨다(`seq`). 앞의 쓰기가 끝나기 전에 다음 쓰기를 내면
 *    턴이 바뀔 수 있다.
 */
export interface TurnTranscripts
{
    readonly append: (key: TranscriptKey, entries: ReadonlyArray<TranscriptEntry>) => Promise<boolean>;
    readonly load: (key: TranscriptKey) => Promise<ReadonlyArray<TranscriptEntry> | undefined>;
    /** 그 세션 아래 기록이 한 줄도 없는지. 이 경로 전에 연 세션이면 실행기가 디스크의 기록으로 이어 가도 된다 */
    readonly legacy: () => Promise<boolean>;
}

/** 한 배치의 줄 수 상한. SDK 는 100ms 마다 묶어 보내므로 평소에는 수십 줄이다. 디스크의 옛 기록을 올릴 때만 크다 */
export const TRANSCRIPT_BATCH_LIMIT = 20_000;

/** 한 배치의 바이트 상한(JSON 글자 수). 실행기는 디스크의 옛 기록을 이보다 작게 나눠 올린다(`runner/transcript.ts`) */
export const TRANSCRIPT_BYTES_LIMIT = 8_000_000;

/**
 * 텍스트 속의 NUL(`\u0000`)을 대체 문자(U+FFFD)로 바꾼다. Postgres 의 jsonb 는 NUL 을 받지 않아 한 줄 때문에 배치 전체가 영영 적히지 않는다. 그러면 다른 기계에서
 * 이어 갈 때 기록에 구멍이 난다(도구 호출에 결과가 없다). 바이너리 파일을 읽은 도구 결과에 흔히 섞인다(보안 리뷰)
 */
const withoutNul = (value: unknown): unknown =>
{
    if (typeof value === "string")
    {
        return value.includes("\u0000") ? value.replaceAll("\u0000", "\uFFFD") : value;
    }

    if (Array.isArray(value))
    {
        return value.map(withoutNul);
    }

    if (typeof value === "object" && value !== null)
    {
        return Object.fromEntries(Object.entries(value).map(([name, inner]) => [withoutNul(name), withoutNul(inner)]));
    }

    return value;
};

const KEY_LIMIT = { sdkSessionId: 200, subpath: 400 } as const;

const validKey = (key: TranscriptKey): boolean =>
    key.sdkSessionId.length > 0 && key.sdkSessionId.length <= KEY_LIMIT.sdkSessionId && (key.subpath === undefined || (key.subpath.length > 0 && key.subpath.length <= KEY_LIMIT.subpath));

/** 그 세션의 DB 에 묶은 핸들 */
export const turnTranscripts = (sessionId: string, config: Pick<KernelConfig, "store" | "tenantId">): TurnTranscripts => ({
    append: (key, entries) => config.store.appendTranscript(config.tenantId, sessionId, key, entries),
    load: (key) => config.store.loadTranscript(config.tenantId, sessionId, key),
    legacy: async () => !await config.store.hasTranscript(config.tenantId, sessionId),
});

/**
 * 실행기의 질문 하나에 답을 짓는다. 판정이 실패해도 답은 보낸다(쓰기는 `ok: false`, 읽기는 `null`). 쓰기를 차례대로 세우는 일은 호출하는 쪽(`real.ts`)이 한다.
 */
export const transcriptAnswer = (transcripts: TurnTranscripts | undefined, message: Extract<FromRunner, { type: "transcript.append" | "transcript.load" }>): Promise<ToRunner> =>
{
    const key: TranscriptKey = { sdkSessionId: message.key.sdkSessionId, ...(message.key.subpath === undefined ? {} : { subpath: message.key.subpath }) };

    if (message.type === "transcript.load")
    {
        const refused: ToRunner = { type: "transcript.loaded", id: message.id, entries: null };

        if (transcripts === undefined || !validKey(key))
        {
            return Promise.resolve(refused);
        }

        return transcripts.load(key)
            .then(async (entries): Promise<ToRunner> => (entries === undefined
                ? { type: "transcript.loaded", id: message.id, entries: null, ...(await transcripts.legacy() ? { legacy: true } : {}) }
                : { type: "transcript.loaded", id: message.id, entries: [...entries] }))
            .catch((error: unknown) =>
            {
                console.error("[kernel] 대화 기록을 읽지 못했어요", error);

                return refused;
            });
    }

    const refused: ToRunner = { type: "transcript.saved", id: message.id, ok: false };

    if (transcripts === undefined || !validKey(key) || message.entries.length > TRANSCRIPT_BATCH_LIMIT || JSON.stringify(message.entries).length > TRANSCRIPT_BYTES_LIMIT)
    {
        return Promise.resolve(refused);
    }

    const entries = message.entries.map(withoutNul);

    if (!entries.every(isTranscriptEntry))
    {
        return Promise.resolve(refused);
    }

    return transcripts.append(key, entries.filter(isTranscriptEntry))
        .then((ok): ToRunner => ({ type: "transcript.saved", id: message.id, ok }))
        .catch((error: unknown) =>
        {
            console.error("[kernel] 대화 기록을 적지 못했어요", error);

            return refused;
        });
};
