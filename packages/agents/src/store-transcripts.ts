/**
 * Store 포트 가운데 SDK 의 대화 기록(2026-11-06). Agent SDK 의 `sessionStore` 가 실행기 디스크의 `~/.claude/projects/*.jsonl` 을 이 DB 에 옮겨 적는다.
 * `Store` 가 이 포트를 함께 든다.
 *
 * 턴이 다른 인스턴스에서 이어져도(Workflow SDK 의 단계, `docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md`)
 * 다음 실행기가 이 기록을 받아 `resume` 한다.
 *
 * ⚠ **기록은 커널의 세션 아래에 선다.** 키는 세션 · SDK 의 세션 번호 · 하위 경로(하위 에이전트의 기록)이고, 실행기가 선택한 SDK 세션 번호로도 남의 세션에는
 *    닿지 못한다. 그 조직의 세션이 아니면 쓰지 않고 `false`, 읽지 않고 `undefined` 다.
 * ⚠ **같은 `uuid` 는 한 번만 쌓는다.** SDK 가 실패한 그룹을 다시 보내도 줄이 겹치지 않게 한다. `uuid` 가 없는 줄(제목 · 태그 같은 표시)은 그대로 쌓는다.
 * ⚠ 읽기는 쌓은 차례대로 돌려준다. 적은 적 없는 키는 `undefined` 다(SDK 의 `load` 가 `null` 로 받는다). 세션을 삭제하면 함께 삭제된다.
 */
export interface TranscriptKey
{
    readonly sdkSessionId: string;
    /** 하위 에이전트의 기록이면 그 경로. 본 기록에는 없다 */
    readonly subpath?: string;
}

/** 대화 기록의 한 줄. 모양은 SDK 가 정하고 DB 는 `uuid` 만 읽는다 */
export type TranscriptEntry = Readonly<Record<string, unknown>> & { readonly type: string; readonly uuid?: string };

export interface TranscriptStore
{
    appendTranscript(tenantId: string, sessionId: string, key: TranscriptKey, entries: ReadonlyArray<TranscriptEntry>): Promise<boolean>;
    loadTranscript(tenantId: string, sessionId: string, key: TranscriptKey): Promise<ReadonlyArray<TranscriptEntry> | undefined>;
    /** 그 세션 아래 기록이 한 줄이라도 있는지(키를 가리지 않는다). 이 경로 전에 연 세션인지를 커널이 판정할 때 쓴다 */
    hasTranscript(tenantId: string, sessionId: string): Promise<boolean>;
}

/** 키를 문자열 하나로 만든다. 메모리 · 파일 DB 가 쓴다 */
export const transcriptKeyOf = (key: TranscriptKey): string => `${key.sdkSessionId}\u0000${key.subpath ?? ""}`;

/** 대화 기록의 한 줄인지. 종류가 문자열인 객체이고, `uuid` 가 있으면 문자열이다 */
export const isTranscriptEntry = (value: unknown): value is TranscriptEntry =>
    typeof value === "object" && value !== null && !Array.isArray(value) && "type" in value && typeof value.type === "string" && (!("uuid" in value) || typeof value.uuid === "string");

/** 이미 쌓인 줄에 없는 `uuid` 만 남긴다. 같은 그룹 안에서 겹친 줄도 하나만 남긴다 */
export const freshEntries = (existing: ReadonlyArray<TranscriptEntry>, entries: ReadonlyArray<TranscriptEntry>): ReadonlyArray<TranscriptEntry> =>
{
    const seen = new Set(existing.flatMap((entry) => (entry.uuid === undefined ? [] : [entry.uuid])));

    return entries.filter((entry) =>
    {
        if (entry.uuid === undefined)
        {
            return true;
        }

        if (seen.has(entry.uuid))
        {
            return false;
        }

        seen.add(entry.uuid);

        return true;
    });
};
