import type { LedgerHooks, LedgerState } from "./ledger";
import { freshEntries, transcriptKeyOf, type TranscriptStore } from "./store-transcripts";

/**
 * 메모리 DB 의 SDK 대화 기록. 줄은 상태(`LedgerState`)에 두지 않고 갈고리(`LedgerHooks`)에 맡긴다. 기록은 이벤트처럼 길어서, 파일 DB 가 바뀔 때마다
 * 상태 전체를 다시 쓰면 무겁다. 파일 DB 는 `transcripts/<세션>/` 에 덧붙인다.
 */
export const memoryTranscripts = (state: LedgerState, hooks: Pick<LedgerHooks, "appendTranscript" | "readTranscript" | "hasTranscript">): TranscriptStore => ({
    appendTranscript: async (tenantId, sessionId, key, entries) =>
    {
        if (state.sessions[sessionId]?.tenantId !== tenantId)
        {
            return false;
        }

        const fresh = freshEntries(hooks.readTranscript(sessionId, transcriptKeyOf(key)) ?? [], entries);

        if (fresh.length > 0)
        {
            hooks.appendTranscript(sessionId, transcriptKeyOf(key), structuredClone(fresh));
        }

        return true;
    },
    loadTranscript: async (tenantId, sessionId, key) =>
    {
        if (state.sessions[sessionId]?.tenantId !== tenantId)
        {
            return undefined;
        }

        const entries = hooks.readTranscript(sessionId, transcriptKeyOf(key));

        return entries === undefined ? undefined : structuredClone(entries);
    },
    hasTranscript: async (tenantId, sessionId) => state.sessions[sessionId]?.tenantId === tenantId && hooks.hasTranscript(sessionId),
});
